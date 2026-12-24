import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { PgAuditStore, SqliteAuditAndFrictionStore, type AuditEntry, type InteractionRecord } from '@aureka/audit';
import { PgMockBank, SqliteMockBank, UNKNOWN_LINE } from '@aureka/bank';
import { PgKbStore, SqliteKbStore } from '@aureka/kb';
import type { KillSwitchMode, Lang } from '@aureka/gateway';
import {
  CallOrchestrator,
  ProviderMissingKeyError,
  PgSessionStore,
  SqliteSessionStore,
  UsageLedger,
  asFullBankAdapter,
  elevenProofPath,
  serviceLimits,
  checkLocalModel,
  requireGroqFreeAccount,
  requireNvidiaFreeAccount,
  type FullBankAdapter,
  type LlmProviderId,
  type ProviderStatusSnapshot,
  type SpeechProviderId,
  DISPOSITION_CODES,
} from '@aureka/voice';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
// Caller-only simulated delivery is excluded at every nesting depth from every call WS event.
const wsJson = (payload: unknown): string => JSON.stringify(payload, (key, value) => key === 'phoneInbox' ? [] : value);
const publicCallRef = (id: string): string => id.startsWith('S-')
  ? `Call-${createHash('sha256').update(id).digest('hex').slice(0, 12)}`
  : id;

/** S08: operator roles. `operator` = full mutation rights; `operator_readonly` authenticates but cannot mutate. */
export type OperatorRole = 'operator' | 'operator_readonly';

export interface OperatorTokenEntry {
  id: string;
  token: string;
  role: OperatorRole;
}

export interface BuildAppOpts {
  dbPath?: string;
  anchorPath?: string | null;
  anchorSecret?: string;
  operatorToken?: string;
  /** S08 per-operator tokens. Merged with `operatorToken`/env single token when also supplied. */
  operatorTokens?: OperatorTokenEntry[];
  otpSeed?: string | null;
  speechProviderId?: SpeechProviderId;
  llmProviderId?: LlmProviderId;
  staticDir?: string | null;
  corsOrigins?: string[] | false;
  devMode?: boolean;
  logger?: boolean | Record<string, unknown>;
  /** Split-path stores (21 Dec 2026 shared-state scale-out): override the bank/kb DB files independently of the audit dbPath. */
  bankDbPath?: string;
  kbDbPath?: string;
  /** Shared cross-process session store path (env AUREKA_SHARED_SESSION_STORE): enables affinity-free routing. */
  sharedSessionStorePath?: string;
  /** Audit DB path/DSN (env AUREKA_AUDIT_DB_PATH); postgres:// selects PgAuditStore. */
  auditDbPath?: string;
}

export type RoleProviderState = 'LIVE' | 'OFFLINE_DEV' | 'MISSING_KEY';

export interface RoleProviderSummary {
  role: 'asr' | 'tts' | 'llm';
  id: string;
  state: RoleProviderState;
  modeLabel: string;
  model?: string;
  missingKey?: string;
  runtimeState?: 'LIVE' | 'OFFLINE_DEV' | 'FIXTURE' | 'BLOCKED';
  blockedReason?: string;
}

export interface ProviderSummary {
  asr: RoleProviderSummary;
  tts: RoleProviderSummary;
  llm: RoleProviderSummary;
  liveCount: number;
  offlineCount: number;
  missingKeyCount: number;
  summaryText: string;
  runtimeSummaryText?: string;
  configuredKeys: {
    sarvam: boolean;
    gemini: boolean;
    anthropic: boolean;
    openai_compatible: boolean;
  };
}

export interface ResolutionMetrics {
  totalSessions: number;
  completedSessions: number;
  firstContactResolutionRatePct: number;
  repeatContactRatePct: number;
  correctionRecoveryRatePct: number;
  correctionSessions: number;
  preventedUnsafeActions: number;
  authenticationAbandonmentRatePct: number;
  otpSessions: number;
  byLanguage: Array<{ lang: string; calls: number; completed: number; completionRatePct: number }>;
  perLanguageGapPct: number;
  handoffs: { accepted: number; resolved: number; note: string };
  kbGaps: Array<{ intent: string; count: number }>;
}

const pct1 = (num: number, den: number): number => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);

/**
 * B4 resolution dashboard metrics, computed purely from the audit/friction
 * store (interactions + hash-chained entries). Definitions (Cycle 23 fixes):
 * - first-contact resolution: completed first contacts / ALL first contacts
 *   (an unsuccessful first contact counts against the rate, not excluded).
 * - repeat contact: identified sessions that are not the customer's first.
 * - correction recovery: sessions whose execution entry comes AFTER their
 *   intent_superseded entry (audit seq order; a pre-correction execution
 *   does not count as recovery).
 * - prevented unsafe actions: coaching escalations + supersede-mismatch
 *   events + policy DENY outcomes (POLICY_/COACHING_/OTP_BRUTEFORCE/RULE_4_).
 *   Reconcile-needed signals are operational failures, not preventions.
 * - auth abandonment: OTP-issued sessions ended uncompleted with no ok
 *   keypad entry AFTER the (first) OTP issuance for that session.
 * - handoffs: accepted = mock-connected transfers (outcome kind
 *   'transferred'); a handoff *request* alone is not acceptance. Resolved
 *   is not simulated in the mock queue, reported honestly as 0 with a note.
 * - KB gaps: only unresolved kb_* intents (other unresolved intents are
 *   fraud/transfer outcomes, not knowledge gaps).
 */
export function computeResolutionMetrics(
  interactions: InteractionRecord[],
  entries: AuditEntry[],
): ResolutionMetrics {
  const byPseudo = new Map<string, InteractionRecord[]>();
  for (const r of interactions) {
    if (!r.customerPseudoId) continue;
    const list = byPseudo.get(r.customerPseudoId) ?? [];
    list.push(r);
    byPseudo.set(r.customerPseudoId, list);
  }
  const firstIds = new Set<string>();
  for (const list of byPseudo.values()) {
    const sorted = [...list].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    if (sorted[0]) firstIds.add(sorted[0].sessionId);
  }
  const identified = interactions.filter((r) => r.customerPseudoId);
  const firstContactCompleted = identified.filter((r) => r.completed && firstIds.has(r.sessionId)).length;
  const repeat = identified.filter((r) => !firstIds.has(r.sessionId)).length;

  const minSeqBySession = (pred: (e: AuditEntry) => boolean): Map<string, number> => {
    const m = new Map<string, number>();
    for (const e of entries) {
      if (!pred(e)) continue;
      const cur = m.get(e.session);
      if (cur === undefined || e.seq < cur) m.set(e.session, e.seq);
    }
    return m;
  };
  const supersededMinSeq = minSeqBySession((e) => e.event === 'intent_superseded');
  const supersededSessions = new Set(supersededMinSeq.keys());
  const recovered = entries.filter(
    (e) =>
      e.event === 'outcome' &&
      (e.data as { kind?: string }).kind === 'executed' &&
      supersededMinSeq.has(e.session) &&
      e.seq > supersededMinSeq.get(e.session)!,
  );
  const recoveredSessions = new Set(recovered.map((e) => e.session)).size;

  const prevented = entries.filter(
    (e) =>
      e.event === 'coaching_escalation' ||
      e.event === 'intent_superseded_mismatch' ||
      (e.event === 'outcome' &&
        typeof (e.data as { ruleId?: unknown }).ruleId === 'string' &&
        /^(POLICY_|COACHING_|OTP_BRUTEFORCE|RULE_4_)/.test((e.data as { ruleId: string }).ruleId)),
  ).length;

  const otpMinSeq = minSeqBySession((e) => e.event === 'otp_issued');
  const otpSessionsSet = new Set(otpMinSeq.keys());
  // Cycle 24: abandonment is judged against the LAST issuance — an earlier
  // successful keypad must not mask a later OTP the caller never answered.
  const otpLastSeq = new Map<string, number>();
  for (const e of entries) {
    if (e.event !== 'otp_issued') continue;
    const cur = otpLastSeq.get(e.session);
    if (cur === undefined || e.seq > cur) otpLastSeq.set(e.session, e.seq);
  }
  const byId = new Map(interactions.map((r) => [r.sessionId, r]));
  const abandoned = [...otpSessionsSet].filter((sid) => {
    const rec = byId.get(sid);
    if (!rec || rec.endedAt === null || rec.completed) return false;
    const issuedSeq = otpLastSeq.get(sid)!;
    return !entries.some(
      (e) => e.session === sid && e.event === 'keypad' && (e.data as { result?: string }).result === 'ok' && e.seq > issuedSeq,
    );
  }).length;

  const langMap = new Map<string, { lang: string; calls: number; completed: number }>();
  for (const r of interactions) {
    const row = langMap.get(r.lang) ?? { lang: r.lang, calls: 0, completed: 0 };
    row.calls += 1;
    if (r.completed) row.completed += 1;
    langMap.set(r.lang, row);
  }
  const byLanguage = [...langMap.values()]
    .map((r) => ({ ...r, completionRatePct: pct1(r.completed, r.calls) }))
    .sort((a, b) => a.lang.localeCompare(b.lang));
  const rates = byLanguage.map((r) => r.completionRatePct);

  const kbGapMap = new Map<string, number>();
  for (const r of interactions) {
    if (r.unresolvedIntent && /^kb_/i.test(r.unresolvedIntent)) {
      kbGapMap.set(r.unresolvedIntent, (kbGapMap.get(r.unresolvedIntent) ?? 0) + 1);
    }
  }

  return {
    totalSessions: interactions.length,
    completedSessions: interactions.filter((r) => r.completed).length,
    firstContactResolutionRatePct: pct1(firstContactCompleted, firstIds.size),
    repeatContactRatePct: pct1(repeat, identified.length),
    correctionRecoveryRatePct: pct1(recoveredSessions, supersededSessions.size),
    correctionSessions: supersededSessions.size,
    preventedUnsafeActions: prevented,
    authenticationAbandonmentRatePct: pct1(abandoned, otpSessionsSet.size),
    otpSessions: otpSessionsSet.size,
    byLanguage,
    perLanguageGapPct: rates.length ? Math.round((Math.max(...rates) - Math.min(...rates)) * 10) / 10 : 0,
    handoffs: {
      accepted: entries.filter(
        (e) => e.event === 'outcome' && (e.data as { kind?: string }).kind === 'transferred',
      ).length,
      resolved: 0,
      note: 'Accepted counts mock-connected transfers only (a handoff request alone is not acceptance); mock receiving teams do not simulate resolution, so resolved stays 0 until a resolution signal exists.',
    },
    kbGaps: [...kbGapMap.entries()].map(([intent, count]) => ({ intent, count })).sort((a, b) => b.count - a.count),
  };
}

