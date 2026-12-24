import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { KillSwitchMode } from '@aureka/gateway';
import { ProviderMissingKeyError, type LlmProviderId, type SpeechProviderId } from '@aureka/voice';

// Caller-only simulated delivery is excluded at every nesting depth from every call WS event.
export const wsJson = (payload: unknown): string => JSON.stringify(payload, (key, value) => key === 'phoneInbox' ? [] : value);
export const publicCallRef = (id: string): string => id.startsWith('S-')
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
export function resolveOperatorTokens(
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

export function resolveOtpSeed(explicitSeed: string | null | undefined, devMode: boolean): string | null {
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

export function resolveRequiredAnchorSecret(explicitSecret: string | undefined, devMode: boolean): string | undefined {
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

export function tokenEquals(provided: string, expected: string): boolean {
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
export function authenticateOperator(req: FastifyRequest, tokens: OperatorTokenEntry[]): OperatorTokenEntry | null {
  const provided = extractOperatorToken(req);
  if (!provided) return null;
  let match: OperatorTokenEntry | null = null;
  for (const entry of tokens) {
    if (tokenEquals(provided, entry.token)) match = entry;
  }
  return match;
}

export function isFullOperator(req: FastifyRequest, tokens: OperatorTokenEntry[]): boolean {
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

export const VALID_SPEECH = new Set<SpeechProviderId>(['elevenlabs', 'sarvam', 'openai_compatible', 'browser_local']);
export const VALID_LLM = new Set<LlmProviderId>([
  'nvidia',
  'groq',
  'ollama',
  'sarvam',
  'gemini',
  'anthropic',
  'openai_compatible',
  'offline_deterministic',
]);
export const VALID_KILL = new Set<KillSwitchMode>(['normal', 'info_only', 'human_only']);

export function sendKnownError(reply: FastifyReply, err: unknown) {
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

