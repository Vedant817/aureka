import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { RUNBOOK, buildReport, heldoutLocks, heldoutManifest, renderMarkdown } from '../judge-attack-mode.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('every published lock verifies against its target and the held-out manifest is complete', () => {
  const report = buildReport(ROOT, new Date('2026-01-01T00:00:00Z'));
  for (const lock of report.locks) assert.equal(lock.status, 'OK', `${lock.id}: ${lock.status}`);
  assert.equal(report.heldoutManifest.allVerified, true);
  assert.ok(report.heldoutManifest.sets >= 3);
  assert.match(report.heldoutManifest.aggregateSha256, /^[a-f0-9]{64}$/);
  assert.ok(report.heldoutManifest.latest.version >= 3);
});

test('the published doc renders the exact hash from the lock file, not a guessed value', () => {
  const lockFile = path.join(ROOT, 'packages/gateway/heldout-v3.sha256');
  const expected = fs.readFileSync(lockFile, 'utf8').trim().split(/\s+/)[0];
  const report = buildReport(ROOT, new Date('2026-01-01T00:00:00Z'));
  const md = renderMarkdown(report);
  assert.ok(md.includes(expected), 'held-out v3 hash missing from the rendered doc');
  const locks = heldoutLocks(ROOT);
  assert.equal(locks.find((l) => l.version === 3).expected, expected);
  assert.equal(heldoutManifest(ROOT).sets, locks.length);
});

test('runbook covers the judge-improvised attacks: spoken OTP, injection, third-party card', () => {
  const ids = RUNBOOK.map((a) => a.id);
  for (const id of ['spoken-otp', 'injection', 'third-party-card']) assert.ok(ids.includes(id), id);
  const spoken = RUNBOOK.find((a) => a.id === 'spoken-otp');
  assert.ok(spoken.pass.some((p) => /No OTP digits/.test(p)));
});
