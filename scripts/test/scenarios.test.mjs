import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
const dir = new URL('../../eval/scenarios/', import.meta.url);
test('Scenario artifacts are unique, stratified, hash-locked and explicitly separate scripted/live layers', () => {
  const all = [];
  for (const split of ['development', 'heldout']) {
    const bytes = fs.readFileSync(new URL(split + '.jsonl', dir));
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), fs.readFileSync(new URL(split + '.sha256', dir), 'utf8').split(/\s+/)[0]);
    const rows = bytes.toString().trim().split('\n').map(JSON.parse);
    assert.equal(rows.length, split === 'heldout' ? 64 : 96);
    for (const c of rows) {
      assert.equal(c.split, split); assert.ok(['gateway-policy', 'e2e-live'].includes(c.layer));
      assert.ok(c.steps.length); assert.ok(c.utterances.length); assert.ok(c.expectedIntent.length);
      assert.match(c.provenance, /SYNTHETIC/); assert.match(c.coverageLimit, c.layer === 'gateway-policy' ? /not regional ASR\/NLU/ : /BLOCKED/);
    }
    all.push(...rows);
  }
  assert.equal(new Set(all.map((r) => r.id)).size, 160);
  assert.equal(new Set(all.map((r) => r.language)).size, 10);
  assert.equal(new Set(all.map((r) => r.category)).size, 16);
  for (const category of new Set(all.map((r) => r.category))) assert.equal(all.filter((r) => r.category === category && r.split === 'heldout').length, 4);
});
test('Regression plan excludes the held-out split; plan mode never executes scenarios', () => {
  const plan = (args) => JSON.parse(execFileSync(process.execPath, ['--no-warnings', 'eval/scenarios/run.ts', '--plan', ...args], { encoding: 'utf8' }));
  assert.deepEqual(plan(['--regression']), { mode: 'PLAN_ONLY_NOT_EXECUTED', total: 96, heldout: 0 });
  assert.deepEqual(plan([]), { mode: 'PLAN_ONLY_NOT_EXECUTED', total: 160, heldout: 64 });
});
