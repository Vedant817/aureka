/**
 * Latency comparison: FineractBankAdapter (live local Fineract REST) vs the
 * in-process SqliteMockBank overlay, same read shapes. As-run local numbers
 * only (this machine, Docker Desktop on Windows) — not a capacity claim.
 *
 *   FINERACT_USERNAME=mifos FINERACT_PASSWORD=<local> FINERACT_INSECURE_TLS=1 \
 *     node --no-warnings scripts/bench-fineract.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FineractBankAdapter, SqliteMockBank } from '../packages/bank/src/index.ts';

if (process.env.FINERACT_INSECURE_TLS === '1') process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
if (!process.env.FINERACT_USERNAME || !process.env.FINERACT_PASSWORD) {
  throw new Error('FINERACT_USERNAME and FINERACT_PASSWORD are required (presence only; values never printed).');
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-bench-'));
const overlay = new SqliteMockBank(path.join(tmpDir, 'overlay.db'));
const adapter = new FineractBankAdapter({
  overlay,
  baseUrl: (process.env.FINERACT_BASE_URL ?? 'https://localhost:8443/fineract-provider/api/v1').replace(/\/+$/, ''),
  tenantId: process.env.FINERACT_TENANT_ID ?? 'default',
  username: process.env.FINERACT_USERNAME,
  password: process.env.FINERACT_PASSWORD,
});
// Cold path: every read goes to REST (no client/accounts/detail caching).
const adapterCold = new FineractBankAdapter({
  overlay,
  baseUrl: (process.env.FINERACT_BASE_URL ?? 'https://localhost:8443/fineract-provider/api/v1').replace(/\/+$/, ''),
  tenantId: process.env.FINERACT_TENANT_ID ?? 'default',
  username: process.env.FINERACT_USERNAME,
  password: process.env.FINERACT_PASSWORD,
  cacheTtlMs: 0,
  clientCacheTtlMs: 0,
});

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return { n: sorted.length, p50ms: Number(at(0.5).toFixed(1)), p95ms: Number(at(0.95).toFixed(1)), maxMs: Number(sorted[sorted.length - 1].toFixed(1)) };
}

async function bench(label, fn, rounds = 30) {
  // warmup
  await fn();
  const samples = [];
  for (let i = 0; i < rounds; i += 1) {
    const t0 = performance.now();
    await fn();
    samples.push(performance.now() - t0);
  }
  console.log(label, JSON.stringify(stats(samples)));
}

const reads = [
  ['savings balance', { op: 'read_balance', account: 'savings' }],
  ['fd read', { op: 'read_fd', account: 'fd' }],
  ['loan read', { op: 'read_loan', account: 'loan' }],
  ['transactions', { op: 'read_txns', account: 'savings', count: 5 }],
  ['relationship', { op: 'read_relationship_summary', account: 'relationship' }],
];

try {
  for (const [label, partial] of reads) {
    const req = () => ({ idemKey: `bench-${label}`, customerId: 'C001', ...partial });
    await bench(`mock     ${label}`, () => overlay.read(req()));
    await bench(`fineract ${label}`, () => adapter.read(req()));
    await bench(`cold     ${label}`, () => adapterCold.read(req()));
  }

  // Raw Fineract REST: what does one savings-detail GET cost under concurrency?
  const baseUrl = (process.env.FINERACT_BASE_URL ?? 'https://localhost:8443/fineract-provider/api/v1').replace(/\/+$/, '');
  const headers = {
    Authorization: `Basic ${Buffer.from(`${process.env.FINERACT_USERNAME}:${process.env.FINERACT_PASSWORD}`).toString('base64')}`,
    'Fineract-Platform-TenantId': process.env.FINERACT_TENANT_ID ?? 'default',
  };
  // Resolve C001 savings account id once via REST.
  const accountsBody = await (await fetch(`${baseUrl}/clients?externalId=C001&limit=2`, { headers })).json();
  const finaClientId = accountsBody.pageItems?.[0]?.id;
  const accounts = await (await fetch(`${baseUrl}/clients/${finaClientId}/accounts`, { headers })).json();
  const savingsId = accounts.savingsAccounts.find((a) => a.depositType?.id === 100)?.id;
  for (const conc of [1, 10, 30]) {
    const times = [];
    let next = 0;
    await Promise.all(Array.from({ length: conc }, async () => {
      while (next < 90) {
        next += 1;
        const t0 = performance.now();
        const r = await fetch(`${baseUrl}/savingsaccounts/${savingsId}`, { headers });
        await r.text();
        times.push(performance.now() - t0);
      }
    }));
    console.log(`raw      GET /savingsaccounts/{id} c=${conc}`, JSON.stringify(stats(times)));
  }
} finally {
  overlay.close();
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
