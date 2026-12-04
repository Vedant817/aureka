import fs from 'node:fs';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from './sqliteStore.ts';

function main() {
  const dbPath = process.env.AUREKA_DB_PATH || path.resolve('data/aureka.db');
  const anchorPath = process.env.AUREKA_ANCHOR_PATH || path.resolve('data/audit-anchor.ndjson');

  if (!fs.existsSync(dbPath)) {
    console.error(JSON.stringify({ ok: false, error: `Audit database file not found: ${dbPath}` }, null, 2));
    process.exit(2);
  }

  const store = new SqliteAuditAndFrictionStore(dbPath, anchorPath);
  try {
    const res = store.verifyChain();
    console.log(JSON.stringify({ dbPath, anchorPath, ...res }, null, 2));
    if (!res.ok) {
      process.exit(1);
    }
  } finally {
    store.close();
  }
}

main();
