import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type { AuditEntry, InteractionRecord } from '@aureka/audit';
import type { SqliteMockBank } from '@aureka/bank';
import type { KillSwitchMode } from '@aureka/gateway';
import type { SqliteKbStore } from '@aureka/kb';
import {
  UsageLedger,
  elevenProofPath,
  requireGroqFreeAccount,
  requireNvidiaFreeAccount,
  serviceLimits,
  type ProviderStatusSnapshot,
} from '@aureka/voice';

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

export function buildProviderSummary(
  status: ProviderStatusSnapshot,
  localProbe?: { ok: boolean; reason?: string },
  preloadedUsage?: ReturnType<UsageLedger['summary']>,
): ProviderSummary {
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
  let usage = preloadedUsage;
  if (!usage) {
    const ledger = new UsageLedger();
    try {
      usage = ledger.summary();
    } finally {
      ledger.close();
    }
  }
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
  /** Cross-instance session persistence mode (no DSN values, label only). */
  sessionStore: 'postgres' | 'sqlite-file' | 'ephemeral';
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

