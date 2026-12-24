#!/usr/bin/env node
/**
 * Pure-Node concurrent capacity benchmark for AUreka's server + KB engine.
 * Starts an in-process Fastify instance on an ephemeral localhost port (with
 * :memory: SQLite DBs and generous rate limit), warms up, then runs concurrent
 * bursts against /api/health, /api/kb/chunks (gzip), and call start+KB turn.
 * Prints p50/p95/p99 latency and RPS — zero external dependencies.
 */
import { performance } from 'node:perf_hooks';
import { buildApp } from '../apps/server/src/app.ts';

process.env.AUREKA_RATE_LIMIT_PER_MIN = '100000';

const ctx = await buildApp({
  dbPath: ':memory:',
  anchorPath: null,
  devMode: true,
  staticDir: null,
  speechProviderId: 'browser_local',
  llmProviderId: 'offline_deterministic',
});

const address = await ctx.app.listen({ host: '127.0.0.1', port: 0 });
const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};

async function bench(name, totalReqs, concurrency, fn) {
  const times = [];
  let ok = 0;
  let next = 0;
  const tStart = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (true) {
        const idx = next++;
        if (idx >= totalReqs) return;
        const t0 = performance.now();
        try {
          const good = await fn(idx);
          if (good) ok++;
        } catch {
          // counted via ok < totalReqs
        }
        times.push(performance.now() - t0);
      }
    }),
  );
  const elapsedSec = (performance.now() - tStart) / 1000;
  console.log(
    JSON.stringify({
      name,
      totalReqs,
      ok,
      concurrency,
      rps: Math.round(totalReqs / elapsedSec),
      p50Ms: Number(pct(times, 0.5).toFixed(2)),
      p95Ms: Number(pct(times, 0.95).toFixed(2)),
      p99Ms: Number(pct(times, 0.99).toFixed(2)),
    }),
  );
}

try {
  // Warm up
  await fetch(`${address}/api/health`);
  await fetch(`${address}/api/kb/chunks`, { headers: { 'accept-encoding': 'gzip' } });

  await bench('GET /api/health', 200, 20, async () => {
    const r = await fetch(`${address}/api/health`);
    await r.text();
    return r.status === 200;
  });

  await bench('GET /api/kb/chunks (gzip)', 200, 20, async () => {
    const r = await fetch(`${address}/api/kb/chunks`, { headers: { 'accept-encoding': 'gzip' } });
    await r.arrayBuffer();
    return r.status === 200;
  });

  // Start 10 sessions, then fire concurrent KB turns (public KB LRU + inverted BM25)
  const sessions = [];
  for (let i = 0; i < 10; i++) {
    const r = await fetch(`${address}/api/call/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false }),
    });
    const d = await r.json();
    sessions.push({ id: d.snapshot.sessionId, token: d.snapshot.callToken });
  }

  const queries = [
    'What type of credit cards does AU Bank have?',
    'What debit cards does AU Bank offer?',
    'What is the senior citizen recurring deposit RD interest rate?',
    'What are the AU 0101 UPI daily transfer limits?',
    'What is the grievance escalation matrix and RBI Ombudsman helpline?',
  ];

  await bench('POST /api/call/:id/utterance (KB+NLU+Gateway)', 150, 10, async (i) => {
    const s = sessions[i % sessions.length];
    const r = await fetch(`${address}/api/call/${s.id}/utterance`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-call-token': s.token },
      body: JSON.stringify({ text: queries[i % queries.length], synthesizeTts: false }),
    });
    await r.text();
    return r.status === 200;
  });

  const m = await (await fetch(`${address}/api/metrics`)).json();
  console.log('METRICS:', JSON.stringify(m));
} finally {
  await ctx.close();
}
