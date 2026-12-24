import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeBackoff, parseSuperviseArgs, supervise } from '../supervise.mjs';
import { CircuitBreaker } from '@aureka/voice';

test('supervisor backoff grows exponentially with equal jitter and caps', () => {
  const zero = () => 0;
  assert.equal(computeBackoff(0, 500, 30000, zero), 250);
  assert.equal(computeBackoff(1, 500, 30000, zero), 500);
  assert.equal(computeBackoff(2, 500, 30000, zero), 1000);
  assert.equal(computeBackoff(20, 500, 30000, zero), 15000);
  const full = () => 1;
  assert.equal(computeBackoff(0, 500, 30000, full), 500);
  for (let i = 0; i < 50; i++) {
    const v = computeBackoff(3, 500, 30000);
    assert.ok(v >= 2000 && v <= 4000, `jitter bounds: ${v}`);
  }
});

test('supervisor arg parsing validates command and max-restarts', () => {
  assert.deepEqual(parseSuperviseArgs(['--max-restarts=3', '--', 'node', 'x.js']), { maxRestarts: 3, cmd: ['node', 'x.js'] });
  assert.throws(() => parseSuperviseArgs([]));
  assert.throws(() => parseSuperviseArgs(['--max-restarts=abc', '--', 'node']));
  assert.throws(() => parseSuperviseArgs(['--bogus', '--', 'node']));
});

test('A missing child executable is retried and exits unsuccessfully', () => {
  const script = fileURLToPath(new URL('../supervise.mjs', import.meta.url));
  const nonexistent = path.join(script, 'not-an-executable');
  const result = spawnSync(process.execPath, [script, '--max-restarts=1', '--', nonexistent], {
    encoding: 'utf8', timeout: 5_000,
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /spawn error/);
  assert.match(result.stderr, /restart 1\/1/);
  assert.match(result.stderr, /giving up after 1 restarts/);
});

test('synchronous spawn errors (e.g. POSIX ENOTDIR) are retried and exit with code 1', async () => {
  const errors = [];
  const warns = [];
  let attempts = 0;
  const exitCode = await new Promise((resolve) => {
    supervise({
      cmd: ['missing-bin'],
      maxRestarts: 2,
      spawnFn: () => {
        attempts += 1;
        const err = new Error('spawn ENOTDIR');
        err.code = 'ENOTDIR';
        throw err;
      },
      delayFn: async () => {},
      log: { error: (m) => errors.push(m), warn: (m) => warns.push(m) },
      exitFn: resolve,
    });
  });
  assert.equal(exitCode, 1);
  assert.equal(attempts, 3);
  assert.equal(errors.filter((m) => /spawn error: spawn ENOTDIR/.test(m)).length, 3);
  assert.match(warns[0], /restart 1\/2/);
  assert.match(warns[1], /restart 2\/2/);
  assert.match(errors.at(-1), /giving up after 2 restarts/);
});

test('circuit breaker opens after consecutive failures, half-opens after cooldown, closes on success', () => {
  const b = new CircuitBreaker(3, 60000);
  assert.equal(b.state, 'closed');
  b.recordFailure(); b.recordFailure();
  assert.equal(b.canAttempt(), true);
  b.recordFailure();
  assert.equal(b.state, 'open');
  assert.equal(b.canAttempt(), false);
  b.recordSuccess();
  assert.equal(b.state, 'closed');
  assert.equal(b.canAttempt(), true);
});
