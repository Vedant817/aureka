import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../apps/server/src/app.ts';

/**
 * Live proof (guarded, --confirm-live): boots the real server app with
 * Sarvam speech, starts a call, takes a text turn, then replays the
 * approved bot line through POST /api/call/:id/tts-stream and verifies
 * NDJSON chunk lines + terminal done line with first-byte timing.
 */
if (!process.argv.includes('--confirm-live')) {
  console.log(JSON.stringify({ status: 'REFUSED', reason: 'pass --confirm-live to spend Sarvam budget' }));
  process.exit(0);
}
if (!process.env.SARVAM_API_KEY) {
  console.log(JSON.stringify({ status: 'BLOCKED', reason: 'SARVAM_API_KEY missing (presence checked only)' }));
  process.exit(3);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-srvstream-'));
const ctx = await buildApp({
  dbPath: path.join(dir, 'aureka.db'),
  anchorPath: path.join(dir, 'anchor.ndjson'),
  devMode: true,
  speechProviderId: 'sarvam',
  llmProviderId: 'offline_deterministic',
  staticDir: null,
  logger: false,
});
try {
  const { app } = ctx;
  const started = await app.inject({ method: 'POST', url: '/api/call/start', payload: { callerLine: '+919000000001', lang: 'hi' } });
  const startedJson = JSON.parse(started.body);
  const sid = startedJson.snapshot.sessionId;
  const tok = startedJson.snapshot.callToken;
  const turn = await app.inject({
    method: 'POST',
    url: `/api/call/${sid}/utterance`,
    headers: { 'content-type': 'application/json', 'x-call-token': tok },
    payload: { text: 'Mera balance bata dijiye', synthesizeTts: false },
  });
  const turnJson = JSON.parse(turn.body);
  const botSpeak = turnJson.botSpeak;
  const streamed = await app.inject({
    method: 'POST',
    url: `/api/call/${sid}/tts-stream`,
    headers: { 'content-type': 'application/json', 'x-call-token': tok },
    payload: { text: botSpeak },
  });
  const lines = streamed.body.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const chunkLines = lines.filter((l) => typeof l.chunk === 'string');
  const doneLine = lines[lines.length - 1];
  console.log(JSON.stringify({
    status: streamed.statusCode === 200 && chunkLines.length > 0 && doneLine?.done === true ? 'OK' : 'ERROR',
    httpStatus: streamed.statusCode,
    botSpeakPrefix: String(botSpeak).replace(/\s+/g, ' ').slice(0, 80),
    chunks: chunkLines.length,
    rawBodyPrefix: streamed.statusCode === 200 ? undefined : streamed.body.slice(0, 300),
    audioBytes: chunkLines.reduce((n, l) => n + Buffer.from(l.chunk, 'base64').length, 0),
    mimeType: doneLine?.mimeType ?? null,
    firstByteMs: doneLine?.firstByteMs ?? null,
    latencyMs: doneLine?.latencyMs ?? null,
  }, null, 2));
} finally {
  await ctx.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