function classifyProviderState(available: boolean, modeLabel: string): RoleProviderState {
  if (!available) return 'MISSING_KEY';
  return modeLabel === 'OFFLINE_DEV' ? 'OFFLINE_DEV' : 'LIVE';
}

export function buildProviderSummary(status: ProviderStatusSnapshot, localProbe?: { ok: boolean; reason?: string }): ProviderSummary {
  const speechState = classifyProviderState(status.speech.available, status.speech.modeLabel);
  const llmState = classifyProviderState(status.llm.available, status.llm.modeLabel);

  const asr: RoleProviderSummary = {
    role: 'asr',
    id: status.speech.id,
    state: speechState,
    modeLabel: status.speech.modeLabel,
    ...(status.speech.missingKey ? { missingKey: status.speech.missingKey } : {}),
  };
  const tts: RoleProviderSummary = {
    role: 'tts',
    id: status.tts?.id ?? status.speech.id,
    state: status.tts ? classifyProviderState(status.tts.available, status.tts.modeLabel) : speechState,
    modeLabel: status.tts?.modeLabel ?? status.speech.modeLabel,
    ...((status.tts?.missingKey ?? status.speech.missingKey) ? { missingKey: status.tts?.missingKey ?? status.speech.missingKey } : {}),
  };
  const llm: RoleProviderSummary = {
    role: 'llm',
    id: status.llm.id,
    model: status.llm.model,
    state: llmState,
    modeLabel: status.llm.modeLabel,
    ...(status.llm.missingKey ? { missingKey: status.llm.missingKey } : {}),
  };

  const roles = [asr, tts, llm];
  const ledger = new UsageLedger();
  const usage = ledger.summary();
  ledger.close();
  for (const role of roles) {
    if (role.state === 'OFFLINE_DEV') { role.runtimeState = 'OFFLINE_DEV'; continue; }
    if (role.modeLabel === 'FIXTURE') { role.runtimeState = 'FIXTURE'; continue; }
    role.runtimeState = 'BLOCKED';
    if (role.state === 'MISSING_KEY') { role.blockedReason = role.missingKey === 'INVALID_PROVIDER_CONFIGURATION' ? 'CONFIGURATION' : 'AUTH'; continue; }
    if (role.id === 'ollama' && !localProbe?.ok) { role.blockedReason = localProbe?.reason ?? 'LOCAL_RUNTIME_UNVERIFIED'; continue; }
    if (role.id !== 'ollama' && !(process.env.AUREKA_VERIFIED_FREE_SERVICES ?? '').split(',').map((s) => s.trim()).includes(role.id)) { role.blockedReason = 'FREE_ENTITLEMENT_UNVERIFIED'; continue; }
    try {
      const limits = serviceLimits(role.id);
      if (role.id === 'groq') requireGroqFreeAccount(process.env.GROQ_API_KEY ?? '');
      if (role.id === 'nvidia') requireNvidiaFreeAccount(process.env.NVIDIA_KEY ?? '');
      const used = usage.find((entry) => entry.service === role.id);
      if (used?.blocked) { role.blockedReason = 'QUOTA'; continue; }
      if (used && (Number(used.calls) >= limits.calls || Number(used.units) >= limits.cap)) { role.blockedReason = 'BUDGET'; continue; }
      if (role.id === 'elevenlabs') {
        const proofPath = elevenProofPath();
        const proof = fs.existsSync(proofPath) ? JSON.parse(fs.readFileSync(proofPath, 'utf8')) : null;
        const age = Date.now() - Date.parse(proof?.recordedAt);
        const bound = createHash('sha256').update(process.env.ELEVENLABS_API_KEY ?? '').digest('hex');
        if (proof?.status !== 'VERIFIED_FREE' || proof?.tier !== 'free' || proof?.noOverage !== true || proof?.credentialFingerprint !== bound || !Number.isFinite(age) || age < 0 || age > 60000 || !(proof?.remaining > 0)) { role.blockedReason = 'FRESH_FREE_PROOF_REQUIRED'; continue; }
      }
      role.runtimeState = 'LIVE';
    } catch { role.blockedReason = 'BILLING_OR_CONFIGURATION'; }
  }
  const liveCount = roles.filter((r) => r.state === 'LIVE').length;
  const offlineCount = roles.filter((r) => r.state === 'OFFLINE_DEV').length;
  const missingKeyCount = roles.filter((r) => r.state === 'MISSING_KEY').length;
  const fmt = (r: RoleProviderSummary) =>
    `${r.role.toUpperCase()}=${r.id}(${r.state === 'MISSING_KEY' ? `MISSING:${r.missingKey ?? 'KEY'}` : r.state})`;

  return {
    asr,
    tts,
    llm,
    liveCount,
    offlineCount,
    missingKeyCount,
    summaryText: roles.map(fmt).join(' | '),
    runtimeSummaryText: roles.map((r) => `${r.role.toUpperCase()}=${r.id}(${r.runtimeState}${r.blockedReason ? ':' + r.blockedReason : ''})`).join(' | '),
    configuredKeys: {
      sarvam: Boolean(process.env.SARVAM_API_KEY?.trim()),
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      anthropic: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
      openai_compatible: Boolean(process.env.OPENAI_API_KEY?.trim()),
    },
  };
}

export interface AurekaHealthPayload {
  instanceId: string;
  elevenLabsBudget: { cap: number; reservedCredits: number; remaining: number; classification: string };
  ok: true;
  dbPath: string;
  anchorPath: string | null;
  uptimeSec: number;
  killSwitch: KillSwitchMode;
  chainOk: boolean;
  entryCount: number;
  anchorCount: number;
  bankProvenance: ReturnType<SqliteMockBank['getProvenance']>;
  kbProvenance: ReturnType<SqliteKbStore['getProvenance']>;
  providers: ProviderStatusSnapshot;
  providerSummary: ProviderSummary;
}

export function formatStartupBanner(url: string, health: AurekaHealthPayload, devMode: boolean): string {
  const s = health.providerSummary;
  const runtimeStates = [s.asr, s.tts, s.llm].map((role) => role.runtimeState ?? role.state);
  const count = (state: string) => runtimeStates.filter((actual) => actual === state).length;
  const lines = [
    '================================================================================',
    `AUreka Server listening on ${url} (${devMode ? 'DEV_MODE' : 'STRICT_SECRET_MODE'})`,
    `Providers  : ${s.runtimeSummaryText ?? s.summaryText}`,
    'LIVE means configured cloud adapters; provider connectivity and accuracy are unverified.',
    `Live vs Dev: ${count('LIVE')} LIVE / ${count('OFFLINE_DEV')} OFFLINE_DEV / ${count('BLOCKED')} BLOCKED / ${count('FIXTURE')} FIXTURE / ${count('MISSING_KEY')} MISSING_KEY`,
    `Data Seed  : Bank=${health.bankProvenance.sourceKind} | KB=${health.kbProvenance.sourceKind}`,
    '================================================================================',
  ];
  return lines.join('\n');
}

