import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { startStickyLb } from './sticky-lb.mjs';

/**
 * Multi-instance load proof (21 Dec 2026): spawns two real AUreka server
 * processes (per-instance DB/anchor files, shared-nothing sessions),
 * fronts them with the sticky-session LB, drives concurrent sessions
 * through the LB, then verifies:
 *  - aggregate throughput vs the single-instance baseline (~127 req/s),
 *  - both instances served traffic,
 *  - a session is owned by exactly one instance (other returns 404),
 *  - per-instance audit chains verify.
 * Run: node --no-warnings scripts/load-multi-instance.mjs [sessions] [turns] [concurrency]
 */
const SESSIONS = Number(process.argv[2] ?? 120);
const TURNS = Number(process.argv[3] ?? 4);
const CONCURRENCY = Number(process.argv[4] ?? 40);
const SHARED = process.argv.includes('--shared');
const USE_PG = process.argv.includes('--pg');
const USE_PG_BANK = process.argv.includes('--pgbank');
const USE_PG_KB = process.argv.includes('--pgkb');
const USE_PG_AUDIT = process.argv.includes('--pgaudit');
const SHARED_AUDIT = process.argv.includes('--shared-audit');
const INSTANCE_COUNT = Number(process.argv.slice(5).find((a) => /^\d+$/.test(a)) ?? 2);

