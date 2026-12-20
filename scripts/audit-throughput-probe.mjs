import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';

/**
 * Audit append throughput probe (offline, temp DB): measures synced
 * appends/sec at the production anchor cadence (every 10) vs no-anchor,
 * to find the durability ceiling before load-testing HTTP on top.
 */
const N = 20000;
function bench(label, anchorEvery) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-auditprobe-'));
  const store = new SqliteAuditAndFrictionStore(path.join(dir, 'audit.db'), path.join(dir, 'anchor.ndjson'), 'probe-anchor-0123456789abcdef');
  try {
    const log = store.createSyncedAuditLog(() => Date.now(), anchorEvery);
    const t0 = performance.now();
    for (let i = 0; i < N; i++) log.append('S-PROBE', 'caller_turn', { text: 'balance enquiry', i });
    const ms = performance.now() - t0;
    return { label, anchorEvery, entries: N, ms: Math.round(ms), perSec: Math.round((N / ms) * 1000) };
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
console.log(JSON.stringify([bench('production cadence (anchorEvery=10)', 10), bench('no anchor writes', 0)], null, 2));
