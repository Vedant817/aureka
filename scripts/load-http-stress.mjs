import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../apps/server/src/app.ts';

/**
 * Real-HTTP load test (offline providers, temp DBs): N concurrent
 * sessions x M text turns through the actual Fastify app over TCP.
 * Reports latency percentiles, error count, and completed turns.
 * Run: node --no-warnings scripts/load-http-stress.mjs [sessions] [turns] [concurrency]
 */
const SESSIONS = Number(process.argv[2] ?? 60);
const TURNS = Number(process.argv[3] ?? 4);
const CONCURRENCY = Number(process.argv[4] ?? 20);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-load-'));
const ctx = await buildApp({
  dbPath: path.join(dir, 'aureka.db'),
  anchorPath: path.join(dir, 'anchor.ndjson'),
  devMode: true,
  speechProviderId: 'browser_local',
  llmProviderId: 'offline_deterministic',
  staticDir: null,
  logger: false,
});
const latencies = [];
let errors = 0;
let completedTurns = 0;
let completedSessions = 0;
try {
  const address = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
  async function timed(fn) {
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      latencies.push(performance.now() - t0);
    }
  }
  async function runSession() {
    try {
      const started = await timed(async () => {
        const res = await fetch(`${address}/api/call/start`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false }),
        });
        if (!res.ok) throw new Error(`start ${res.status}`);
        return res.json();
      });
      const sid = started.snapshot.sessionId;
      const tok = started.snapshot.callToken;
      for (let t = 0; t < TURNS; t++) {
        const turn = await timed(async () => {
          const res = await fetch(`${address}/api/call/${sid}/utterance`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-call-token': tok },
            body: JSON.stringify({ text: 'Please check the balance in savings today', synthesizeTts: false }),
          });
          if (!res.ok) throw new Error(`turn ${res.status}: ${(await res.text()).slice(0, 120)}`);
          return res.json();
        });
        if (turn.botSpeak) completedTurns++;
      }
      completedSessions++;
    } catch {
      errors++;
    }
  }
  let next = 0;
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (next < SESSIONS) {
      const idx = next++;
      void idx;
      await runSession();
    }
  });
  const t0 = performance.now();
  await Promise.all(workers);
  const totalMs = performance.now() - t0;
  latencies.sort((a, b) => a - b);
  const pct = (p) => latencies.length ? Math.round(latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))] * 10) / 10 : null;
  const totalRequests = SESSIONS * (1 + TURNS);
  console.log(JSON.stringify({
    sessions: SESSIONS,
    turnsPerSession: TURNS,
    concurrency: CONCURRENCY,
    requests: totalRequests,
    completedSessions,
    completedTurns,
    errors,
    totalMs: Math.round(totalMs),
    requestsPerSec: Math.round((totalRequests / totalMs) * 1000),
    latencyMs: {
      p50: pct(50),
      p95: pct(95),
      p99: pct(99),
      max: latencies.length ? Math.round(latencies[latencies.length - 1] * 10) / 10 : null,
    },
  }, null, 2));
} finally {
  await ctx.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
