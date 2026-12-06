import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PROJECT_ROOT, UsageBlockedError, UsageLedger, serviceLimits } from './quotaClient.ts';

export const GROQ_MODEL = 'openai/gpt-oss-120b';
/** User confirmed Free/no paid billing on 6 Dec. Proof is credential-bound and expires; it never enables billing. */
export function requireGroqFreeAccount(apiKey: string) {
  const file = path.resolve(PROJECT_ROOT, 'data/groq-free-account.json');
  let proof;
  try { proof = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new UsageBlockedError('BLOCKED_BILLING', 'groq'); }
  const age = Date.now() - Date.parse(proof.recordedAt);
  if (proof.status !== 'VERIFIED_FREE' || proof.paidBillingEnabled !== false || proof.source !== 'USER_CONFIRMED' ||
      proof.credentialFingerprint !== createHash('sha256').update(apiKey).digest('hex') ||
      !Number.isFinite(age) || age < 0 || age > 86400000) throw new UsageBlockedError('BLOCKED_BILLING', 'groq');
}

/** One proactive rate wait, never a retry/backoff loop. A concurrent reservation still fails closed. */
export async function paceGroq(reservation: number) {
  if (!Number.isFinite(reservation) || reservation <= 0 || reservation > 8000) throw new UsageBlockedError('BLOCKED_CONTEXT_CAP', 'groq');
  const ledger = new UsageLedger();
  let delay;
  try {
    const state = ledger.summary().find((row) => row.service === 'groq'), limits = serviceLimits('groq');
    if (state?.blocked) throw new UsageBlockedError('BLOCKED_QUOTA', 'groq');
    if (state?.active) throw new UsageBlockedError('BLOCKED_CONCURRENCY', 'groq');
    if (Number(state?.calls ?? 0) >= limits.calls || Number(state?.units ?? 0) + reservation > limits.cap) throw new UsageBlockedError('BLOCKED_CAP', 'groq');
    delay = Math.max(ledger.tokenDelayMs('groq', reservation, 8000), ledger.intervalDelayMs('groq', limits.interval));
  } finally { ledger.close(); }
  if (delay > 60000) throw new UsageBlockedError('BLOCKED_RATE', 'groq');
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
}
