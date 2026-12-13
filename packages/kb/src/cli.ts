import path from 'node:path';
import { loadKbFromPath } from './loader.ts';
import { SqliteKbStore } from './store.ts';
import { SYNTHETIC_KB_CHUNKS, SYNTHETIC_KB_PROVENANCE } from './syntheticSeed.ts';

async function main() {
  const args = process.argv.slice(2);
  const dbPath = process.env.AUREKA_DB_PATH || path.resolve('data/aureka.db');
  const selected = args.find((a) => !a.startsWith('-'));
  const synthetic = args.includes('--synthetic') || args.length === 0;
  if (!synthetic && !selected) throw new Error('Provide a knowledge-base file or folder');
  const loaded = !synthetic && selected
    ? await loadKbFromPath(selected, { isOfficial: !args.includes('--unofficial') })
    : { chunks: SYNTHETIC_KB_CHUNKS, provenance: SYNTHETIC_KB_PROVENANCE };
  const store = new SqliteKbStore(dbPath);
  try {
    store.loadChunks(loaded.chunks, loaded.provenance);
    console.log(`Loaded ${loaded.provenance.sourceKind} into ${dbPath}`);
    console.log(JSON.stringify(store.getProvenance(), null, 2));
  } finally {
    store.db.close();
  }
}

main().catch((err) => {
  console.error('kb:load failed:', err);
  process.exit(1);
});