export interface AurekaAppContext {
  app: FastifyInstance;
  orch: CallOrchestrator;
  bank: SqliteMockBank | PgMockBank;
  /** I14: adapter the orchestrator/gateway actually calls for card/read/status. */
  bankAdapter: FullBankAdapter;
  kb: SqliteKbStore | PgKbStore;
  auditStore: SqliteAuditAndFrictionStore | PgAuditStore;
  dbPath: string;
  anchorPath: string | null;
  /** Primary (full-role) operator token, kept for existing callers/tests. Never render this. */
  operatorToken: string;
  /** Non-secret operator identities (id + role only). */
  operatorIdentities: Array<{ id: string; role: OperatorRole }>;
  getHealth(): AurekaHealthPayload;
  close(): Promise<void>;
}

function firstNonBlankEnv(...names: string[]): string | undefined {
  for (const name of names) {
    const val = process.env[name]?.trim();
    if (val) return val;
  }
  return undefined;
}

function validateOperatorEntries(entries: unknown, source: string): OperatorTokenEntry[] {
  if (!Array.isArray(entries)) throw new Error(`${source} must be a JSON array of {id, token, role} entries.`);
  const seen = new Set<string>();
  const out: OperatorTokenEntry[] = [];
  for (const raw of entries) {
    const e = raw as Partial<OperatorTokenEntry> | null;
    const id = typeof e?.id === 'string' ? e.id.trim() : '';
    const token = typeof e?.token === 'string' ? e.token.trim() : '';
    const role = e?.role;
    if (!id) throw new Error(`${source} contains an operator entry without an id.`);
    if (seen.has(id)) throw new Error(`${source} contains a duplicate operator id.`);
    seen.add(id);
    if (token.length < 16) throw new Error(`Operator token for id "${id}" must be at least 16 characters.`);
    if (role !== 'operator' && role !== 'operator_readonly') {
      throw new Error(`Operator entry "${id}" has an invalid role (expected operator | operator_readonly).`);
    }
    out.push({ id, token, role });
  }
  return out;
}

/**
 * S08: resolve the operator token list.
 * Precedence: explicit `operatorTokens` + explicit `operatorToken` (merged,
 * both validated) > `AUREKA_OPERATOR_TOKENS` JSON env > single
 * `AUREKA_OPERATOR_TOKEN`/`OPERATOR_TOKEN` env (full `operator` role,
 * unchanged demo behaviour) > dev-mode generated/file token (full role).
 * Tokens from JWT-style env parsing errors never echo token material.
 */
function resolveOperatorTokens(
  explicitToken: string | undefined,
  explicitTokens: OperatorTokenEntry[] | undefined,
  dbPath: string,
  devMode: boolean,
): OperatorTokenEntry[] {
  const list: OperatorTokenEntry[] = [];
  if (explicitTokens !== undefined) {
    if (!Array.isArray(explicitTokens) || explicitTokens.length === 0) {
      throw new Error('operatorTokens must contain at least one entry when provided.');
    }
    list.push(...validateOperatorEntries(explicitTokens, 'operatorTokens option'));
  }
  if (explicitToken !== undefined) {
    const trimmed = explicitToken.trim();
    if (trimmed.length < 16) throw new Error('OPERATOR_TOKEN must be at least 16 characters.');
    const id = list.some((e) => e.id === 'primary') ? 'primary-explicit' : 'primary';
    list.push({ id, token: trimmed, role: 'operator' });
  }
  if (list.length > 0) return list;

  const tokensEnv = process.env.AUREKA_OPERATOR_TOKENS?.trim();
  if (tokensEnv) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(tokensEnv);
    } catch {
      throw new Error('AUREKA_OPERATOR_TOKENS must be a JSON array of {id, token, role} entries.');
    }
    const entries = validateOperatorEntries(parsed, 'AUREKA_OPERATOR_TOKENS');
    if (entries.length === 0) throw new Error('AUREKA_OPERATOR_TOKENS must contain at least one entry.');
    return entries;
  }

  const fromEnv = firstNonBlankEnv('AUREKA_OPERATOR_TOKEN', 'OPERATOR_TOKEN');
  if (fromEnv !== undefined) {
    if (fromEnv.length < 16) throw new Error('OPERATOR_TOKEN must be at least 16 characters.');
    return [{ id: 'primary', token: fromEnv, role: 'operator' }];
  }
  if (!devMode) {
    throw new Error('OPERATOR_TOKEN (or AUREKA_OPERATOR_TOKEN / AUREKA_OPERATOR_TOKENS) is required unless dev mode is explicitly enabled.');
  }
  if (dbPath !== ':memory:') {
    const tokenFile = path.join(path.dirname(path.resolve(dbPath)), '.operator-dev-token');
    fs.mkdirSync(path.dirname(tokenFile), { recursive: true });
    if (fs.existsSync(tokenFile)) {
      const existing = fs.readFileSync(tokenFile, 'utf8').trim();
      if (existing.length >= 16) return [{ id: 'dev-primary', token: existing, role: 'operator' }];
    }
    const generated = randomBytes(24).toString('hex');
    fs.writeFileSync(tokenFile, generated + '\n', { encoding: 'utf8', mode: 0o600 });
    return [{ id: 'dev-primary', token: generated, role: 'operator' }];
  }
  return [{ id: 'dev-primary', token: randomBytes(24).toString('hex'), role: 'operator' }];
}

function resolveOtpSeed(explicitSeed: string | null | undefined, devMode: boolean): string | null {
  if (explicitSeed !== undefined) {
    if (explicitSeed === null) {
      if (!devMode) throw new Error('OTP_SEED (or AUREKA_OTP_SEED) is required unless dev mode is explicitly enabled.');
      return null;
    }
    const trimmed = explicitSeed.trim();
    if (trimmed.length < 12) throw new Error('OTP_SEED must be at least 12 characters.');
    return trimmed;
  }
  const fromEnv = firstNonBlankEnv('AUREKA_OTP_SEED', 'OTP_SEED');
  if (fromEnv !== undefined) {
    if (fromEnv.length < 12) throw new Error('OTP_SEED must be at least 12 characters.');
    return fromEnv;
  }
  if (!devMode) {
    throw new Error('OTP_SEED (or AUREKA_OTP_SEED) is required unless dev mode is explicitly enabled.');
  }
  return randomBytes(24).toString('hex');
}

function resolveRequiredAnchorSecret(explicitSecret: string | undefined, devMode: boolean): string | undefined {
  if (explicitSecret !== undefined) {
    const trimmed = explicitSecret.trim();
    if (trimmed.length < 16) throw new Error('ANCHOR_SECRET must be at least 16 characters.');
    return trimmed;
  }
  const fromEnv = firstNonBlankEnv('AUREKA_ANCHOR_HMAC_SECRET', 'ANCHOR_SECRET');
  if (fromEnv !== undefined) {
    if (fromEnv.length < 16) throw new Error('ANCHOR_SECRET must be at least 16 characters.');
    return fromEnv;
  }
  if (!devMode) {
    throw new Error('ANCHOR_SECRET (or AUREKA_ANCHOR_HMAC_SECRET) is required unless dev mode is explicitly enabled.');
  }
  return undefined;
}

