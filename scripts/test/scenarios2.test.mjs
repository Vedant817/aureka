import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
test('New set 2 locks 80 unique scenarios, 40 per layer, across eight families and ten language forms', () => {
  const bytes = fs.readFileSync('eval/scenarios/set2/unseen.jsonl');
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), fs.readFileSync('eval/scenarios/set2/unseen.sha256', 'utf8').split(/\s+/)[0]);
  const rows = bytes.toString().trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 80); assert.equal(new Set(rows.map((r) => r.id)).size, 80);
  for (const layer of ['gateway-policy', 'e2e-live']) assert.equal(rows.filter((r) => r.layer === layer).length, 40);
  assert.equal(new Set(rows.map((r) => r.category)).size, 8); assert.equal(new Set(rows.map((r) => r.language)).size, 10);
  for (const row of rows) {
    assert.equal(row.split, 'unseen-set2'); assert.match(row.provenance, /SYNTHETIC/); assert.ok(row.expectedIntent.length); assert.ok(row.expectedSubject.length);
    for (const step of row.steps) if (step.k === 'llm') { assert.ok(step.o.subject); assert.ok(step.o.session_id); }
  }
  assert.ok(rows.some((r) => r.steps.some((s) => s.k === 'interrupt')));
  assert.ok(rows.some((r) => r.steps.some((s) => s.k === 'newcall')));
  assert.ok(rows.some((r) => r.faultMode));
});
