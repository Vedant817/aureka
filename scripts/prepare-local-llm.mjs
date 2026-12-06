import 'dotenv/config';
import fs from 'node:fs';
import { prepareLocalModel } from '@aureka/voice';
const target = process.argv.find((a) => a.startsWith('--output='))?.slice(9) ?? 'docs/evidence/local-llm-first-preload.json';
const record = { startedAt: new Date().toISOString(), classification: 'LOCAL_MODEL_LOAD_NOT_EVALUATION', status: 'STARTED' };
fs.writeFileSync(target, JSON.stringify(record), { flag: 'wx' });
try { Object.assign(record, await prepareLocalModel()); }
catch (error) { Object.assign(record, { status: error.code ?? 'FAILED', errorClass: error.name }); process.exitCode = 1; }
finally { record.finishedAt = new Date().toISOString(); fs.writeFileSync(target, JSON.stringify(record, null, 2) + '\n'); console.log(JSON.stringify(record)); }
