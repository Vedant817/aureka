import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { budgetEnforcementDisabled, PROJECT_ROOT, UsageBlockedError, UsageLedger, writableDbPath } from './quotaClient.ts';

/** Writable path for the credential-bound ElevenLabs subscription proof
 * (falls back to os.tmpdir()/aureka on read-only serverless filesystems). */
export function elevenProofPath(): string {
  return writableDbPath(path.resolve(PROJECT_ROOT, 'data/elevenlabs-account.json'));
}

/** Read-only account checks share a persistent cap; never enable overages or retry. */
export async function requireElevenFreeAccount(key: string, reservation: number) {
  const file = elevenProofPath();
  const fingerprint = createHash('sha256').update(key).digest('hex');
  let proof = null;
  try { proof = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* Missing/incomplete cached proof requires fresh verification. */ }
  const age = Date.now() - Date.parse(proof?.recordedAt);
  if (proof?.credentialFingerprint !== fingerprint || !Number.isFinite(age) || age < 0 || age > 60000) {
    const noBudget = budgetEnforcementDisabled();
    const max = noBudget ? Number.MAX_SAFE_INTEGER : Number(process.env.ELEVENLABS_METADATA_CALL_BUDGET ?? 12);
    // Ceiling raised 20->150 (14 Dec): long live-voice runs refresh the 60s proof
    // many times. Default stays 12 unless explicitly raised; metadata reads are
    // credit-free subscription GETs, still ledger-capped and sequential.
    if (!noBudget && (!Number.isInteger(max) || max < 0 || max > 150)) throw new UsageBlockedError('BLOCKED_CONFIG', 'elevenlabs_metadata');
    const ledger = new UsageLedger();
    let reserved = false;
    try {
      ledger.reserve('elevenlabs_metadata', 0, 0, max); reserved = true;
      const response = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
        headers: { 'xi-api-key': key }, redirect: 'error', signal: AbortSignal.timeout(15000),
      });
      if (response.status === 429 || response.status === 402) {
        ledger.finish('elevenlabs_metadata', true); reserved = false;
        await response.body?.cancel(); throw new UsageBlockedError('BLOCKED_QUOTA', 'elevenlabs_metadata');
      }
      if (!response.ok) { await response.body?.cancel(); throw new UsageBlockedError('BLOCKED_AUTH', 'elevenlabs'); }
      const account = await response.json();
      const used = account.credit_count ?? account.character_count;
      const limit = account.credit_limit ?? account.character_limit;
      const noOverage = account.max_credit_limit_extension === 0 || account.can_extend_character_limit === false;
      proof = { recordedAt: new Date().toISOString(), credentialFingerprint: fingerprint, tier: account.tier,
        noOverage, used, limit, remaining: limit - used,
        status: account.tier === 'free' && noOverage && Number.isFinite(limit) && Number.isFinite(used) ? 'VERIFIED_FREE' : 'BLOCKED_BILLING' };
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temporary = file + '.' + randomUUID() + '.tmp';
      try {
        fs.writeFileSync(temporary, JSON.stringify(proof), { mode: 0o600, flag: 'wx' });
        fs.renameSync(temporary, file);
      } finally { fs.rmSync(temporary, { force: true }); }
    } catch (error) {
      if (error instanceof UsageBlockedError) throw error;
      throw new UsageBlockedError('BLOCKED_ACCOUNT_PROOF', 'elevenlabs');
    } finally { if (reserved) ledger.finish('elevenlabs_metadata'); ledger.close(); }
  }
  if (proof.status !== 'VERIFIED_FREE' || proof.tier !== 'free' || proof.noOverage !== true ||
      !Number.isFinite(proof.remaining) || proof.remaining < reservation) throw new UsageBlockedError('BLOCKED_BILLING', 'elevenlabs');
  return proof;
}
