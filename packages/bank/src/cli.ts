import path from 'node:path';
import { loadExcelWorkbook, loadJsonDataset } from './loader.ts';
import { SqliteMockBank } from './mockBank.ts';
import { SYNTHETIC_CUSTOMERS, SYNTHETIC_PROVENANCE } from './syntheticSeed.ts';
import { generateSyntheticDataset } from './generator.ts';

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
  const bank = new SqliteMockBank(dbPath);

  if (args.includes('--generate')) {
    const seedArg = readFlagValue(args, '--seed');
    const seedVal = seedArg === undefined ? undefined : Number(seedArg);
    if (seedVal !== undefined && (!Number.isInteger(seedVal) || seedVal < 0)) {
      throw new Error(`Invalid --seed value: ${seedArg}`);
    }
    const generated = generateSyntheticDataset(seedVal);
    bank.loadDataset(generated.customers, generated.provenance);
    console.log('Loaded GENERATED synthetic dataset into', dbPath);
    console.log(JSON.stringify({ ...generated.provenance, edgeCases: generated.edgeCases }, null, 2));
    return;
  }

  if (args.includes('--synthetic') || args.length === 0) {
    bank.loadDataset(SYNTHETIC_CUSTOMERS, SYNTHETIC_PROVENANCE);
    console.log('Loaded SYNTHETIC mock bank seed into', dbPath);
    console.log(JSON.stringify(bank.getProvenance(), null, 2));
    return;
  }

  const inputPath = readFlagValue(args, '--excel') ?? firstPositionalArg(args, ['--db', '--excel', '--seed']);
  if (!inputPath) throw new Error('Provide an Excel or JSON dataset path');
  const ext = path.extname(inputPath).toLowerCase();
  const loaded = ext === '.json' ? loadJsonDataset(inputPath) : await loadExcelWorkbook(inputPath);
  bank.loadDataset(loaded.customers, loaded.provenance);
  console.log(`Loaded ${loaded.provenance.sourceKind} (${loaded.provenance.label}) into ${dbPath}`);
  console.log(JSON.stringify(loaded.provenance, null, 2));
}

main().catch((err) => {
  console.error('bank:load failed:', err);
  process.exit(1);
});
