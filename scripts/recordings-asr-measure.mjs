import 'dotenv/config';
import path from 'node:path';
import { SarvamBatchSttProvider } from '@aureka/voice';

/**
 * Transcribes the organizer sample recordings (Rec1 128s, Rec2_Eng 198s,
 * Rec3_Eng_Hin 191s) via the Sarvam Batch STT API (saaras:v4 codemix) —
 * the synchronous REST endpoint caps at 30s, batch handles up to 2h.
 * Reports per-file status, detected language, and a transcript excerpt.
 * No WER/accuracy claim: no human-checked gold transcripts exist.
 * Guard: requires --confirm-live (one batch job, ledger-reserved) and a
 * present SARVAM_API_KEY (presence checked only, never printed).
 */
const dir = path.resolve('docs/research/packs/uc3-bharat-voice/recordings');
const files = ['Rec1.m4a', 'Rec2_Eng.m4a', 'Rec3_Eng_Hin.m4a'].map((n) => path.join(dir, n));

if (!process.argv.includes('--confirm-live')) {
  console.log(JSON.stringify({ status: 'REFUSED', reason: 'pass --confirm-live to spend Sarvam budget' }));
  process.exit(0);
}
if (!process.env.SARVAM_API_KEY) {
  console.log(JSON.stringify({ status: 'BLOCKED', reason: 'SARVAM_API_KEY missing (presence checked only)' }));
  process.exit(3);
}

const provider = new SarvamBatchSttProvider();
try {
  const result = await provider.transcribeFiles(files, {
    lang: 'hi-IN',
    mode: 'codemix',
    durationSecTotal: 517,
    pollIntervalSec: 10,
    timeoutSec: 900,
  });
  console.log(JSON.stringify({
    status: 'OK',
    langDetected: result.langDetected ?? null,
    files: result.files.map((f) => ({
      fileName: f.fileName,
      status: f.status,
      excerpt: f.transcriptExcerpt,
    })),
  }, null, 2));
} catch (err) {
  console.log(JSON.stringify({ status: 'ERROR', error: String(err?.message ?? err).slice(0, 300) }, null, 2));
  process.exitCode = 1;
}