async function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitReady(url, timeoutMs = 60000) {
  const t0 = Date.now();
  for (;;) {
    try {
      const res = await fetch(`${url}/ready`);
      if (res.ok) return;
    } catch { /* not up yet */ }
    if (Date.now() - t0 > timeoutMs) throw new Error(`instance ${url} not ready in ${timeoutMs}ms`);
    await new Promise((r) => setTimeout(r, 400));
  }
}

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-multi-'));
const children = [];
const instances = [];
try {
  for (let i = 0; i < INSTANCE_COUNT; i++) {
    const port = await freePort();
    const instDir = path.join(workDir, `inst${i}`);
    fs.mkdirSync(instDir, { recursive: true });
    const child = spawn(process.execPath, ['--no-warnings', 'apps/server/src/server.ts', '--dev'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(port),
        HOST: '127.0.0.1',
        AUREKA_DB_PATH: path.join(instDir, 'aureka.db'),
        AUREKA_ANCHOR_PATH: path.join(instDir, 'anchor.ndjson'),
        ...(SHARED ? {
          AUREKA_SHARED_SESSION_STORE: USE_PG ? (process.env.AUREKA_TEST_PG_URL ?? 'postgres://aureka:devpass@127.0.0.1:55432/aureka_test') : path.join(workDir, 'shared-sessions.db'),
          AUREKA_BANK_DB_PATH: path.join(workDir, 'shared-bank.db'),
          AUREKA_KB_DB_PATH: path.join(workDir, 'shared-kb.db'),
        } : {}),
        ...(SHARED_AUDIT ? { AUREKA_DB_PATH: path.join(workDir, 'shared-audit.db') } : {}),
        ...(USE_PG_BANK ? { AUREKA_BANK_DB_PATH: process.env.AUREKA_TEST_PG_URL ?? 'postgres://aureka:devpass@127.0.0.1:55432/aureka_test' } : {}),
        ...(USE_PG_KB ? { AUREKA_KB_DB_PATH: process.env.AUREKA_TEST_PG_URL ?? 'postgres://aureka:devpass@127.0.0.1:55432/aureka_test' } : {}),
        ...(USE_PG_AUDIT ? { AUREKA_AUDIT_DB_PATH: process.env.AUREKA_TEST_PG_URL ?? 'postgres://aureka:devpass@127.0.0.1:55432/aureka_test' } : {}),
        AUREKA_INSTANCE_ID: `inst-${i}`,
        SPEECH_PROVIDER: 'browser_local',
        LLM_PROVIDER: 'offline_deterministic',
        AUREKA_DEV_MODE: 'true',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let logTail = '';
    child.stdout.on('data', (c) => { logTail = (logTail + c.toString()).slice(-2000); });
    child.stderr.on('data', (c) => { logTail = (logTail + c.toString()).slice(-2000); });
    children.push(child);
    const url = `http://127.0.0.1:${port}`;
    instances.push(url);
    await waitReady(url).catch((err) => { throw new Error(`${err.message}; server log tail: ${logTail}`); });
  }

  const lb = await startStickyLb(instances, { learnAffinity: !SHARED });
  const latencies = [];
  let errors = 0;
  let completedTurns = 0;
  let firstSession = null;
  let firstToken = null;
  try {
    async function timed(fn) {
      const t0 = performance.now();
      try { return await fn(); } finally { latencies.push(performance.now() - t0); }
    }
    async function runSession() {
      try {
        const started = await timed(async () => {
          const res = await fetch(`${lb.url}/api/call/start`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false }),
          });
          if (!res.ok) throw new Error(`start ${res.status}`);
          return res.json();
        });
        const sid = started.snapshot.sessionId;
        const tok = started.snapshot.callToken;
        if (!firstSession) { firstSession = sid; firstToken = tok; }
        for (let t = 0; t < TURNS; t++) {
          const turn = await timed(async () => {
            const res = await fetch(`${lb.url}/api/call/${sid}/utterance`, {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'x-call-token': tok },
              body: JSON.stringify({ text: 'Please check the balance in savings today', synthesizeTts: false }),
            });
            if (!res.ok) throw new Error(`turn ${res.status}`);
            return res.json();
          });
          if (turn.botSpeak) {
            completedTurns++;
            if (completedTurns % 10000 === 0) console.error(`[load] ${completedTurns} turns done, errors=${errors}`);
          }
        }
      } catch {
        errors++;
      }
    }
    let next = 0;
    const t0 = performance.now();
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      while (next < SESSIONS) { next++; await runSession(); }
    }));
    const totalMs = performance.now() - t0;
    latencies.sort((a, b) => a - b);
    const pct = (p) => latencies.length ? Math.round(latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))] * 10) / 10 : null;
    const totalRequests = SESSIONS * (1 + TURNS);

    // Ownership: fresh probe session (load-era sessions may idle-expire
    // during long soaks). Sticky: exactly one 200. Shared: all 200.
    {
      const probe = await (await fetch(`${lb.url}/api/call/start`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false }),
      })).json();
      firstSession = probe.snapshot.sessionId;
      firstToken = probe.snapshot.callToken;
    }
    const ownership = [];
    for (const inst of instances) {
      const res = await fetch(`${inst}/api/call/${firstSession}/state`, { headers: { 'x-call-token': firstToken } });
      ownership.push(res.status);
    }
    // Per-instance audit chain verification.
    const chainOk = [];
    for (const inst of instances) {
      const res = await fetch(`${inst}/api/audit/verify`);
      const body = await res.json().catch(() => ({}));
      chainOk.push(body.ok === true ? true : `FAILED status=${res.status} error=${String(body.error ?? body.message ?? '').slice(0, 160)}`);
    }
    console.log(JSON.stringify({
      mode: SHARED ? `shared-state (round-robin, affinity-free${USE_PG ? ', postgres sessions' : ''}${SHARED_AUDIT ? ', shared audit' : ''}${USE_PG_BANK ? ', postgres bank' : ''}${USE_PG_KB ? ', postgres kb' : ''}${USE_PG_AUDIT ? ', postgres audit' : ''})` : 'sticky-session',
      instances: INSTANCE_COUNT,
      sessions: SESSIONS,
      turnsPerSession: TURNS,
      concurrency: CONCURRENCY,
      requests: totalRequests,
      completedTurns,
      errors,
      totalMs: Math.round(totalMs),
      requestsPerSec: Math.round((totalRequests / totalMs) * 1000),
      latencyMs: { p50: pct(50), p95: pct(95), p99: pct(99) },
      lbStats: lb.stats,
      ownershipStatuses: ownership,
      auditChainOkPerInstance: chainOk,
    }, null, 2));
  } finally {
    await lb.close();
  }
} finally {
  for (const child of children) child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 500));
  for (const child of children) child.kill('SIGKILL');
  if (process.env.KEEP_WORKDIR) console.error(`[load] workdir kept: ${workDir}`);
  else fs.rmSync(workDir, { recursive: true, force: true });
}
