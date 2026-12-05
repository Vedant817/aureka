import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ElevenLabsTtsProvider } from '../packages/voice/src/elevenLabs.ts';
const samples = [
  { id: 'en', lang: 'en-IN', text: 'Welcome. Use the secure keypad.' },
  { id: 'hi', lang: 'hi-IN', text: 'नमस्ते। सुरक्षित कीपैड का उपयोग करें।' },
  { id: 'hinglish', lang: 'hi-IN', text: 'Namaste. Code sirf keypad par daalein.' },
];
const outputFile = 'docs/evidence/elevenlabs-smoke.json';
if (fs.existsSync(outputFile)) throw new Error('First live smoke is already recorded; do not overwrite or spend again.');
const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-live-smoke-'));
const result = { recordedAt: new Date().toISOString(), classification: 'LIVE_ATTEMPT', results: [] };
try {
// The account checker must have produced a key-bound, no-overage Free proof within one minute.
const proof = fs.existsSync('data/elevenlabs-account.json') ? JSON.parse(fs.readFileSync('data/elevenlabs-account.json')) : null;
if (proof?.status !== 'VERIFIED_FREE') result.status = 'BLOCKED_BILLING';
else {
  process.env.AUREKA_VERIFIED_FREE_SERVICES = 'elevenlabs';
  const adapter = new ElevenLabsTtsProvider({ cacheDir });
  for (const sample of samples) {
    try {
      const audio = await adapter.synthesize(sample.text, { lang: sample.lang });
      const bytes = Buffer.from(audio.audioBase64, 'base64');
      fs.mkdirSync('docs/evidence/elevenlabs', { recursive: true });
      if (bytes.length <= 200000) fs.writeFileSync(`docs/evidence/elevenlabs/${sample.id}.mp3`, bytes);
      result.results.push({ language: sample.id, status: 'LIVE', characters: sample.text.length, reservedCredits: sample.text.length, bytes: bytes.length, latencyMs: audio.latencyMs });
    } catch (error) { result.results.push({ language: sample.id, status: error.code ?? 'FAILED', errorClass: error.name }); break; }
    // One second spacing is required by the local guard, not a retry after any failure.
    await new Promise((resolve) => setTimeout(resolve, 1100));
  }
  result.status = result.results.length === 3 && result.results.every((r) => r.status === 'LIVE') ? 'COMPLETED' : 'INCOMPLETE';
}
fs.mkdirSync('docs/evidence', { recursive: true }); fs.writeFileSync(outputFile, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' }); console.log(JSON.stringify(result));
} finally { fs.rmSync(cacheDir, { recursive: true, force: true }); }
