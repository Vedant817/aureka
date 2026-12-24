import assert from 'node:assert/strict';
import test from 'node:test';
import { BoundedRateLimiter } from '../src/rateLimiter.ts';

test('BoundedRateLimiter enforces window limits, resets cleanly, and bounds memory', () => {
  const rl = new BoundedRateLimiter({ limit: 3, windowMs: 10_000, maxKeys: 100 });
  const t0 = 1_000;
  assert.equal(rl.check('1.1.1.1', t0).allowed, true);
  assert.equal(rl.check('1.1.1.1', t0 + 100).allowed, true);
  assert.equal(rl.check('1.1.1.1', t0 + 200).allowed, true);
  const blocked = rl.check('1.1.1.1', t0 + 300);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  // Another IP is unaffected
  assert.equal(rl.check('2.2.2.2', t0 + 300).allowed, true);
  // Window expires cleanly
  assert.equal(rl.check('1.1.1.1', t0 + 10_001).allowed, true);
  // Flooding beyond maxKeys stays strictly bounded
  for (let i = 0; i < 250; i++) rl.check(`10.0.0.${i}`, t0 + 20_000);
  assert.ok(rl.stats().trackedKeys <= 100);
});
