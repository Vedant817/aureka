import fs from 'node:fs';
import { UsageLedger } from '../packages/voice/src/quotaClient.ts';
const ledger = new UsageLedger();
try {
  const result = { recordedAt: new Date().toISOString(), classification: 'LOCAL_RESERVATIONS_NOT_PROVIDER_BILLING', services: ledger.summary(), actualCredits: null, actualCloudMinutes: null, note: 'No customer text, audio, keys or service session identifiers are included. An absent service row means zero requests through this project guard; external account usage is unknown.' };
  fs.mkdirSync('docs/evidence', { recursive: true });
  fs.writeFileSync('docs/evidence/usage-summary.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally { ledger.close(); }
