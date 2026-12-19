import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SarvamSttProvider } from '@aureka/voice';

/**
 * Measures Sarvam STT latency on the organizer sample recordings (Rec1-3).
 * Converts each .m4a to 16 kHz WAV locally (ffmpeg), then transcribes via
 * SarvamSttProvider (saaras:v4 codemix). Reports per-file latency + transcript
 * excerpt + detected language. This is ASR timing evidence only: there are
 * no human-checked gold transcripts, so NO WER/accuracy claim is made.
 * Guard: requires --confirm-live (spends 3 Sarvam calls) and a present key.
 */
const dir = path.resolve('docs/research/packs/uc3-bharat-voice/recordings');
const files = ['Rec1.m4a', 'Rec2_Eng.m4a', 'Rec3_Eng_Hin.m4a'];

if (!process.argv.includes('--confirm-live')) {
  console.log(JSON.stringify({ status: 'REFUSED', reason: 'pass --confirm-live to spend Sarvam budget' }));
  process.exit(0);
}
if (!process.env.SARVAM_API_KEY) {
  console.log(JSON.stringify({ status: 'BLOCKED', reason: 'SARVAM_API_KEY missing (presence checked only)' }));
  process.exit(3);
}

const stt = new SarvamSttProvider();
const results = [];
for (const name of files) {
  const src = path.join(dir, name);
  const wavPath = path.join(os.tmpdir(), `aureka-rec-${name.replace('.m4a', '.wav')}`);
  // Sarvam synchronous STT caps requests at 30s; measure the first 25s segment.
  const conv = spawnSync('ffmpeg', ['-y', '-i', src, '-t', '25', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavPath], { encoding: 'utf8' });
  if (conv.status !== 0) {
    results.push({ file: name, status: 'CONVERT_FAILED' });
    continue;
  }
  const wav = fs.readFileSync(wavPath);
  try {
    const r = await stt.transcribe(wav, { lang: 'hi-IN', mode: 'codemix' });
    results.push({
      file: name,
      status: 'OK',
      modeLabel: r.modeLabel,
      langDetected: r.langDetected ?? null,
      langConfidence: r.langConfidence ?? null,
      latencyMs: Math.round(r.latencyMs),
      audioBytes: wav.length,
      segmentSeconds: 25,
      transcriptExcerpt: String(r.transcript ?? '').replace(/\s+/g, ' ').slice(0, 220),
    });
  } catch (err) {
    results.push({ file: name, status: 'ERROR', error: String(err?.message ?? err).slice(0, 200) });
  } finally {
    fs.rmSync(wavPath, { force: true });
  }
}
console.log(JSON.stringify({ model: 'saaras:v4/codemix', results }, null, 2));
