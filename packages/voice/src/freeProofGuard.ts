import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PROJECT_ROOT, UsageBlockedError, UsageLedger, serviceLimits, writableDbPath } from './quotaClient.ts';

export interface FreeProofOptions {
  service: 'groq' | 'nvidia';
  filename: string;
  expectedStatus: 'VERIFIED_FREE' | 'VERIFIED_FREE_PROTOTYPE';
  requireOverageFalse?: boolean;
}

/**
 * Verifies a recent (24h), credential-bound user attestation confirming the
 * provider organisation has no paid billing enabled. Never enables billing.
 */
export function verifyUserConfirmedFreeProof(apiKey: string, opts: FreeProofOptions): void {
  const file = writableDbPath(path.resolve(PROJECT_ROOT, 'data', opts.filename));
  let parsed: Record<string, unknown>;
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('invalid proof envelope');
    }
    parsed = raw as Record<string, unknown>;
  } catch {
    throw new UsageBlockedError('BLOCKED_BILLING', opts.service);
  }
  const age = Date.now() - Date.parse(String(parsed.recordedAt ?? ''));
  const fingerprint = createHash('sha256').update(apiKey).digest('hex');
  if (
    parsed.status !== opts.expectedStatus ||
    parsed.paidBillingEnabled !== false ||
    (opts.requireOverageFalse && parsed.overageEnabled !== false) ||
    parsed.source !== 'USER_CONFIRMED' ||
    parsed.credentialFingerprint !== fingerprint ||
    !Number.isFinite(age) ||
    age < 0 ||
    age > 86_400_000
  ) {
    throw new UsageBlockedError('BLOCKED_BILLING', opts.service);
  }
}

/**
 * Single proactive rate wait (never a retry/backoff loop). Enforces
 * reservation bounds, quota block, active concurrency lock, budgets,
 * rolling minute-window token delay, and minimum request interval.
 */
export async function paceProvider(service: 'groq' | 'nvidia', reservation: number, minuteUnits = 8000): Promise<void> {
  if (!Number.isFinite(reservation) || reservation <= 0 || reservation > minuteUnits) {
    throw new UsageBlockedError('BLOCKED_CONTEXT_CAP', service);
  }
  const ledger = new UsageLedger();
  let delay = 0;
  try {
    const state = ledger.summary().find((row) => row.service === service);
    const limits = serviceLimits(service);
    if (state?.blocked) throw new UsageBlockedError('BLOCKED_QUOTA', service);
    if (state?.active) throw new UsageBlockedError('BLOCKED_CONCURRENCY', service);
    if (Number(state?.calls ?? 0) >= limits.calls || Number(state?.units ?? 0) + reservation > limits.cap) {
      throw new UsageBlockedError('BLOCKED_CAP', service);
    }
    delay = Math.max(
      ledger.tokenDelayMs(service, reservation, minuteUnits),
      ledger.intervalDelayMs(service, limits.interval),
    );
  } finally {
    ledger.close();
  }
  if (delay > 60_000) throw new UsageBlockedError('BLOCKED_RATE', service);
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
}
