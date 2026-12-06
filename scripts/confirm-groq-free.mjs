import 'dotenv/config';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// An explicit owner attestation, not a billing API verification or permission to enable billing.
if (!process.argv.includes('--free-no-paid-billing')) {
  console.error('BLOCKED_BILLING: confirm your Groq organisation is Free with no paid billing, then pass --free-no-paid-billing. No account settings are changed.');
  process.exit(2);
}
const key = process.env.GROQ_API_KEY?.trim();
if (!key) { console.error('BLOCKED_AUTH: set GROQ_API_KEY locally; never send it in chat.'); process.exit(2); }
const dir = fileURLToPath(new URL('../data/', import.meta.url));
fs.mkdirSync(dir, { recursive: true });
const target = fileURLToPath(new URL('../data/groq-free-account.json', import.meta.url));
const pending = `${target}.${process.pid}.tmp`;
fs.writeFileSync(pending, JSON.stringify({ status: 'VERIFIED_FREE', paidBillingEnabled: false, source: 'USER_CONFIRMED',
  credentialFingerprint: createHash('sha256').update(key).digest('hex'), recordedAt: new Date().toISOString() }), { mode: 0o600, flag: 'wx' });
fs.renameSync(pending, target);
console.log('Recorded local key-bound Free/no-paid-billing owner attestation for 24 hours. No key printed; no HTTP request or billing change.');