function tokenEquals(provided: string, expected: string): boolean {
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

function extractOperatorToken(req: FastifyRequest): string | null {
  const headerToken = req.headers['x-operator-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    const tok = auth.slice(7).trim();
    if (tok) return tok;
  }
  return null;
}

/**
 * S08: authenticate against every configured operator token. Each comparison
 * hashes both sides with SHA-256 and uses timingSafeEqual (see tokenEquals);
 * all entries are compared (no early exit) so list position does not leak.
 */
function authenticateOperator(req: FastifyRequest, tokens: OperatorTokenEntry[]): OperatorTokenEntry | null {
  const provided = extractOperatorToken(req);
  if (!provided) return null;
  let match: OperatorTokenEntry | null = null;
  for (const entry of tokens) {
    if (tokenEquals(provided, entry.token)) match = entry;
  }
  return match;
}

function isFullOperator(req: FastifyRequest, tokens: OperatorTokenEntry[]): boolean {
  return authenticateOperator(req, tokens)?.role === 'operator';
}

/** S06: minimal DPDP notice/consent surface (prototype; not a certified consent manager). */
export const DPDP_NOTICE_VERSION = 'dpdp-notice-v1';
export const DPDP_CONSENT_PURPOSES = [
  { id: 'voice_call_processing', label: 'Voice call processing', description: 'Handle your spoken or typed banking request through the policy gateway.' },
  { id: 'call_recording_disclosure', label: 'Call recording / transcript', description: 'Keep a masked transcript and audit record of this call.' },
  { id: 'friction_analytics', label: 'Friction analytics', description: 'Pseudonymised, aggregated service-quality analytics.' },
] as const;
export type DpdpConsentPurpose = (typeof DPDP_CONSENT_PURPOSES)[number]['id'];
const VALID_CONSENT_PURPOSES = new Set<string>(DPDP_CONSENT_PURPOSES.map((p) => p.id));

const VALID_SPEECH = new Set<SpeechProviderId>(['elevenlabs', 'sarvam', 'openai_compatible', 'browser_local']);
const VALID_LLM = new Set<LlmProviderId>([
  'nvidia',
  'groq',
  'ollama',
  'sarvam',
  'gemini',
  'anthropic',
  'openai_compatible',
  'offline_deterministic',
]);
const VALID_KILL = new Set<KillSwitchMode>(['normal', 'info_only', 'human_only']);

function sendKnownError(reply: FastifyReply, err: unknown) {
  if (err instanceof ProviderMissingKeyError) {
    return reply.code(503).send({
      error: err.code,
      code: err.code,
      provider: err.provider,
      envVar: err.envVar,
      message: err.message,
    });
  }
  if (err instanceof Error && err.message.startsWith('Unknown call session:')) {
    return reply.code(404).send({ error: 'SESSION_NOT_FOUND', message: 'This call is no longer on the server.' });
  }
  const msg = err instanceof Error ? err.message : String(err);
  return reply.code(400).send({ error: 'BAD_REQUEST', message: msg });
}

export async function buildApp(opts: BuildAppOpts = {}): Promise<AurekaAppContext> {
  const devMode = opts.devMode === true || process.env.AUREKA_DEV_MODE === 'true';
  const dbPath = opts.dbPath ?? process.env.AUREKA_DB_PATH ?? path.resolve('data/aureka.db');
  const anchorPath =
    opts.anchorPath === undefined
      ? (process.env.AUREKA_ANCHOR_PATH ?? path.resolve('data/audit-anchor.ndjson'))
      : opts.anchorPath;

  // Fail closed on startup unless all required secrets are explicitly provided or dev mode is enabled.
  const missingErrors: string[] = [];
  let operatorToken = '';
  let operatorTokens: OperatorTokenEntry[] = [];
  let otpSeed: string | null = null;
  let anchorSecret: string | undefined;
  try {
    operatorTokens = resolveOperatorTokens(opts.operatorToken, opts.operatorTokens, dbPath, devMode);
    operatorToken = (operatorTokens.find((e) => e.role === 'operator') ?? operatorTokens[0]).token;
  } catch (err) {
    missingErrors.push(err instanceof Error ? err.message : String(err));
  }
  try {
    otpSeed = resolveOtpSeed(opts.otpSeed, devMode);
  } catch (err) {
    missingErrors.push(err instanceof Error ? err.message : String(err));
  }
  try {
    anchorSecret = resolveRequiredAnchorSecret(opts.anchorSecret, devMode);
  } catch (err) {
    missingErrors.push(err instanceof Error ? err.message : String(err));
  }
  if (missingErrors.length > 0) {
    throw new Error(
      `Refusing server startup (${missingErrors.join(' | ')}). Set OPERATOR_TOKEN, OTP_SEED, and ANCHOR_SECRET (or start with --dev / AUREKA_DEV_MODE=true for local development).`,
    );
  }

  const bankDbPath = opts.bankDbPath ?? process.env.AUREKA_BANK_DB_PATH ?? dbPath;
  const kbDbPath = opts.kbDbPath ?? process.env.AUREKA_KB_DB_PATH ?? dbPath;
  const bankIsPg = bankDbPath.startsWith('postgres://') || bankDbPath.startsWith('postgresql://');
  const kbIsPg = kbDbPath.startsWith('postgres://') || kbDbPath.startsWith('postgresql://');
  const bank: SqliteMockBank | PgMockBank = bankIsPg ? new PgMockBank(bankDbPath) : new SqliteMockBank(bankDbPath);
  if (bank instanceof PgMockBank) await bank.init();
  const kb: SqliteKbStore | PgKbStore = kbIsPg ? new PgKbStore(kbDbPath) : new SqliteKbStore(kbDbPath);
  if (kb instanceof PgKbStore) await kb.init();
  const auditDbPath = opts.auditDbPath ?? process.env.AUREKA_AUDIT_DB_PATH ?? dbPath;
  const auditIsPg = auditDbPath.startsWith('postgres://') || auditDbPath.startsWith('postgresql://');
  const auditStore: SqliteAuditAndFrictionStore | PgAuditStore = auditIsPg
    ? new PgAuditStore(auditDbPath, anchorPath, anchorSecret)
    : new SqliteAuditAndFrictionStore(auditDbPath, anchorPath, anchorSecret);
  if (auditStore instanceof PgAuditStore) await auditStore.init();

  // Prevent SQLITE_BUSY across concurrent connections or CLI swaps on the shared database
  try {
    if (bank instanceof SqliteMockBank) bank.db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
    if (kb instanceof SqliteKbStore) kb.db.exec('PRAGMA busy_timeout = 5000;');
    if (auditStore instanceof SqliteAuditAndFrictionStore) auditStore.db.exec('PRAGMA busy_timeout = 5000;');
  } catch {
    // Ignore on :memory:
  }

  // I14: the mock bank sits behind the typed BankAdapter contract on the
  // live path; the orchestrator hands this adapter (not the raw bank) to
  // the gateway for every card/read/status call. Delegation only — no
  // behaviour change (idempotency replay and status reconcile preserved).
  const bankAdapter = asFullBankAdapter(bank);

  const sharedSessionStorePath = opts.sharedSessionStorePath ?? process.env.AUREKA_SHARED_SESSION_STORE;
  const sharedSessionStore = sharedSessionStorePath
    ? (sharedSessionStorePath.startsWith('postgres://') || sharedSessionStorePath.startsWith('postgresql://')
      ? new PgSessionStore(sharedSessionStorePath)
      : new SqliteSessionStore(sharedSessionStorePath))
    : undefined;
  if (sharedSessionStore instanceof PgSessionStore) await sharedSessionStore.init();
  const orch = new CallOrchestrator({
    ...(bankIsPg ? {} : { bank: bank as SqliteMockBank }),
    bankAdapter,
    kb,
    auditStore,
    speechProviderId: opts.speechProviderId,
    llmProviderId: opts.llmProviderId,
    otpSeed,
    sharedSessionStore,
  });

  const redactPaths = [
    'req.headers.authorization',
    'req.headers["x-operator-token"]',
    'req.headers["x-session-id"]',
    'req.body.digits',
    'req.body.otp',
    'res.phoneInbox',
    '*.operatorToken',
    '*.anchorSecret',
    '*.otpSeed',
    '*.code',
  ];
  const logRequest = (request: FastifyRequest) => ({
    method: request.method,
    url: request.url.split('?', 1)[0].replace(/(\/(?:api|ws)\/call\/)S-[^/]+/, '$1:call'),
  });
  const loggerConfig: boolean | Record<string, unknown> =
    opts.logger === true
      ? { level: 'info', redact: { paths: redactPaths, censor: '[REDACTED]' }, serializers: { req: logRequest } }
      : opts.logger && typeof opts.logger === 'object'
        ? {
            redact: { paths: redactPaths, censor: '[REDACTED]' },
            serializers: { req: logRequest },
            ...opts.logger,
          }
        : false;

  const app = Fastify({
    logger: loggerConfig as never,
    bodyLimit: 64 * 1024,
  });

  const staticRoot =
    opts.staticDir === undefined ? path.resolve(MODULE_DIR, '../../web/dist') : opts.staticDir;
  const hasStaticSite = !!(staticRoot && fs.existsSync(staticRoot));

  const envOrigins = process.env.CORS_ORIGINS
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const corsOrigin: string[] | false =
    opts.corsOrigins !== undefined
      ? opts.corsOrigins
      : envOrigins && envOrigins.length > 0
        ? envOrigins
        : hasStaticSite
          ? false
          : ['http://localhost:5173', 'http://127.0.0.1:5173'];

  await app.register(cors, { origin: corsOrigin });
  await app.register(websocket, { options: { maxPayload: 2 * 1024 * 1024 } });

  // All currently operator-gated routes are mutations, so they require the
  // full `operator` role. A valid read-only token gets 403 (authenticated,
  // insufficient role); missing/invalid tokens get 401.
  const requireOperator = async (req: FastifyRequest, reply: FastifyReply) => {
    const entry = authenticateOperator(req, operatorTokens);
    if (!entry) {
      return reply.code(401).send({
        error: 'OPERATOR_AUTH_REQUIRED',
        message: 'Valid x-operator-token or Bearer token is required for operator actions.',
      });
    }
    if (entry.role !== 'operator') {
      return reply.code(403).send({
        error: 'OPERATOR_ROLE_INSUFFICIENT',
        message: 'This action requires the full operator role; the presented token is read-only.',
      });
    }
  };

  // Security: ensure raw keypad OTP digits are never echoed in logs or error hooks
  app.addHook('onError', (_req, _reply, _err, done) => {
    done();
  });

  // Rule 4 (wire): simulated-SMS codes stay server-side. Blank phoneInbox
  // codes in every HTTP payload so digits never reach a browser, log or DOM;
  // the demo keypad tap submits the latest code server-side instead.
  const redactPhoneInboxCodes = (value: unknown, depth = 0): void => {
    if (!value || typeof value !== 'object' || depth > 12) return;
    if (Array.isArray(value)) {
      for (const item of value) redactPhoneInboxCodes(item, depth + 1);
      return;
    }
    const rec = value as Record<string, unknown>;
    if (Array.isArray(rec.phoneInbox)) {
      for (const msg of rec.phoneInbox) {
        if (msg && typeof msg === 'object') (msg as Record<string, unknown>).code = '';
      }
    }
    for (const key of Object.keys(rec)) {
      if (key !== 'phoneInbox') redactPhoneInboxCodes(rec[key], depth + 1);
    }
  };
  app.addHook('onSend', async (req, reply, payload: unknown) => {
    if (!reply.raw.headersSent) {
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('X-Frame-Options', 'DENY');
      reply.header('Referrer-Policy', 'no-referrer');
      if (req.url === '/api' || req.url.startsWith('/api/')) {
        reply.header('Cache-Control', 'no-store');
      }
    }
    if (typeof payload === 'string' && payload.includes('phoneInbox')) {
      try {
        const parsed = JSON.parse(payload) as unknown;
        redactPhoneInboxCodes(parsed);
        return JSON.stringify(parsed);
      } catch {
        return payload;
      }
    }
    if (payload && typeof payload === 'object') redactPhoneInboxCodes(payload);
    return payload;
  });

  let localProbe = orch.getProviderStatus().llm.id === 'ollama' ? await checkLocalModel() : undefined;
  const getHealth = (): AurekaHealthPayload => {
    const chain = auditStore.verifyChain();
    const providers = orch.getProviderStatus();
    const usage = new UsageLedger();
    const row = usage.summary().find((entry) => entry.service === 'elevenlabs');
    usage.close();
    const cap = serviceLimits('elevenlabs').cap;
    return {
      instanceId: process.env.AUREKA_INSTANCE_ID ?? `pid-${process.pid}`,
      ok: true,
      elevenLabsBudget: { cap, reservedCredits: Number(row?.units ?? 0), remaining: Math.max(0, cap - Number(row?.units ?? 0)), classification: 'LOCAL_CONSERVATIVE_RESERVATION' },
      dbPath,
      anchorPath,
      uptimeSec: Math.round(process.uptime()),
      killSwitch: orch.gw.killSwitch,
      chainOk: chain.ok,
      entryCount: chain.entryCount,
      anchorCount: chain.anchorCount,
      bankProvenance: bank.getProvenance(),
      kbProvenance: kb.getProvenance(),
      providers,
      providerSummary: buildProviderSummary(providers, localProbe),
    };
  };

  const refreshHealth = async () => {
    localProbe = orch.getProviderStatus().llm.id === 'ollama' ? await checkLocalModel() : undefined;
    return getHealth();
  };
  app.get('/api/health', refreshHealth);
  app.get('/health', refreshHealth);

  // Readiness: every store must actually answer. 503 (not a crash) when a check fails.
  const readiness = async (_req: unknown, reply: { code(n: number): { send(p: unknown): unknown } }) => {
    const checks: Record<string, boolean> = {};
    try { checks.bank = bank.getProvenance().customerCount > 0; } catch { checks.bank = false; }
    try { checks.kb = kb.listChunks().length > 0; } catch { checks.kb = false; }
    try { checks.auditChain = auditStore.verifyChain().ok; } catch { checks.auditChain = false; }
    const ready = Object.values(checks).every(Boolean);
    return reply.code(ready ? 200 : 503).send({ ready, checks, killSwitch: orch.gw.killSwitch, ts: new Date().toISOString() });
  };
  app.get('/ready', readiness);
  app.get('/api/ready', readiness);

  app.get('/api/providers', async () => orch.getProviderStatus());

  app.post<{ Body: { speechProviderId?: SpeechProviderId; llmProviderId?: LlmProviderId } }>(
    '/api/providers/config',
    { preHandler: requireOperator },
    async (req, reply) => {
      const body = req.body ?? {};
      if (body.speechProviderId && !VALID_SPEECH.has(body.speechProviderId)) {
        return reply.code(400).send({ error: 'INVALID_SPEECH_PROVIDER' });
      }
      if (body.llmProviderId && !VALID_LLM.has(body.llmProviderId)) {
        return reply.code(400).send({ error: 'INVALID_LLM_PROVIDER' });
      }
      return orch.setProviders({
        speechProviderId: body.speechProviderId,
        llmProviderId: body.llmProviderId,
      });
    },
  );

  app.get('/api/bank/customers', async () => {
    const provenance = bank.getProvenance();
    const customers = bank.listCustomers().map((c) => ({
      id: c.id,
      key: c.key,
      name: provenance.sourceKind === 'OFFICIAL_UC3_EXCEL' ? 'Customer' : c.name,
      mobile: c.mobile,
      savingsAccounts: c.savingsAccounts.map((a) => ({
        last4: a.last4,
        type: a.type,
      })),
      cards: c.cards.map((k) => {
        const g = orch.gw.cards.get(k.id);
        return {
          id: k.id,
          kind: k.kind,
          last4: k.last4,
          variant: k.variant,
          status: g?.status ?? k.status,
          ecom: g?.ecom ?? k.ecom,
          pos: g?.pos ?? k.pos,
          atm: g?.atm ?? k.atm,
        };
      }),
    }));
    return {
      provenance,
      unknownLine: UNKNOWN_LINE,
      customers,
    };
  });

  app.post('/api/bank/reset', { preHandler: requireOperator }, async () => {
    orch.resetDemoWorld();
    return { ok: true, provenance: bank.getProvenance() };
  });

  app.get('/api/kb/chunks', async () => ({
    provenance: kb.getProvenance(),
    chunks: kb.listChunks(),
  }));

  // Cycle 23: the per-call token (issued once at call start to the starter)
  // binds EVERY per-call route and the call WebSocket — not only GET state.
  // Snapshot-returning routes additionally strip the token from responses.
  const callTokenValid = (id: string, provided: unknown): boolean => {
    try {
      const snap = orch.getSnapshot(id);
      return typeof provided === 'string' && !!snap.callToken && tokenEquals(provided, snap.callToken);
    } catch {
      return false;
    }
  };
  const requireCallToken = async (req: FastifyRequest, reply: FastifyReply, id: string): Promise<boolean> => {
    // Shared-store mode: preload the session from the shared store first so
    // cold instances validate tokens/session existence correctly.
    await orch.ensureSessionLoaded(id);
    // Unknown/ended sessions pass through so handlers keep their existing
    // 404 / idempotent-no-op semantics; known sessions fail closed.
    try {
      orch.getSnapshot(id);
    } catch {
      return true;
    }
    if (callTokenValid(id, req.headers['x-call-token'])) return true;
    reply.code(401).send({ error: 'CALL_TOKEN_REQUIRED', message: 'Valid x-call-token is required for this call.' });
    return false;
  };
  const stripCallToken = <T extends { callToken?: string }>(snap: T): Omit<T, 'callToken'> => {
    const { callToken: _omitted, ...rest } = snap;
    return rest;
  };

  app.post<{
    Body: {
      callerLine: string;
      lang?: Lang;
      condition?: 'clean' | 'telephony_8khz_g711';
      synthesizeGreeting?: boolean;
      simpleLanguage?: boolean;
    };
  }>('/api/call/start', async (req, reply) => {
    try {
      const { callerLine, lang, condition, synthesizeGreeting, simpleLanguage } = req.body ?? {};
      if (!callerLine || typeof callerLine !== 'string') {
        return reply.code(400).send({ error: 'callerLine is required' });
      }
      if (lang !== undefined && lang !== 'en' && lang !== 'hi') {
        return reply.code(400).send({ error: 'lang must be en or hi' });
      }
      if (condition !== undefined && condition !== 'clean' && condition !== 'telephony_8khz_g711') {
        return reply.code(400).send({ error: 'Unsupported audio condition' });
      }
      return await orch.startCall({ callerLine, lang, condition, synthesizeGreeting, simpleLanguage: simpleLanguage === true });
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{ Params: { id: string }; Body: { enabled: boolean } }>('/api/call/:id/simple-language', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      if (typeof req.body?.enabled !== 'boolean') {
        return reply.code(400).send({ error: 'enabled must be a boolean' });
      }
      orch.setSimpleLanguage(req.params.id, req.body.enabled);
      return stripCallToken(orch.getSnapshot(req.params.id));
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{ Params: { id: string }; Body: { lang: Lang } }>('/api/call/:id/language', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const lang = req.body?.lang;
      if (lang !== 'en' && lang !== 'hi') {
        return reply.code(400).send({ error: 'lang must be en or hi' });
      }
      return stripCallToken(orch.setLanguage(req.params.id, lang));
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{
    Params: { id: string };
    Body: { text: string; vadMs?: number; synthesizeTts?: boolean; injectWrongProposal?: boolean };
  }>('/api/call/:id/utterance', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const { text, vadMs, synthesizeTts, injectWrongProposal } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        return reply.code(400).send({ error: 'text must be a non-empty string' });
      }
      if (injectWrongProposal === true && !isFullOperator(req, operatorTokens)) {
        const entry = authenticateOperator(req, operatorTokens);
        return reply.code(entry ? 403 : 401).send(
          entry
            ? { error: 'OPERATOR_ROLE_INSUFFICIENT', message: 'This action requires the full operator role; the presented token is read-only.' }
            : { error: 'OPERATOR_AUTH_REQUIRED', message: 'Valid x-operator-token or Bearer token is required for operator actions.' },
        );
      }
      return await orch.handleTextTurn(req.params.id, text, { vadMs, synthesizeTts, injectWrongProposal: injectWrongProposal === true });
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{
    Params: { id: string };
    Body: { audioBase64: string; vadMs?: number; synthesizeTts?: boolean };
  }>('/api/call/:id/audio', { bodyLimit: 10 * 1024 * 1024 }, async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const { audioBase64, vadMs, synthesizeTts } = req.body ?? {};
      if (typeof audioBase64 !== 'string' || !audioBase64) {
        return reply.code(400).send({ error: 'audioBase64 is required' });
      }
      const wavBuf = Buffer.from(audioBase64, 'base64');
      return await orch.handleAudioTurn(req.params.id, wavBuf, { vadMs, synthesizeTts });
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{
    Params: { id: string };
    Body: { digits: string; synthesizeTts?: boolean };
  }>('/api/call/:id/keypad', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const digits = req.body?.digits;
      if (typeof digits !== 'string' || !digits.replace(/\D/g, '')) {
        return reply.code(400).send({ error: 'digits must contain keypad numerals' });
      }
      // Rule 4: keypad digits are immediately stripped/hashed in OtpService and NEVER logged
      return await orch.handleKeypad(req.params.id, digits, { synthesizeTts: req.body?.synthesizeTts });
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  // Demo "Tap to Key OTP": the latest simulated-SMS code is submitted to the
  // gateway server-side; digits never transit the browser (see wire redaction).
  app.post<{
    Params: { id: string };
    Body: { synthesizeTts?: boolean };
  }>('/api/call/:id/keypad/latest-sms', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      return await orch.handleLatestSmsKeypad(req.params.id, { synthesizeTts: req.body?.synthesizeTts });
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  // Rule-4 demo probe: speak the latest simulated-SMS code aloud server-side
  // so the scrubber path runs without exposing digits to the browser.
  app.post<{ Params: { id: string }; Body: { synthesizeTts?: boolean } }>('/api/call/:id/speak-latest-otp-probe', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      return await orch.handleSpokenLatestSmsProbe(req.params.id, { synthesizeTts: req.body?.synthesizeTts });
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{ Params: { id: string }; Body: { text: string } }>('/api/call/:id/tts', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const text = req.body?.text;
      if (typeof text !== 'string' || !text.trim()) {
        return reply.code(400).send({ error: 'text must be a non-empty string' });
      }
      const res = await orch.synthesizeForSession(req.params.id, text);
      if (res.ttsError) {
        return reply.code(res.ttsError.code === 'PROVIDER_KEY_MISSING' ? 503 : 502).send(res.ttsError);
      }
      return res;
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  // Streaming TTS replay: NDJSON lines {chunk} as Bulbul audio arrives,
  // terminal {done:true,...} or {done:false,error}. Same call-token and
  // approved-text guards as /tts; falls back client-side to whole-clip.
  app.post<{ Params: { id: string }; Body: { text: string } }>('/api/call/:id/tts-stream', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const text = req.body?.text;
      if (typeof text !== 'string' || !text.trim()) {
        return reply.code(400).send({ error: 'text must be a non-empty string' });
      }
      let headersSent = false;
      let clientClosed = false;
      req.raw.on('close', () => { clientClosed = true; });
      const ensureHeaders = () => {
        if (headersSent) return;
        headersSent = true;
        reply.hijack();
        reply.raw.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' });
      };
      try {
        const res = await orch.streamSynthesizeForSession(req.params.id, text, (chunk) => {
          if (clientClosed) return;
          ensureHeaders();
          reply.raw.write(JSON.stringify({ chunk }) + '\n');
        });
        if (clientClosed) {
          if (headersSent) reply.raw.end();
          return reply;
        }
        if (res.ttsError && !headersSent) {
          return reply.code(res.ttsError.code === 'PROVIDER_KEY_MISSING' ? 503 : 502).send(res.ttsError);
        }
        ensureHeaders();
        if (res.ttsError) {
          reply.raw.write(JSON.stringify({ done: false, error: res.ttsError }) + '\n');
        } else {
          reply.raw.write(JSON.stringify({ done: true, mimeType: res.mimeType, firstByteMs: res.firstByteMs, latencyMs: res.latencyMs, spokenText: res.spokenText }) + '\n');
        }
        reply.raw.end();
        return reply;
      } catch (streamErr) {
        if (headersSent) {
          if (!clientClosed) {
            reply.raw.write(JSON.stringify({ done: false, error: { code: 'TTS_STREAM_FAILED', message: streamErr instanceof Error ? streamErr.message : String(streamErr) } }) + '\n');
            reply.raw.end();
          }
          return reply;
        }
        throw streamErr;
      }
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{ Params: { id: string }; Body: { stopLatencyMs?: number; heardRatio?: number; heardSource?: string } }>('/api/call/:id/barge-in', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const stopLatencyMs = typeof req.body?.stopLatencyMs === 'number' ? req.body.stopLatencyMs : undefined;
      const heardRatio = typeof req.body?.heardRatio === 'number' ? req.body.heardRatio : undefined;
      const heardSource = typeof req.body?.heardSource === 'string' ? req.body.heardSource : undefined;
      return stripCallToken(await orch.recordBargeIn(req.params.id, stopLatencyMs, { ratio: heardRatio, source: heardSource }));
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.get<{ Params: { id: string } }>('/api/call/:id/state', async (req, reply) => {
    try {
      // B1/Cycle 23: state reads are bound to the call's own session token
      // (issued at call start to the starter only). The token is never echoed.
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      return stripCallToken(orch.getSnapshot(req.params.id));
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.delete<{ Params: { id: string } }>('/api/call/:id', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      await orch.endCall(req.params.id);
      return { ok: true };
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{ Body: { mode: KillSwitchMode; actor?: string } }>(
    '/api/kill-switch',
    { preHandler: requireOperator },
    async (req, reply) => {
      const mode = req.body?.mode;
      if (!mode || !VALID_KILL.has(mode)) {
        return reply.code(400).send({ error: 'mode must be normal | info_only | human_only' });
      }
      orch.gw.setKillSwitch(mode, req.body?.actor ?? 'operator-ui');
      return { ok: true, killSwitch: orch.gw.killSwitch };
    },
  );

  app.get('/api/audit/verify', async () => {
    let verify: ReturnType<typeof auditStore.verifyChain>;
    let stale = false;
    try {
      verify = auditStore instanceof PgAuditStore ? await auditStore.verifyChainAsync() : auditStore.verifyChain();
    } catch {
      // Full scan can lose pool contention right after heavy load; serve the
      // last incrementally-verified result instead of a bare 500.
      verify = auditStore.verifyChain();
      stale = true;
    }
    return {
      dbPath,
      anchorPath,
      ...verify,
      ...(stale ? { stale: true } : {}),
    };
  });

  app.get<{ Querystring: { limit?: string } }>('/api/audit/entries', async (req) => {
    const limit = Math.min(500, Math.max(1, Number(req.query?.limit ?? 100) || 100));
    const all = auditStore.listAuditEntries();
    return {
      total: all.length,
      entries: all.slice(-limit).map((entry) => ({ ...entry, session: publicCallRef(entry.session) })),
      checkpoints: auditStore.anchor.list(),
    };
  });

  app.get('/api/audit/anchor', async () => ({
    checkpoints: auditStore.anchor.list(),
    verify: auditStore.verifyChain(),
  }));

  app.post('/api/audit/anchor', { preHandler: requireOperator }, async () => {
    const checkpoint = auditStore.anchorNow();
    return { checkpoint, verify: auditStore.verifyChain() };
  });

  /** Non-destructive simulation: clones the live chain in memory, tampers one entry, and verifies anchor rejection. */
  app.post('/api/audit/simulate-tamper', { preHandler: requireOperator }, async () => {
    const realVerify = auditStore.verifyChain();
    const entries = auditStore.listAuditEntries().map((e) => ({
      ...e,
      data: { ...e.data },
    }));
    if (entries.length === 0) {
      return {
        realChainValid: realVerify.ok,
        simulatedTamperDetected: false,
        reason: 'No audit entries yet; start a call first.',
      };
    }
    const targetIdx = Math.max(0, Math.floor(entries.length / 2));
    entries[targetIdx].data = { ...entries[targetIdx].data, _tamperedByCheck: true };
    const simCheck = auditStore.anchor.verifyAgainstEntries(entries);
    return {
      realChainValid: realVerify.ok,
      simulatedTamperDetected: !simCheck.ok,
      mutatedEntrySeq: entries[targetIdx].seq,
      brokenAt: simCheck.brokenAt ?? entries[targetIdx].seq,
      error: simCheck.error ?? 'Hash chain mismatch detected by tamper simulation',
    };
  });

  app.get('/api/friction', async () => {
    const interactions = auditStore.listInteractions();
    return {
      resolution: computeResolutionMetrics(interactions, auditStore.listAuditEntries()),
      summary: auditStore.getFrictionSummary(),
      interactions: interactions.map(({ maskedTranscript: _transcript, ...row }) => ({
        ...row, sessionId: publicCallRef(row.sessionId),
      })),
      latencySpans: auditStore.listLatencySpans(100).map((span) => ({ ...span, sessionId: publicCallRef(span.sessionId) })),
    };
  });

  // S06: DPDP notice + purpose-limited consent recording (prototype).
  // Public pre-call surface: the caller records their own choice before a
  // call starts. Only a pseudonymised subject reference reaches the audit
  // log — raw identifiers, caller lines and any secrets are never stored here.
  app.get('/api/privacy/notice', async () => ({
    noticeVersion: DPDP_NOTICE_VERSION,
    title: 'Privacy notice — AUreka prototype voice banking (SIMULATED)',
    summary:
      'This prototype processes your call to answer banking questions and check actions. ' +
      'Keypad verification digits go straight to the gateway and are never shown to the AI, spoken, or logged. ' +
      'You may decline or withdraw consent; automated processing then stops and you are offered a human handoff.',
    purposes: DPDP_CONSENT_PURPOSES,
    rights: [
      'Withdraw consent for future processing by recording a withdrawal or asking on the call.',
      'Request erasure of your transcript/analytics via the DPDP erasure endpoint.',
      'Ask the agent to transfer you to a human at any time.',
    ],
    retention:
      'Interaction transcripts/analytics expire after the 90-day retention TTL and are wiped on validated erasure. ' +
      'Masked security audit events and the hash chain are retained for chain integrity (see docs/DPIA-NOTE.md).',
    limits:
      'Prototype notice only — not a certified DPDP consent-manager flow and not legal advice.',
  }));

  // I07 agent-assist: human-agent disposition fed back onto the audit chain
  // (operator role required; ticket refs are masked HO-#### ids only).
  app.post<{ Body: { ticket?: unknown; disposition?: unknown } }>(
    '/api/handoffs/disposition',
    { preHandler: requireOperator },
    async (req, reply) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const ticket = typeof body.ticket === 'string' ? body.ticket : '';
      if (!/^HO-\d+$/.test(ticket)) {
        return reply.code(400).send({ error: 'INVALID_DISPOSITION_REQUEST', message: 'ticket must be a masked handoff reference (HO-<digits>).' });
      }
      if (typeof body.disposition !== 'string' || !(DISPOSITION_CODES as readonly string[]).includes(body.disposition)) {
        return reply.code(400).send({ error: 'INVALID_DISPOSITION_REQUEST', message: `disposition must be one of: ${DISPOSITION_CODES.join(', ')}.` });
      }
      const entry = orch.audit.append('SYSTEM', 'handoff_disposition', { ticket, disposition: body.disposition });
      return { ok: true, ticket, disposition: body.disposition, auditSeq: entry.seq };
    },
  );

  app.post<{ Body: { subjectRef?: unknown; granted?: unknown; purposes?: unknown; noticeVersion?: unknown; lang?: unknown } }>(
    '/api/privacy/consent',
    async (req, reply) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const granted = body.granted;
      if (typeof granted !== 'boolean') {
        return reply.code(400).send({ error: 'INVALID_CONSENT_REQUEST', message: 'granted must be a boolean.' });
      }
      if (body.noticeVersion !== DPDP_NOTICE_VERSION) {
        return reply.code(400).send({
          error: 'NOTICE_VERSION_MISMATCH',
          message: `noticeVersion must be the current notice version (${DPDP_NOTICE_VERSION}).`,
        });
      }
      if (body.lang !== undefined && body.lang !== 'en' && body.lang !== 'hi') {
        return reply.code(400).send({ error: 'INVALID_CONSENT_REQUEST', message: 'lang must be en or hi when supplied.' });
      }
      let purposes: string[] = [];
      if (body.purposes !== undefined) {
        if (!Array.isArray(body.purposes) || body.purposes.some((p) => typeof p !== 'string' || !VALID_CONSENT_PURPOSES.has(p))) {
          return reply.code(400).send({
            error: 'INVALID_CONSENT_REQUEST',
            message: `purposes must be a subset of: ${[...VALID_CONSENT_PURPOSES].join(', ')}.`,
          });
        }
        purposes = [...new Set(body.purposes as string[])];
      }
      if (granted && purposes.length === 0) {
        return reply.code(400).send({ error: 'INVALID_CONSENT_REQUEST', message: 'At least one purpose is required when granting consent.' });
      }
      const subjectRef = typeof body.subjectRef === 'string' && body.subjectRef.trim() ? body.subjectRef.trim() : null;
      const entry = orch.audit.append('SYSTEM', 'dpdp_consent_recorded', {
        customerPseudoId: subjectRef ? auditStore.pseudonymizeCustomer(subjectRef) : null,
        granted,
        purposes,
        noticeVersion: DPDP_NOTICE_VERSION,
        lang: typeof body.lang === 'string' ? body.lang : null,
      });
      return {
        ok: true,
        granted,
        purposes,
        noticeVersion: DPDP_NOTICE_VERSION,
        auditSeq: entry.seq,
        recordedAt: entry.ts,
      };
    },
  );

  app.delete<{ Params: { customerId: string } }>('/api/privacy/customer/:customerId', async (req, reply) => {
    const sessionHeader = req.headers['x-session-id'];
    const sessionId = typeof sessionHeader === 'string' ? sessionHeader.trim() : '';
    if (sessionId) await orch.ensureSessionLoaded(sessionId);
    // Cycle 24: a bare session id is public-ish knowledge (it rides snapshots);
    // self-service erasure additionally requires possession of that call's
    // token, exactly like every other per-call route.
    const verifiedSelf =
      !!sessionId &&
      callTokenValid(sessionId, req.headers['x-call-token']) &&
      orch.isCustomerVerifiedInSession(sessionId, req.params.customerId);
    const opEntry = authenticateOperator(req, operatorTokens);
    const fullOperator = opEntry?.role === 'operator';
    if (!fullOperator && !verifiedSelf) {
      return reply.code(403).send({
        error: 'FORBIDDEN',
        message: 'DPDP customer erasure requires valid operator authorization or an OTP-verified session presenting its call token for that customer.',
      });
    }
    const erasedRows = auditStore.eraseCustomerData(req.params.customerId);
    orch.forgetCaseForCustomer(req.params.customerId);
    orch.audit.append('SYSTEM', 'dpdp_customer_erased', {
      customerPseudoId: auditStore.pseudonymizeCustomer(req.params.customerId),
      erasedRows,
      authorizedVia: verifiedSelf ? 'verified_customer_session' : 'operator',
      operatorId: verifiedSelf ? null : (opEntry?.id ?? null),
    });
    return { ok: true, customerId: req.params.customerId, erasedRows };
  });

  app.get<{ Params: { id: string } }>('/ws/call/:id', { websocket: true }, async (socket, req) => {
    const sessionId = req.params.id;
    // Cycle 23: the call WebSocket is bound to the call's own token too —
    // a bare session id must never accept turns or return snapshots.
    await orch.ensureSessionLoaded(sessionId);
    const wsToken = (req.query as { callToken?: unknown } | undefined)?.callToken;
    if (!callTokenValid(sessionId, wsToken)) {
      socket.close(4401, 'CALL_TOKEN_REQUIRED');
      return;
    }
    // Streaming STT over this socket: client sends audio_stream_start,
    // audio_chunk (PCM16 16kHz base64), audio_stream_end; server feeds
    // chunks into dialogueManager.handleAudioStream (S01 gate + session
    // lock apply before any audio reaches ASR) and replies with
    // asr_partial events as Saaras partials arrive, then turn_result.
    interface ChunkStreamState {
      queue: Buffer[];
      done: boolean;
      wake: (() => void) | null;
      timer: ReturnType<typeof setTimeout> | null;
    }
    const MAX_CHUNK_QUEUE = 100;
    const safeSend = (data: string) => {
      if (socket.readyState === 1) {
        try {
          socket.send(data);
        } catch {
          // Ignore send races on closing sockets
        }
      }
    };
    let chunkStream: ChunkStreamState | null = null;
    const pushChunk = (buf: Buffer): boolean => {
      if (!chunkStream) return false;
      if (chunkStream.queue.length >= MAX_CHUNK_QUEUE) {
        safeSend(wsJson({ type: 'error', code: 'STREAM_QUEUE_OVERFLOW', error: 'Audio chunk queue limit exceeded.' }));
        endChunkStream();
        return false;
      }
      chunkStream.queue.push(buf);
      const wake = chunkStream.wake;
      chunkStream.wake = null;
      wake?.();
      return true;
    };
    const endChunkStream = () => {
      if (!chunkStream) return;
      chunkStream.done = true;
      if (chunkStream.timer) clearTimeout(chunkStream.timer);
      chunkStream.timer = null;
      const wake = chunkStream.wake;
      chunkStream.wake = null;
      wake?.();
    };
    async function* chunkGenerator(state: ChunkStreamState): AsyncGenerator<Buffer> {
      for (;;) {
        const next = state.queue.shift();
        if (next) {
          yield next;
          continue;
        }
        if (state.done) return;
        await new Promise<void>((resolve) => {
          state.wake = resolve;
        });
      }
    }
    const sendWsError = (err: unknown) => {
      if (err instanceof ProviderMissingKeyError) {
        safeSend(wsJson({ type: 'error', code: err.code, provider: err.provider, envVar: err.envVar, error: err.message }));
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      const code = message.startsWith('STREAMING_STT_UNSUPPORTED') ? 'STREAMING_STT_UNSUPPORTED' : undefined;
      safeSend(wsJson({ type: 'error', ...(code ? { code } : {}), error: message }));
    };
    socket.on('error', () => {
      endChunkStream();
    });
    socket.on('close', () => {
      endChunkStream();
    });

    socket.on('message', async (raw: unknown) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          type?: string;
          text?: string;
          audioBase64?: string;
          digits?: string;
          lang?: Lang;
          stopLatencyMs?: number;
          heardRatio?: number;
          heardSource?: string;
          vadMs?: number;
          synthesizeTts?: boolean;
          expectedDurationSec?: number;
        };
        if (msg.type === 'audio_stream_start') {
          if (chunkStream) {
            safeSend(wsJson({ type: 'error', code: 'STREAM_ALREADY_ACTIVE', error: 'A streaming audio session is already active on this socket.' }));
            return;
          }
          const state: ChunkStreamState = { queue: [], done: false, wake: null, timer: null };
          chunkStream = state;
          // Safety net: never hold the session turn lock forever on a
          // client that vanishes mid-utterance.
          state.timer = setTimeout(() => endChunkStream(), 60000);
          state.timer.unref?.();
          safeSend(wsJson({ type: 'audio_stream_started' }));
          void (async () => {
            try {
              const res = await orch.handleAudioStream(sessionId, chunkGenerator(state), {
                synthesizeTts: msg.synthesizeTts,
                expectedDurationSec: typeof msg.expectedDurationSec === 'number' && msg.expectedDurationSec > 0 ? msg.expectedDurationSec : undefined,
                onPartial: (text) => {
                  safeSend(wsJson({ type: 'asr_partial', text }));
                },
              });
              const { phoneInbox: _omittedInbox, ...wsTurnPayload } = res;
              safeSend(wsJson({ type: 'turn_result', payload: { ...wsTurnPayload, phoneInbox: [] } }));
            } catch (err) {
              sendWsError(err);
            } finally {
              if (chunkStream === state) chunkStream = null;
              if (state.timer) clearTimeout(state.timer);
            }
          })();
          return;
        }
        if (msg.type === 'audio_chunk' && typeof msg.audioBase64 === 'string') {
          if (!chunkStream) {
            safeSend(wsJson({ type: 'error', code: 'NO_ACTIVE_STREAM', error: 'Send audio_stream_start before audio_chunk.' }));
            return;
          }
          pushChunk(Buffer.from(msg.audioBase64, 'base64'));
          return;
        }
        if (msg.type === 'audio_stream_end') {
          endChunkStream();
          return;
        }
        if (msg.type === 'utterance' && typeof msg.text === 'string') {
          const res = await orch.handleTextTurn(sessionId, msg.text, {
            vadMs: msg.vadMs,
            synthesizeTts: msg.synthesizeTts,
          });
          // Never echo caller simulated SMS inbox codes over the call WebSocket stream
          const { phoneInbox: _omittedInbox, ...wsTurnPayload } = res;
          safeSend(wsJson({ type: 'turn_result', payload: { ...wsTurnPayload, phoneInbox: [] } }));
        } else if (msg.type === 'audio' && typeof msg.audioBase64 === 'string') {
          const res = await orch.handleAudioTurn(sessionId, Buffer.from(msg.audioBase64, 'base64'), {
            vadMs: msg.vadMs,
            synthesizeTts: msg.synthesizeTts,
          });
          const { phoneInbox: _omittedInbox, ...wsTurnPayload } = res;
          safeSend(wsJson({ type: 'turn_result', payload: { ...wsTurnPayload, phoneInbox: [] } }));
        } else if (msg.type === 'keypad' && typeof msg.digits === 'string') {
          const res = await orch.handleKeypad(sessionId, msg.digits, { synthesizeTts: msg.synthesizeTts });
          const { phoneInbox: _omittedInbox, ...wsTurnPayload } = res;
          safeSend(wsJson({ type: 'turn_result', payload: { ...wsTurnPayload, phoneInbox: [] } }));
        } else if (msg.type === 'barge_in') {
          const snap = await orch.recordBargeIn(sessionId, msg.stopLatencyMs, {
            ratio: typeof msg.heardRatio === 'number' ? msg.heardRatio : undefined,
            source: typeof msg.heardSource === 'string' ? msg.heardSource : undefined,
          });
          const { phoneInbox: _omittedInbox, callToken: _omittedToken, ...safeSnapshot } = snap;
          safeSend(wsJson({ type: 'barge_in_ack', payload: { ...safeSnapshot, phoneInbox: [] } }));
        } else if (msg.type === 'language' && (msg.lang === 'en' || msg.lang === 'hi')) {
          const snap = orch.setLanguage(sessionId, msg.lang);
          const { callToken: _omittedWsToken, ...publicSnap } = snap;
          safeSend(wsJson({ type: 'snapshot', payload: { ...publicSnap, phoneInbox: snap.phoneInbox.map((m) => ({ ...m, code: '' })) } }));
        } else {
          safeSend(wsJson({ type: 'error', error: 'UNSUPPORTED_WS_MESSAGE' }));
        }
      } catch (err) {
        if (err instanceof ProviderMissingKeyError) {
          safeSend(
            wsJson({
              type: 'error',
              code: err.code,
              provider: err.provider,
              envVar: err.envVar,
              error: err.message,
            }),
          );
        } else {
          safeSend(
            wsJson({
              type: 'error',
              error: err instanceof Error ? err.message : String(err),
            }),
          );
        }
      }
    });
  });

  // Optional static SPA hosting for built `apps/web/dist` (anchored relative to module path)
  if (hasStaticSite && staticRoot) {
    await app.register(fastifyStatic, {
      root: staticRoot,
      prefix: '/',
      wildcard: false,
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.method !== 'GET' || req.url === '/api' || req.url.startsWith('/api/') || req.url.startsWith('/ws/') || req.url === '/ready' || req.url === '/health') {
        return reply.code(404).send({ error: 'NOT_FOUND' });
      }
      return reply.sendFile('index.html');
    });
  }

  return {
    app,
    orch,
    bank,
    bankAdapter,
    kb,
    auditStore,
    dbPath,
    anchorPath,
    operatorToken,
    operatorIdentities: operatorTokens.map(({ id, role }) => ({ id, role })),
    getHealth,
    async close() {
      await app.close();
      await sharedSessionStore?.close();
      await auditStore.close();
      try {
        if (bank instanceof PgMockBank) await bank.close();
        else bank.close();
        if (kb instanceof PgKbStore) await kb.close();
        else kb.close();
      } catch {
        // Ignore already-closed handles
      }
    },
  };
}
