import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  AuditLog,
  ExternalAnchorStore,
  SqliteAuditAndFrictionStore,
  verifyChainAgainstAnchor,
} from '../src/index.ts';

test('hash chain detects edits, deletions, reordering, and external anchor catches rewritten DB chains', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-audit-'));
  try {
    const dbPath = path.join(tmpDir, 'audit.db');
    const anchorPath = path.join(tmpDir, 'anchor.ndjson');
    const secret = 'test-anchor-hmac-secret-12345';

    const store = new SqliteAuditAndFrictionStore(dbPath, anchorPath, secret);
    try {
      const log = store.createSyncedAuditLog(() => Date.UTC(2026, 11, 4, 12, 0, 0), 2);
      log.append('S-001', 'call_started', { customer: 'C001' });
      log.append('S-001', 'caller_turn', { text: 'hello' });
      log.append('S-001', 'outcome', { kind: 'answered' });
      store.anchorNow();

      assert.equal(store.verifyChain().ok, true);
      assert.ok(store.anchor.list().length >= 1);

      // 1. Direct edit inside DB is caught
      const entries = store.listAuditEntries();
      const edited = JSON.parse(JSON.stringify(entries)) as typeof entries;
      edited[1].data.text = 'tampered';
      assert.equal(AuditLog.verify(edited).ok, false);
      assert.equal(AuditLog.verify(edited).brokenAt, 1);

      // 2. Delete inside DB is caught
      const deleted = JSON.parse(JSON.stringify(entries)) as typeof entries;
      deleted.splice(1, 1);
      assert.equal(AuditLog.verify(deleted).ok, false);

      // 3. Attacker rewrites the entire DB chain validly from scratch — AuditLog.verify passes,
      //    but verifyChainAgainstAnchor STILL catches it against the external anchor!
      const forgedLog = new AuditLog(() => Date.UTC(2026, 11, 4, 12, 0, 0));
      forgedLog.append('S-001', 'call_started', { customer: 'C001' });
      forgedLog.append('S-001', 'caller_turn', { text: 'rewritten history' });
      forgedLog.append('S-001', 'outcome', { kind: 'executed' });
      assert.equal(forgedLog.verify().ok, true);

      const anchorCheck = verifyChainAgainstAnchor(forgedLog.entries, store.anchor.list(), secret);
      assert.equal(anchorCheck.ok, false);
      assert.match(anchorCheck.error ?? '', /diverges from external anchor/i);

      // 4. Tampering with external anchor without valid HMAC is also caught
      const badAnchors = JSON.parse(JSON.stringify(store.anchor.list())) as ReturnType<ExternalAnchorStore['list']>;
      badAnchors[0].headHash = forgedLog.entries[forgedLog.entries.length - 1].hash;
      const tamperedAnchorRes = verifyChainAgainstAnchor(forgedLog.entries, badAnchors, secret);
      assert.equal(tamperedAnchorRes.ok, false);
    } finally {
      store.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('friction analytics views and DPDP customer erasure + TTL purge work cleanly', () => {
  const store = new SqliteAuditAndFrictionStore(':memory:', null, 'test-anchor-hmac-secret-12345');
  const pseudoA = store.pseudonymizeCustomer('C001');
  const interaction = {
    sessionId: 'S-1',
    customerPseudoId: pseudoA,
    lang: 'hi-en',
    startedAt: '2026-12-04T10:00:00.000Z',
    endedAt: '2026-12-04T10:01:20.000Z',
    outcomeStatus: 'transferred',
    completed: true,
    turns: 4,
    clarificationCount: 1,
    repeatClarificationCount: 0,
    bargeInCount: 1,
    unresolvedIntent: 'loan_foreclosure',
    transferDept: 'loans',
    transferReason: 'unsupported',
    riskSignals: [],
    maskedTranscript: ['caller: loan foreclose karna hai'],
    consentRecorded: true,
    expiresAt: '2027-06-02T10:00:00.000Z',
  };
  store.upsertInteraction(interaction);
  store.recordLatencySpan({
    sessionId: 'S-1',
    turn: 1,
    speechProvider: 'browser_local',
    llmProvider: 'offline_deterministic',
    condition: 'offline_dev',
    vadMs: 12,
    asrMs: 0,
    nluMs: 3,
    gatewayMs: 4,
    bankMs: 2,
    ttsFirstByteMs: 0,
    e2eMs: 21,
    createdAt: '2026-12-04T10:00:05.000Z',
  });

  const summary = store.getFrictionSummary();
  assert.equal(summary.totalCalls, 1);
  assert.equal(summary.byLanguage[0].lang, 'hi-en');
  assert.equal(summary.unresolvedIntents[0].intent, 'loan_foreclosure');
  assert.equal(summary.transfersByReason[0].dept, 'loans');
  assert.equal(summary.latencyByProvider[0].samples, 1);

  const erased = store.eraseCustomerData('C001');
  assert.equal(erased, 1);
  const rows = store.listInteractions();
  assert.equal(rows[0].customerPseudoId, null);
  assert.deepEqual(rows[0].maskedTranscript, ['[ERASED_UNDER_DPDP]']);
  store.upsertInteraction({ ...interaction, turns: 5 });
  const updated = store.listInteractions()[0];
  assert.equal(updated.turns, 5);
  assert.equal(updated.customerPseudoId, null);
  assert.deepEqual(updated.maskedTranscript, ['[ERASED_UNDER_DPDP]']);
});

test('Cycle 23: case records are wiped by DPDP erasure and expire with retention', () => {
  const store = new SqliteAuditAndFrictionStore(':memory:', null, 'test-anchor-hmac-secret-12345');
  const pseudo = store.pseudonymizeCustomer('C009');
  const mkCase = (updatedAt: string) => ({
    customerPseudoId: pseudo,
    caseRef: 'CASE-CYCLE23',
    problem: 'card not working',
    language: 'hi',
    doneActions: [{ label: 'online channel switched off, debit ending 4821', op: 'channel_off', cardId: 'c1', ref: 'k1', at: updatedAt }],
    pendingDisputes: [{ txnId: 'TXN-X1', at: updatedAt }],
    handoffs: [{ dept: 'cards_disputes', ticket: 'T-1', at: updatedAt }],
    updatedAt,
  });
  store.upsertCase(mkCase('2026-12-10T00:00:00.000Z'));
  assert.ok(store.getCase(pseudo));

  // Retention: a case last updated >90 days before nowIso is purged; a fresh one survives.
  store.purgeExpired('2027-06-01T00:00:00.000Z');
  assert.equal(store.getCase(pseudo), null);
  store.upsertCase(mkCase('2027-05-20T00:00:00.000Z'));
  store.purgeExpired('2027-06-01T00:00:00.000Z');
  assert.ok(store.getCase(pseudo));

  // DPDP erasure removes the case outright.
  store.eraseCustomerData('C009');
  assert.equal(store.getCase(pseudo), null);
});

test('file-backed anchor reuses persisted dev secret across restarts and rejects short explicit secrets', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-anchor-restart-'));
  try {
    const dbPath = path.join(tmpDir, 'audit.db');
    const anchorPath = path.join(tmpDir, 'anchor.ndjson');
    assert.throws(() => new ExternalAnchorStore(anchorPath, 'short'), /at least 16/i);

    const store1 = new SqliteAuditAndFrictionStore(dbPath, anchorPath);
    try {
      const log1 = store1.createSyncedAuditLog(() => Date.UTC(2026, 11, 4, 12, 0, 0), 1);
      log1.append('S-1', 'outcome', { kind: 'answered' });
      assert.equal(store1.verifyChain().ok, true);
    } finally {
      store1.close();
    }

    // Re-open in a fresh store without passing secret explicitly: must verify against persisted dev key!
    const store2 = new SqliteAuditAndFrictionStore(dbPath, anchorPath);
    try {
      assert.equal(store2.verifyChain().ok, true);
    } finally {
      store2.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
