import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatIST, istParts } from '../ist-time.mjs';

test('IST conversion uses Asia/Kolkata regardless of TZ env (regression: Git Bash TZ bug)', () => {
  // 2026-12-11T16:44:16Z (Kernel session creation log) == 22:14:16 IST same day.
  const d = new Date('2026-12-11T16:44:16Z');
  assert.deepEqual(istParts(d), { year: 2026, month: 12, day: 11, hour: 22, minute: 14, second: 16 });
  assert.equal(formatIST(d), '2026-12-11 22:14:16 IST');
  // Midnight crossover: 18:45 UTC -> 00:15 IST next day.
  const x = new Date('2026-12-11T18:45:00Z');
  assert.deepEqual(istParts(x), { year: 2026, month: 12, day: 12, hour: 0, minute: 15, second: 0 });
});
