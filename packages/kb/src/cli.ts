import path from 'node:path';
import { loadKbFromPath } from './loader.ts';
import { SqliteKbStore } from './store.ts';
import { SYNTHETIC_KB_CHUNKS, SYNTHETIC_KB_PROVENANCE } from './syntheticSeed.ts';

function readFlagValue(args: string[], flag: string): string | undefined {
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  if (eq) return eq.slice(flag.length + 1);
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

function firstPositionalArg(args: string[], valueFlags: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (valueFlags.includes(a)) {
      i++;
      continue;
    }
    if (!a.startsWith('-')) return a;
  }
  return undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const dbPath =
    readFlagValue(args, '--db') || process.env.AUREKA_DB_PATH || path.resolve('data/aureka.db');
  const selected = readFlagValue(args, '--path') ?? firstPositionalArg(args, ['--db', '--path']);
  const synthetic = args.includes('--synthetic') || args.length === 0;
  if (!synthetic && !selected) throw new Error('Provide a knowledge-base file/folder or pass --synthetic');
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
