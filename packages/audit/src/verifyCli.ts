import fs from 'node:fs';
import path from 'node:path';
import {
  readSignedCheckpointExport,
  verifySignedCheckpointExport,
  writeSignedCheckpointExport,
} from './checkpointExport.ts';
import { resolveAnchorSecret } from './externalAnchor.ts';
import { SqliteAuditAndFrictionStore } from './sqliteStore.ts';

/**
 * Default: verify the live DB chain against the local HMAC anchor (unchanged).
 * --export <path>        write a signed checkpoint export (S03) from the live store.
 * --verify-export <path> verify a signed checkpoint export file offline
 *                        (secret resolved from env / dev-secret beside the anchor path).
 * Exit codes: 0 ok, 1 verification failed, 2 usage/missing input.
 */
function argValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return undefined;
  const next = process.argv[idx + 1];
  if (!next || next.startsWith('--')) return '';
  return next;
}

function main() {
  const dbPath = process.env.AUREKA_DB_PATH || path.resolve('data/aureka.db');
  const anchorPath = process.env.AUREKA_ANCHOR_PATH || path.resolve('data/audit-anchor.ndjson');
  const exportOut = argValue('--export');
  const verifyExportPath = argValue('--verify-export');

  if ((exportOut !== undefined && !exportOut) || (verifyExportPath !== undefined && !verifyExportPath)) {
    console.error(JSON.stringify({ ok: false, error: '--export and --verify-export each require a file path.' }, null, 2));
    process.exit(2);
  }

  if (verifyExportPath !== undefined) {
    if (!fs.existsSync(verifyExportPath)) {
      console.error(JSON.stringify({ ok: false, error: `Signed checkpoint export not found: ${verifyExportPath}` }, null, 2));
      process.exit(2);
    }
    let secret: string;
    try {
      // Standalone verification: no DB needed. resolveAnchorSecret mirrors
      // store construction (env first, then the dev secret beside the anchor).
      secret = resolveAnchorSecret(undefined, anchorPath).secret;
    } catch (err) {
      console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }, null, 2));
      process.exit(2);
    }
    let exp: ReturnType<typeof readSignedCheckpointExport>;
    try {
      exp = readSignedCheckpointExport(verifyExportPath);
    } catch (err) {
      console.error(JSON.stringify({ ok: false, error: `Cannot parse export: ${err instanceof Error ? err.message : String(err)}` }, null, 2));
      process.exit(2);
    }
    const res = verifySignedCheckpointExport(exp, secret);
    console.log(JSON.stringify({
      ok: res.ok,
      mode: 'verify-export',
      exportPath: verifyExportPath,
      entryCount: exp.entryCount,
      anchorCount: exp.anchorCount,
      headSeq: exp.headSeq,
      headHash: exp.headHash,
      exportHash: exp.exportHash,
      countersignature: exp.countersignature,
      errors: res.errors,
      note: 'Local HMAC verification only; no external WORM/RFC-3161 anchoring exists in this prototype.',
    }, null, 2));
    process.exit(res.ok ? 0 : 1);
  }

  if (!fs.existsSync(dbPath)) {
    console.error(JSON.stringify({ ok: false, error: `Audit database file not found: ${dbPath}` }, null, 2));
    process.exit(2);
  }

  const store = new SqliteAuditAndFrictionStore(dbPath, anchorPath);
  try {
    const res = store.verifyChain();
    const payload: Record<string, unknown> = { dbPath, anchorPath, ...res };
    if (exportOut !== undefined) {
      if (!res.ok && !process.argv.includes('--force')) {
        payload.exportSkipped = 'Verification failed; pass --force to export an unverified chain.';
      } else {
        const exp = store.exportSignedCheckpoint();
        writeSignedCheckpointExport(exportOut, exp);
        payload.exportPath = exportOut;
        payload.exportHash = exp.exportHash;
        payload.headSeq = exp.headSeq;
        payload.headHash = exp.headHash;
        payload.chainVerifiedBeforeExport = res.ok;
      }
    }
    console.log(JSON.stringify(payload, null, 2));
    if (!res.ok) {
      process.exit(1);
    }
  } finally {
    store.close();
  }
}

main();
