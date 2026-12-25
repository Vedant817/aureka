/**
 * WebSocket through the sticky LB (25 Dec 2026): proves the always-on-host
 * path (local/Docker) end to end — session created via the LB, WS upgrade
 * routed by learned affinity, utterance + keypad turns over the socket.
 * Production on Vercel serverless cannot upgrade websockets (platform
 * returns 404); the HTTP turn flow is the production guarantee there.
 * This script is the evidence for the always-on topology.
 *
 *   node --no-warnings scripts/check-ws-through-lb.mjs
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../apps/server/src/app.ts';
import { startStickyLb } from './sticky-lb.mjs';

process.env.AUREKA_RATE_LIMIT_PER_MIN = '100000';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-ws-lb-'));
const ctx = await buildApp({
  dbPath: path.join(tmpDir, 'ws.db'),
  anchorPath: path.join(tmpDir, 'anchor.ndjson'),
  // Runtime-generated fixture credentials (never literals, never printed).
  anchorSecret: randomBytes(24).toString('hex'),
  operatorToken: randomBytes(16).toString('hex'),
  otpSeed: randomBytes(12).toString('hex'),
  speechProviderId: 'browser_local',
  llmProviderId: 'offline_deterministic',
  staticDir: null,
  logger: false,
});
const address = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
const lb = await startStickyLb([address]);

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${String(detail).slice(0, 180)}`); };

try {
  const started = await (await fetch(`${lb.url}/api/call/start`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false }),
  })).json();
  const sid = started.snapshot.sessionId;
  const token = started.snapshot.callToken;
  check('call started through LB', Boolean(sid && token), sid);

  const outcome = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${lb.url.replace(/^http/, 'ws')}/ws/call/${sid}?callToken=${encodeURIComponent(token)}`);
    const timer = setTimeout(() => { ws.close(); reject(new Error('timeout')); }, 15000);
    ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'utterance', text: 'Show savings account balance now' })));
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.type !== 'turn_result') return;
      const payload = msg.payload ?? {};
      if (payload.pendingStage === 'otp') {
        ws.send(JSON.stringify({ type: 'keypad', digits: ctx.orch.phone.latest('+919000000001') }));
      } else {
        clearTimeout(timer);
        ws.close();
        resolve(payload);
      }
    });
    ws.addEventListener('error', (err) => { clearTimeout(timer); reject(err); });
  });
  check('WS utterance+keypad journey through LB', /48,250/.test(outcome.botSpeak ?? ''), outcome.botSpeak ?? JSON.stringify(outcome).slice(0, 160));
  check('LB recorded the WS upgrade', lb.stats[0].upgrades >= 1, JSON.stringify(lb.stats));
} catch (err) {
  check('WS journey through LB', false, err?.message ?? err);
} finally {
  await lb.close();
  await ctx.close();
  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

const passed = results.filter(Boolean).length;
console.log(`WS-THROUGH-LB ${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
