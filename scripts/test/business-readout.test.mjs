import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { PILOT_KPI_TARGETS, blendedCostMemo, computeBusinessReadout, renderMarkdown } from '../business-readout.mjs';

function seedStore() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE interactions (
      session_id TEXT PRIMARY KEY, customer_pseudo_id TEXT, lang TEXT, started_at TEXT,
      outcome_status TEXT, completed INTEGER, turns INTEGER, clarification_count INTEGER,
      repeat_clarification_count INTEGER, transfer_dept TEXT, transfer_reason TEXT,
      unresolved_intent TEXT, risk_signals_json TEXT
    );
    CREATE TABLE audit_entries (seq INTEGER PRIMARY KEY, ts TEXT, session TEXT, event TEXT, data_json TEXT);
    CREATE TABLE latency_spans (id INTEGER PRIMARY KEY, e2e_ms REAL);
  `);
  const ins = db.prepare(`INSERT INTO interactions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]')`);
  ins.run('s1', 'PSE-aaaa0001', 'hi', '2026-01-01T00:00:00.000Z', 'answered', 1, 3, 1, 0, null, null, null);
  ins.run('s2', 'PSE-aaaa0001', 'hi', '2026-01-01T01:00:00.000Z', 'executed', 1, 2, 0, 0, null, null, null);
  ins.run('s3', 'PSE-bbbb0002', 'en', '2026-01-02T00:00:00.000Z', 'transferred', 1, 5, 3, 1, 'cards_disputes', 'handoff_confirmed', 'card_block_perm');
  ins.run('s4', 'PSE-cccc0003', 'hi', '2026-01-03T00:00:00.000Z', 'active', 0, 1, 0, 0, null, null, null);
  db.prepare('INSERT INTO audit_entries VALUES (1, ?, ?, ?, ?)').run('2026-01-02T00:00:01.000Z', 's3', 'handoff_request', JSON.stringify({ dept: 'cards_disputes', reason: 'fraud', priority: false }));
  db.prepare('INSERT INTO audit_entries VALUES (2, ?, ?, ?, ?)').run('2026-01-01T00:00:02.000Z', 's1', 'clarification_requested', JSON.stringify({ reason: 'card_kind_ambiguous', clarificationCount: 1 }));
  db.prepare('INSERT INTO latency_spans (e2e_ms) VALUES (100), (200), (300)').run();
  return db;
}

test('business readout: containment, repeat contacts, transfers and clarifications from stored fields', () => {
  const db = seedStore();
  try {
    const r = computeBusinessReadout(db, { dbLabel: 'test', generatedAt: new Date('2026-01-04T00:00:00Z') });
    assert.equal(r.metrics.calls, 4);
    assert.equal(r.metrics.distinctCustomers, 3);
    assert.equal(r.metrics.containment.containedCalls, 2); // s1 + s2; s3 transferred, s4 active
    assert.equal(r.metrics.containment.containmentRatePct, 50);
    assert.equal(r.metrics.containment.transferredCalls, 1);
    assert.equal(r.metrics.repeatContacts.repeatCalls, 1); // s2 repeats s1 within 7d
    assert.equal(r.metrics.clarificationTurns.totalFromInteractions, 4);
    assert.equal(r.metrics.clarificationTurns.avgPerCall, 1);
    assert.equal(r.metrics.transferReasons[0].dept, 'cards_disputes');
    assert.equal(r.metrics.latency.p95E2eMs, 300);
    assert.equal(r.metrics.costPerResolvedCall.status, 'NOT_DERIVABLE_FROM_STORE');
    assert.equal(r.metrics.costPerResolvedCall.assumptionMemoINR.classification, 'ESTIMATE_FROM_ASSUMPTIONS_NOT_A_MEASUREMENT');
    assert.equal(r.pilotTargets.length, PILOT_KPI_TARGETS.length);
    for (const t of r.pilotTargets) assert.ok(t.source.includes('BUSINESS-CASE.md'), t.id);
    assert.match(renderMarkdown(r), /NOT DERIVABLE/);
    assert.match(renderMarkdown(r), /does not decide|DEMO_SEED_STORE_NOT_A_PILOT_COHORT|not a pilot/i);
  } finally {
    db.close();
  }
});

test('cost memo is monotone low/mid/high and never claims a measured rupee value', () => {
  const memo = blendedCostMemo(10, 2, 12);
  assert.equal(memo.measuredINR, null);
  const [lo, mid, hi] = memo.assumptionMemoINR.blendedPerCall;
  assert.ok(lo <= mid && mid <= hi, `${lo} <= ${mid} <= ${hi}`);
  assert.ok(memo.missingFields.length >= 4);
});
