import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { buildProposalReport, clusterFriction, collectFrictionRecords, proposeFix } from '../friction-kb-proposals.mjs';

test('friction clusters group by language + reason and keep session counts honest', () => {
  const records = [
    { lang: 'hi', reason: 'kb_clarification:fd', sessionMasked: 'S-••••a', at: '2026-01-01T00:00:00Z', source: 'audit' },
    { lang: 'hi', reason: 'kb_clarification:fd', sessionMasked: 'S-••••a', at: '2026-01-01T00:01:00Z', source: 'audit' },
    { lang: 'hi', reason: 'kb_clarification:fd', sessionMasked: 'S-••••b', at: '2026-01-02T00:00:00Z', source: 'audit' },
    { lang: 'en', reason: 'kb_clarification:fd', sessionMasked: 'S-••••c', at: '2026-01-02T00:00:00Z', source: 'audit' },
  ];
  const clusters = clusterFriction(records);
  assert.equal(clusters.length, 2);
  assert.equal(clusters[0].language, 'hi');
  assert.equal(clusters[0].count, 3);
  assert.equal(clusters[0].sessions, 2);
  assert.equal(clusters[0].firstSeen, '2026-01-01T00:00:00Z');
  assert.equal(clusters[0].lastSeen, '2026-01-02T00:00:00Z');
});

test('every proposal is pending human approval and nothing is auto-applied', () => {
  const cluster = { language: 'hi', reason: 'kb_clarification:fd', count: 3, sessions: 2 };
  const p = proposeFix(cluster, 0);
  assert.equal(p.id, 'FKB-001');
  assert.equal(p.approval.status, 'PENDING_HUMAN_APPROVAL');
  assert.equal(p.approval.approvedBy, null);
  assert.equal(p.approval.applied, false);
  assert.equal(p.changeType, 'KB_AND_LEXICON');
});

test('collecting friction from a store reads READ-ONLY rows and attributes language per session', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE interactions (session_id TEXT PRIMARY KEY, customer_pseudo_id TEXT, lang TEXT, started_at TEXT, outcome_status TEXT, completed INTEGER, turns INTEGER, clarification_count INTEGER, repeat_clarification_count INTEGER, transfer_dept TEXT, transfer_reason TEXT, unresolved_intent TEXT, risk_signals_json TEXT);
    CREATE TABLE audit_entries (seq INTEGER PRIMARY KEY, ts TEXT, session TEXT, event TEXT, data_json TEXT);
  `);
  db.prepare('INSERT INTO interactions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('s1', 'PSE-x', 'hi', '2026-01-01T00:00:00Z', 'answered', 1, 2, 1, 0, null, null, 'balance_read', '[]');
  db.prepare('INSERT INTO audit_entries VALUES (1, ?, ?, ?, ?)').run('2026-01-01T00:00:01Z', 's1', 'kb_clarification', JSON.stringify({ product: 'fd' }));
  db.prepare('INSERT INTO audit_entries VALUES (2, ?, ?, ?, ?)').run('2026-01-01T00:00:02Z', 's1', 'clarification_requested', JSON.stringify({ reason: 'card_kind_ambiguous' }));
  const records = collectFrictionRecords(db);
  try {
    assert.ok(records.some((r) => r.reason === 'unresolved:balance_read' && r.lang === 'hi'));
    assert.ok(records.some((r) => r.reason === 'kb_clarification:fd' && r.lang === 'hi'));
    assert.ok(records.some((r) => r.reason === 'clarification:card_kind_ambiguous' && r.lang === 'hi'));
    const report = buildProposalReport(db, { storeLabel: 'test', generatedAt: new Date('2026-01-02T00:00:00Z') });
    assert.equal(report.meta.autoApply, false);
    assert.ok(report.proposals.length > 0);
    assert.ok(report.proposals.every((p) => p.approval.applied === false));
  } finally {
    db.close();
  }
});
