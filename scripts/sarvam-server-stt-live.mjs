import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../apps/server/src/app.ts';
import WebSocket from 'ws';

/**
 * Live proof (guarded, --confirm-live): boots the real server app with
 * Sarvam speech, connects the call WebSocket, streams the first 8s of
 * organizer recording Rec1 as PCM16 chunks, and verifies asr_partial
 * frames arrive followed by a turn_result.
 * Run with: node --no-experimental-websocket scripts/sarvam-server-stt-live.mjs --confirm-live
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
const rawDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-srvstt-'));
const raw = path.join(rawDir, 'rec1-first8.raw');
execFileSync('ffmpeg', ['-y', '-i', src, '-t', '8', '-ac', '1', '-ar', '16000', '-f', 's16le', raw], { stdio: 'ignore' });
const pcm = fs.readFileSync(raw);

const ctx = await buildApp({
  dbPath: path.join(rawDir, 'aureka.db'),
  anchorPath: path.join(rawDir, 'anchor.ndjson'),
  devMode: true,
  speechProviderId: 'sarvam',
  llmProviderId: 'offline_deterministic',
  staticDir: null,
  logger: false,
});
try {
  const address = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
  const started = await ctx.orch.startCall({ callerLine: '+919000000001', lang: 'hi', synthesizeGreeting: false });
  const sid = started.snapshot.sessionId;
  const result = await new Promise((resolve, reject) => {
    const ws = new WebSocket(address.replace(/^http/, 'ws') + `/ws/call/${sid}?callToken=${encodeURIComponent(started.snapshot.callToken ?? '')}`);
    const partials = [];
    let turnResult = null;
    let firstError = null;
    const deadline = setTimeout(() => { ws.close(); reject(new Error(`timeout; partials=${partials.length} turnResult=${Boolean(turnResult)}`)); }, 60000);
    ws.addEventListener('open', async () => {
      ws.send(JSON.stringify({ type: 'audio_stream_start', synthesizeTts: false, expectedDurationSec: 8 }));
      const frame = 3200;
      for (let i = 0; i < pcm.length; i += frame) {
        ws.send(JSON.stringify({ type: 'audio_chunk', audioBase64: pcm.subarray(i, i + frame).toString('base64') }));
        await new Promise((r) => setTimeout(r, 40));
      }
      ws.send(JSON.stringify({ type: 'audio_stream_end' }));
    });
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.type === 'asr_partial') partials.push(msg.text);
      else if (msg.type === 'turn_result') {
        turnResult = msg.payload;
        clearTimeout(deadline);
        ws.close();
        resolve({ partials, turnResult });
      } else if (msg.type === 'error' && !firstError) {
        firstError = msg;
      }
    });
    ws.addEventListener('error', () => { clearTimeout(deadline); reject(new Error(`ws error; firstError=${JSON.stringify(firstError)}`)); });
  });
  console.log(JSON.stringify({
    status: result.turnResult ? 'OK' : 'ERROR',
    partialCount: result.partials.length,
    partialsSample: result.partials.slice(0, 3),
    finalAsrExcerpt: String(result.turnResult?.asr?.transcript ?? '').replace(/\s+/g, ' ').slice(0, 200),
    pendingStage: result.turnResult?.pendingStage ?? null,
  }, null, 2));
} finally {
  await ctx.close();
  fs.rmSync(rawDir, { recursive: true, force: true });
}
