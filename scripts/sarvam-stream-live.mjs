import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SarvamRealtimeSttProvider } from '@aureka/voice';

/**
 * Live proof of Sarvam realtime streaming STT (saaras:v4): decodes the
 * first 12s of organizer recording Rec1 to PCM16/16kHz with ffmpeg,
 * streams 100ms chunks, collects partials, prints the final transcript.
 * Guard: requires --confirm-live. Ledger-reserved via the provider.
 * Run with: node --no-experimental-websocket scripts/sarvam-stream-live.mjs --confirm-live
 * No accuracy claim: no gold transcript exists for measurement.
 */
if (!process.argv.includes('--confirm-live')) {
  console.log(JSON.stringify({ status: 'REFUSED', reason: 'pass --confirm-live to spend Sarvam budget' }));
  process.exit(0);
}
if (!process.env.SARVAM_API_KEY) {
  console.log(JSON.stringify({ status: 'BLOCKED', reason: 'SARVAM_API_KEY missing (presence checked only)' }));
  process.exit(3);
}

const src = path.resolve('docs/research/packs/uc3-bharat-voice/recordings/Rec1.m4a');
const raw = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-stream-live-')), 'rec1-first12.raw');
execFileSync('ffmpeg', ['-y', '-i', src, '-t', '12', '-ac', '1', '-ar', '16000', '-f', 's16le', raw], { stdio: 'ignore' });
const pcm = fs.readFileSync(raw);
fs.rmSync(path.dirname(raw), { recursive: true, force: true });

async function* chunks() {
  const frame = 3200; // 100ms at 16kHz PCM16
  for (let i = 0; i < pcm.length; i += frame) {
    yield pcm.subarray(i, i + frame);
    await new Promise((r) => setTimeout(r, 40));
  }
}

const partials = [];
const provider = new SarvamRealtimeSttProvider();
try {
  const result = await provider.transcribeStream(chunks(), {
    lang: 'hi-IN',
    expectedDurationSec: 12,
    onPartial: (t) => partials.push(t),
  });
  console.log(JSON.stringify({
    status: 'OK',
    partialCount: result.partialCount,
    partialsSample: partials.slice(0, 5),
    finalExcerpt: result.transcript.replace(/\s+/g, ' ').slice(0, 300),
    langDetected: result.langDetected ?? null,
    latencyMs: Math.round(result.latencyMs),
  }, null, 2));
} catch (err) {
  console.log(JSON.stringify({ status: 'ERROR', error: String(err?.message ?? err).slice(0, 400) }, null, 2));
  process.exitCode = 1;
}
