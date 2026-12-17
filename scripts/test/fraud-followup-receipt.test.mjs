import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { buildFraudReceipt, findFraudSessions, maskCard } from '../fraud-followup-receipt.mjs';

const SID = 'S-fraud-0001';

function seedStore() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE audit_entries (seq INTEGER PRIMARY KEY, ts TEXT, session TEXT, event TEXT, data_json TEXT);
    CREATE TABLE interactions (session_id TEXT PRIMARY KEY, customer_pseudo_id TEXT, lang TEXT, started_at TEXT, outcome_status TEXT, completed INTEGER, transfer_dept TEXT, transfer_reason TEXT, unresolved_intent TEXT, risk_signals_json TEXT);
    CREATE TABLE cases (customer_pseudo_id TEXT PRIMARY KEY, case_ref TEXT, problem TEXT, language TEXT, done_json TEXT, pending_json TEXT, handoff_json TEXT, updated_at TEXT);
  `);
  const ev = db.prepare('INSERT INTO audit_entries VALUES (?, ?, ?, ?, ?)');
  ev.run(1, '2026-12-15T00:07:45.000Z', SID, 'call_started', JSON.stringify({ line_matched: true, customer: 'C002', lang: 'en' }));
  ev.run(2, '2026-12-15T00:07:52.000Z', SID, 'otp_issued', JSON.stringify({ purpose: 'action:block_perm:B-debit', label: 'Fraud report' }));
  ev.run(3, '2026-12-15T00:07:59.000Z', SID, 'bank_confirmed', JSON.stringify({ idem: 'K11c92a091c8ab831', ref: 'BNK-23529EC4B5', op: 'block_perm', card: 'B-debit' }));
  ev.run(4, '2026-12-15T00:07:59.000Z', SID, 'action_receipt', JSON.stringify({ match: true, unknown: false, echoOk: true, op: 'block_perm', card: 'B-debit' }));
  ev.run(5, '2026-12-15T00:08:03.000Z', SID, 'handoff_request', JSON.stringify({ dept: 'cards_disputes', reason: 'fraud', priority: false, card_ending: '1196', txn_id: 'TXN-B02', report_timestamp: '2026-12-15T00:07:52.133Z' }));
  ev.run(6, '2026-12-15T00:08:03.000Z', SID, 'outcome', JSON.stringify({ kind: 'transferred', decision: 'TRANSFER', ruleId: 'HUMAN_TRANSFER_ROUTER', reason: 'handoff_confirmed' }));
  db.prepare('INSERT INTO interactions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    SID, 'PSE-f26ec267689f388e', 'en', '2026-12-15T00:07:45.000Z', 'transferred', 1, 'cards_disputes', 'handoff_confirmed', 'card_block_perm', '[]',
  );
  db.prepare('INSERT INTO cases VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    'PSE-f26ec267689f388e', 'CASE-26EC2676', null, 'en', '[]', JSON.stringify([{ txnId: 'TXN-B02', at: '2026-12-14T22:42:34.395Z' }]), JSON.stringify([{ dept: 'cards_disputes', ticket: 'HO-1000', at: '2026-12-15T00:08:03.205Z' }]), '2026-12-15T00:08:03.205Z',
  );
  return db;
}

test('fraud receipt: timestamped, masked, honest callback/SMS status, no liability decision', () => {
  const db = seedStore();
  try {
    const sessions = findFraudSessions(db);
    assert.equal(sessions.length, 1);
    const r = buildFraudReceipt(db, { sessionId: SID, issuedAt: new Date('2026-12-16T00:00:00Z') });
    assert.equal(r.status, 'OK');
    assert.equal(r.caseRefMasked, 'CASE-••••2676');
    assert.equal(r.dispute.refMasked, 'TXN-••••B02');
    assert.equal(r.actions[0].bankRefMasked, 'BNK-••••C4B5');
    assert.equal(r.actions[0].op, 'block_perm');
    assert.equal(r.actions[0].verified, true);
    assert.equal(r.callback.status, 'REQUESTED_NOT_ACKNOWLEDGED');
    assert.equal(r.sms.status, 'NOT_RECORDED');
    assert.equal(r.reportedAt, '2026-12-15T00:07:52.133Z');
    assert.match(r.liabilityWindow.note, /does not decide liability/);
    // Masked output only: raw refs must not survive.
    for (const raw of ['CASE-26EC2676', 'TXN-B02', 'BNK-23529EC4B5', 'PSE-f26ec267689f388e']) {
      assert.ok(!r.receiptText.includes(raw), `raw ref leaked: ${raw}`);
    }
    assert.match(r.receiptText, /Callback\/handoff: REQUESTED_NOT_ACKNOWLEDGED/);
    assert.match(r.receiptText, /SMS\/WhatsApp receipt: NOT_RECORDED/);
  } finally {
    db.close();
  }
});

test('card masking is display-only and keeps at most the last 4', () => {
  assert.equal(maskCard('B-debit', '1196'), '•••• 1196');
  assert.equal(maskCard('B-debit', null), 'debit card (id masked)');
  assert.equal(maskCard('A-credit', null), 'credit card (id masked)');
});

test('empty store returns an explicit no-fraud-session result instead of inventing a receipt', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE audit_entries (seq INTEGER PRIMARY KEY, ts TEXT, session TEXT, event TEXT, data_json TEXT); CREATE TABLE interactions (session_id TEXT PRIMARY KEY, started_at TEXT); CREATE TABLE cases (customer_pseudo_id TEXT PRIMARY KEY, updated_at TEXT);');
  try {
    const r = buildFraudReceipt(db, {});
    assert.equal(r.status, 'NO_FRAUD_SESSION_FOUND');
  } finally {
    db.close();
  }
});
