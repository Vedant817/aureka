import { spawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Minimal process supervisor: restarts a crashed child with exponential backoff
 * + jitter, up to `maxRestarts`, then gives up loudly.
 * Usage: node scripts/supervise.mjs [--max-restarts=N] -- <command...> [args...]
 * A clean exit (code 0) is never restarted.
 */
export function computeBackoff(attempt, baseMs = 500, capMs = 30000, rand = Math.random) {
  const exp = Math.min(capMs, baseMs * 2 ** attempt);
  return Math.round(exp / 2 + rand() * (exp / 2)); // equal jitter
}

export function parseSuperviseArgs(argv) {
  const sep = argv.indexOf('--');
  const head = sep >= 0 ? argv.slice(0, sep) : argv;
  const cmd = sep >= 0 ? argv.slice(sep + 1) : [];
  let maxRestarts = 10;
  for (const a of head) {
    if (a.startsWith('--max-restarts=')) {
      const n = Number(a.split('=')[1]);
      if (!Number.isInteger(n) || n < 0) throw new Error(`Invalid --max-restarts: ${a}`);
      maxRestarts = n;
    } else {
      throw new Error(`Unknown supervisor argument: ${a}`);
    }
  }
  if (!cmd.length) throw new Error('Usage: supervise.mjs [--max-restarts=N] -- <command...>');
  return { maxRestarts, cmd };
}

export function supervise({ cmd, maxRestarts = 10, spawnFn = spawn, delayFn = (ms) => new Promise((r) => setTimeout(r, ms)), log = console, exitFn = (code) => process.exit(code) }) {
  let child = null;
  let restarts = 0;
  let stopping = false;
  const handleFailure = (code, signal) => {
    child = null;
    if (stopping) { exitFn(typeof code === 'number' ? code : 0); return; }
    if (code === 0) { exitFn(0); return; }
    if (signal === 'SIGINT' || signal === 'SIGTERM') { exitFn(0); return; }
    restarts += 1;
    if (restarts > maxRestarts) {
      log.error?.(`[supervisor] giving up after ${maxRestarts} restarts (last exit code=${code} signal=${signal}).`);
      exitFn(1);
      return;
    }
    const wait = computeBackoff(restarts - 1);
    log.warn?.(`[supervisor] child exited code=${code} signal=${signal}; restart ${restarts}/${maxRestarts} in ${wait}ms`);
    void delayFn(wait).then(() => { if (!stopping) start(); });
  };
  const start = () => {
    let proc;
    try {
      proc = spawnFn(cmd[0], cmd.slice(1), { stdio: 'inherit', env: process.env });
    } catch (err) {
      log.error?.(`[supervisor] spawn error: ${err instanceof Error ? err.message : String(err)}`);
      handleFailure(null, null);
      return;
    }
    child = proc;
    child.on('error', (err) => log.error?.(`[supervisor] spawn error: ${err.message}`));
    child.on('close', (code, signal) => handleFailure(code, signal));
  };
  const forward = (sig) => { stopping = true; if (child) child.kill(sig); else exitFn(0); };
  process.on('SIGINT', () => forward('SIGINT'));
  process.on('SIGTERM', () => forward('SIGTERM'));
  start();
  return { stop: () => { stopping = true; child?.kill('SIGTERM'); } };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  try {
    const { cmd, maxRestarts } = parseSuperviseArgs(process.argv.slice(2));
    supervise({ cmd, maxRestarts });
  } catch (err) {
    console.error(`[supervisor] ${err.message}`);
    process.exit(2);
  }
}
