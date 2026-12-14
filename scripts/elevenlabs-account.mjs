import 'dotenv/config';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { UsageLedger } from '../packages/voice/src/quotaClient.ts';

// Documented read-only subscription endpoint: no generation, paid action or retry.
const key = process.env.ELEVENLABS_API_KEY?.trim();
const out = { recordedAt: new Date().toISOString(), status: 'BLOCKED_AUTH' };
if (key) {
  const ledger = new UsageLedger();
  try {
    const max = Number(process.env.ELEVENLABS_METADATA_CALL_BUDGET ?? 4);
    if (!Number.isInteger(max) || max < 0 || max > 150) throw Object.assign(new Error('invalid ELEVENLABS_METADATA_CALL_BUDGET'), { code: 'BLOCKED_CONFIG' });
    ledger.reserve('elevenlabs_metadata', 0, 0, max);
    let response;
    try { response = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': key }, redirect: 'error', signal: AbortSignal.timeout(15000) }); }
    finally { ledger.finish('elevenlabs_metadata'); }
    if (!response.ok) { out.status = 'BLOCKED_AUTH'; out.httpStatus = response.status; }
    else {
      const account = await response.json();
      const noOverage = account.max_credit_limit_extension === 0 || account.can_extend_character_limit === false;
      const used = account.credit_count ?? account.character_count;
      const limit = account.credit_limit ?? account.character_limit;
      const enough = Number.isFinite(limit) && Number.isFinite(used);
      Object.assign(out, { tier: account.tier, characterCount: account.character_count, characterLimit: account.character_limit, creditCount: account.credit_count ?? null, creditLimit: account.credit_limit ?? null, remaining: limit - used, noOverage, status: account.tier === 'free' && noOverage && enough ? 'VERIFIED_FREE' : 'BLOCKED_BILLING' });
      fs.mkdirSync('data', { recursive: true });
      fs.writeFileSync('data/elevenlabs-account.json', JSON.stringify({ ...out, credentialFingerprint: createHash('sha256').update(key).digest('hex') }), { mode: 0o600 });
    }
  } catch (err) { out.status = err.code ?? 'BLOCKED_NETWORK'; }
  finally { ledger.close(); }
}
fs.mkdirSync('docs/evidence', { recursive: true });
const target = process.argv.includes('--after') ? 'docs/evidence/elevenlabs-account-after.json' : 'docs/evidence/elevenlabs-account-before.json';
fs.writeFileSync(target, JSON.stringify(out, null, 2) + '\n'); console.log(JSON.stringify(out));
