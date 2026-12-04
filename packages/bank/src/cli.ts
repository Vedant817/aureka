import path from 'node:path';
import { loadExcelWorkbook, loadJsonDataset } from './loader.ts';
import { SqliteMockBank } from './mockBank.ts';
import { SYNTHETIC_CUSTOMERS, SYNTHETIC_PROVENANCE } from './syntheticSeed.ts';

async function main() {
  const args = process.argv.slice(2);
  const dbPath = process.env.AUREKA_DB_PATH || path.resolve('data/aureka.db');
  const bank = new SqliteMockBank(dbPath);

  if (args.includes('--synthetic') || args.length === 0) {
    bank.loadDataset(SYNTHETIC_CUSTOMERS, SYNTHETIC_PROVENANCE);
    console.log('Loaded SYNTHETIC mock bank seed into', dbPath);
    console.log(JSON.stringify(bank.getProvenance(), null, 2));
    return;
  }

  const inputPath = args.find((a) => !a.startsWith('-'))!;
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
