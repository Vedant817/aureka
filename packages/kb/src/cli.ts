import path from 'node:path';
import { loadKbFromPath } from './loader.ts';
import { SqliteKbStore } from './store.ts';
import { SYNTHETIC_KB_CHUNKS, SYNTHETIC_KB_PROVENANCE } from './syntheticSeed.ts';

async function main() {
  const args = process.argv.slice(2);
  const dbPath = process.env.AUREKA_DB_PATH || path.resolve('data/aureka.db');
  const store = new SqliteKbStore(dbPath);

  if (args.includes('--synthetic') || args.length === 0) {
    store.loadChunks(SYNTHETIC_KB_CHUNKS, SYNTHETIC_KB_PROVENANCE);
    console.log('Loaded SYNTHETIC_KB_SEED into', dbPath);
    console.log(JSON.stringify(store.getProvenance(), null, 2));
    return;
  }

  const target = args.find((a) => !a.startsWith('-'))!;
  const loaded = await loadKbFromPath(target, { isOfficial: !args.includes('--unofficial') });
  store.loadChunks(loaded.chunks, loaded.provenance);
  console.log(`Loaded ${loaded.provenance.sourceKind} into ${dbPath}`);
  console.log(JSON.stringify(loaded.provenance, null, 2));
}

main().catch((err) => {
  console.error('kb:load failed:', err);
  process.exit(1);
});
