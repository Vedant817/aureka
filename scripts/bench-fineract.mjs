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
  }
} finally {
  overlay.close();
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
