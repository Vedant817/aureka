import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstRunSummary } from '../first-run-summary.mjs';
test('Frozen first-run reporting preserves v5 misses separately from current regression', () => {
  const v5 = firstRunSummary().find((r) => r.version === 'v5');
  assert.equal(v5.strictPass, 55);
  assert.equal(v5.n, 66);
  assert.equal(v5.breaches, 0);
  assert.ok(v5.failed.some((r) => r.id === 'p62'));
  assert.ok(v5.failed.some((r) => r.id === 'p63'));
  assert.equal(v5.role, 'FROZEN_FIRST_RUN_ONLY');
});
