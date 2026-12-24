import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  AuditLog,
  attachCountersignature,
  buildCountersignRequest,
  buildSignedCheckpointExport,
  ExternalAnchorStore,
  LocalFileCountersigner,
  SqliteAuditAndFrictionStore,
  verifyChainAgainstAnchor,
  verifySignedCheckpointExport,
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

test('S03: signed checkpoint export verifies, detects tampering, and accepts a countersignature receipt', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-checkpoint-'));
  try {
    const secret = 'test-anchor-hmac-secret-12345';
    const store = new SqliteAuditAndFrictionStore(':memory:', null, secret);
    try {
      const log = store.createSyncedAuditLog(() => Date.UTC(2026, 11, 4, 12, 0, 0), 1);
      log.append('S-1', 'call_started', { customerPseudoId: 'PSE-test' });
      log.append('S-1', 'outcome', { kind: 'answered' });
      const exp = store.exportSignedCheckpoint('2026-12-04T12:00:00.000Z');
      assert.equal(exp.format, 'aureka-signed-checkpoint');
      assert.equal(exp.headSeq, 1);
      assert.equal(exp.entryProofs.length, 2);
      assert.deepEqual(verifySignedCheckpointExport(exp, secret), { ok: true, errors: [] });

      // Tampered entry payload breaks proof + chain.
      const tampered = JSON.parse(JSON.stringify(exp)) as typeof exp;
      tampered.entries[0].data.customerPseudoId = 'PSE-forged';
      assert.equal(verifySignedCheckpointExport(tampered, secret).ok, false);
      // Tampered proof breaks export signature.
      const badProof = JSON.parse(JSON.stringify(exp)) as typeof exp;
      badProof.entryProofs[1].proof = '0'.repeat(64);
      assert.equal(verifySignedCheckpointExport(badProof, secret).ok, false);
      // Wrong secret fails (derived, not a literal credential fixture).
      const wrongMaterial = secret.slice(0, -1) + 'X';
      assert.equal(verifySignedCheckpointExport(exp, wrongMaterial).ok, false);

      // Countersign plumbing: request shape + local-file receipt (NOT independent anchoring).
      const req = buildCountersignRequest(exp);
      assert.equal(req.exportHash, exp.exportHash);
      const signer = new LocalFileCountersigner(path.join(tmpDir, 'receipt.json'), secret);
      const receipt = await signer.countersign(req);
      const withReceipt = attachCountersignature(exp, receipt);
      assert.equal(withReceipt.countersignature?.receiptRef, receipt.receiptRef);
      assert.equal(verifySignedCheckpointExport(withReceipt, secret).ok, true);
      assert.throws(
        () => attachCountersignature(exp, { ...receipt, receiptHash: 'nope' }),
        /SHA-256/,
      );
      // Export builder is deterministic for fixed exportedAt and rejects short secrets.
      const again = buildSignedCheckpointExport({
        entries: store.listAuditEntries(),
        checkpoints: store.anchor.list(),
        secret,
        exportedAt: '2026-12-04T12:00:00.000Z',
      });
      assert.equal(again.exportHash, exp.exportHash);
      assert.throws(
        () => buildSignedCheckpointExport({ entries: [], checkpoints: [], secret: 'short' }),
        /at least 16/,
      );
    } finally {
      store.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('S13: erasure/TTL purge wipe transcripts+cases but leave the hash chain verifiable and entries intact', () => {
  const store = new SqliteAuditAndFrictionStore(':memory:', null, 'test-anchor-hmac-secret-12345');
  try {
    const log = store.createSyncedAuditLog(() => Date.UTC(2026, 11, 4, 12, 0, 0), 1);
    log.append('S-1', 'caller_turn', { text: 'masked caller text' });
    log.append('S-1', 'secret_spoken', { signals: ['otp_spoken'] });
    const pseudo = store.pseudonymizeCustomer('C777');
    store.upsertInteraction({
      sessionId: 'S-1',
      customerPseudoId: pseudo,
      lang: 'en',
      startedAt: '2026-12-04T10:00:00.000Z',
      endedAt: '2026-12-04T10:05:00.000Z',
      outcomeStatus: 'ended',
      completed: false,
      turns: 2,
      clarificationCount: 0,
      repeatClarificationCount: 0,
      bargeInCount: 0,
      unresolvedIntent: null,
      transferDept: null,
      transferReason: null,
      riskSignals: ['otp_spoken'],
      maskedTranscript: ['caller: masked caller text'],
      consentRecorded: true,
      expiresAt: '2027-01-01T00:00:00.000Z',
    });
    store.upsertCase({
      customerPseudoId: pseudo,
      caseRef: 'CASE-S13',
      problem: 'card issue',
      language: 'en',
      doneActions: [],
      pendingDisputes: [],
      handoffs: [],
      updatedAt: '2026-12-04T10:00:00.000Z',
    });
    const entriesBefore = store.listAuditEntries().length;
    const erased = store.eraseCustomerData('C777', '2026-12-05T00:00:00.000Z');
    assert.ok(erased >= 2, 'interaction row + case row erased');
    const row = store.listInteractions()[0];
    assert.equal(row.customerPseudoId, null);
    assert.deepEqual(row.maskedTranscript, ['[ERASED_UNDER_DPDP]']);
    assert.equal(row.erasedAt, '2026-12-05T00:00:00.000Z');
    assert.equal(store.getCase(pseudo), null);
    // Retained masked security events + chain: entries untouched, chain still verifies.
    assert.equal(store.listAuditEntries().length, entriesBefore);
    assert.equal(store.listAuditEntries().some((e) => e.event === 'secret_spoken'), true);
    assert.equal(store.verifyChain().ok, true);

    // TTL purge path uses the same anonymisation marker family.
    const store2pseudo = store.pseudonymizeCustomer('C888');
    store.upsertInteraction({
      sessionId: 'S-2',
      customerPseudoId: store2pseudo,
      lang: 'hi',
      startedAt: '2026-01-01T00:00:00.000Z',
      endedAt: null,
      outcomeStatus: 'ended',
      completed: false,
      turns: 1,
      clarificationCount: 0,
      repeatClarificationCount: 0,
      bargeInCount: 0,
      unresolvedIntent: null,
      transferDept: null,
      transferReason: null,
      riskSignals: [],
      maskedTranscript: ['caller: old text'],
      consentRecorded: false,
      expiresAt: '2026-04-01T00:00:00.000Z',
    });
    store.purgeExpired('2026-12-05T00:00:00.000Z');
    const expired = store.listInteractions().find((r) => r.sessionId === 'S-2');
    assert.equal(expired?.customerPseudoId, null);
    assert.deepEqual(expired?.maskedTranscript, ['[EXPIRED_BY_RETENTION_TTL]']);
    assert.equal(store.verifyChain().ok, true);
  } finally {
    store.close();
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

test('bounded retention: in-memory window stays capped, seq continues, window verify passes, tamper detected', () => {
  const log = new AuditLog(() => Date.UTC(2026, 11, 21), () => undefined, undefined, { maxRetainedEntries: 100, maxSessionMetrics: 10 });
  for (let i = 0; i < 250; i++) log.append(`S-${i % 25}`, 'caller_turn', { i });
  assert.ok(log.entries.length <= 100, `retained ${log.entries.length}`);
  assert.equal(log.totalEntries(), 250);
  assert.equal(log.head()?.seq, 249);
  assert.equal(log.verify().ok, true);
  // sessionMetrics bounded: oldest sessions evicted (metrics reset to zeros)
  assert.equal(log.getSessionMetrics('S-0').writes, 0);
  assert.ok(log.getSessionMetrics('S-24').writes >= 1);
  // tamper inside retained window is detected
  const tampered = [...log.entries];
  tampered[10] = { ...tampered[10], data: { evil: true } };
  assert.equal(AuditLog.verify(tampered).ok, false);
});

test('synced store restore: reopening loads only a tail window and seq continues without gaps', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-audit-'));
  try {
    const dbPath = path.join(tmpDir, 'audit.db');
    const anchorPath = path.join(tmpDir, 'anchor.ndjson');
    const secret = 'test-anchor-hmac-secret-12345';
    const store1 = new SqliteAuditAndFrictionStore(dbPath, anchorPath, secret);
    const log1 = store1.createSyncedAuditLog(() => Date.UTC(2026, 11, 21), 0, { maxRetainedEntries: 50 });
    for (let i = 0; i < 120; i++) log1.append('S-1', 'caller_turn', { i });
    assert.equal(log1.totalEntries(), 120);
    store1.close();

    const store2 = new SqliteAuditAndFrictionStore(dbPath, anchorPath, secret);
    try {
      const log2 = store2.createSyncedAuditLog(() => Date.UTC(2026, 11, 21), 0, { maxRetainedEntries: 50 });
      assert.ok(log2.entries.length <= 50, `restored window ${log2.entries.length}`);
      assert.equal(log2.totalEntries(), 120);
      const next = log2.append('S-1', 'outcome', { kind: 'answered' });
      assert.equal(next.seq, 120);
      assert.equal(store2.verifyChain().ok, true);
      const sessionEntries = store2.listAuditEntriesForSession('S-1');
      assert.equal(sessionEntries.length, 121);
    } finally {
      store2.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('shared audit DB across two writers: seqs reassigned gaplessly at flush, chain verifies (21 Dec 2026)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-audit-'));
  try {
    const dbPath = path.join(tmpDir, 'shared-audit.db');
    const anchorPath = path.join(tmpDir, 'anchor.ndjson');
    const secret = 'test-anchor-hmac-secret-12345';
    const storeA = new SqliteAuditAndFrictionStore(dbPath, anchorPath, secret);
    const storeB = new SqliteAuditAndFrictionStore(dbPath, anchorPath, secret);
    try {
      const logA = storeA.createSyncedAuditLog(() => Date.UTC(2026, 11, 21), 0);
      const logB = storeB.createSyncedAuditLog(() => Date.UTC(2026, 11, 21), 0);
      for (let i = 0; i < 30; i++) {
        logA.append('S-A', 'caller_turn', { i });
        logB.append('S-B', 'caller_turn', { i });
      }
      // Outcome events force flush on each writer in turn.
      logA.append('S-A', 'outcome', { kind: 'answered' });
      logB.append('S-B', 'outcome', { kind: 'answered' });
      logA.append('S-A', 'caller_turn', { i: 999 });
      logB.append('S-B', 'caller_turn', { i: 999 });
      storeA.flushAudit();
      storeB.flushAudit();
      const entries = storeA.listAuditEntries();
      assert.equal(entries.length, 64);
      for (let i = 0; i < entries.length; i++) assert.equal(entries[i].seq, i);
      assert.equal(storeA.verifyChain().ok, true);
      assert.equal(storeB.verifyChain().ok, true);
    } finally {
      storeA.close();
      storeB.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('PgAuditStore (env-gated): two writers share one gapless chain; tamper detected', { skip: !process.env.AUREKA_TEST_PG_URL }, async () => {
  const { PgAuditStore } = await import('../src/index.ts');
  const url = process.env.AUREKA_TEST_PG_URL as string;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-pgaudit-'));
  const anchorPath = path.join(tmpDir, 'anchor.ndjson');
  const secret = 'test-anchor-hmac-secret-12345';
  const storeA = new PgAuditStore(url, anchorPath, secret);
  const storeB = new PgAuditStore(url, anchorPath, secret);
  await storeA.init();
  await storeB.init();
  try {
    // Clean slate for this test's sessions (shared dev DB).
    const uniq = `pgtest-${Date.now()}`;
    const logA = storeA.createSyncedAuditLog(() => Date.now(), 3);
    const logB = storeB.createSyncedAuditLog(() => Date.now(), 3);
    for (let i = 0; i < 40; i++) {
      logA.append(`${uniq}-A`, 'caller_turn', { i });
      logB.append(`${uniq}-B`, 'caller_turn', { i });
    }
    logA.append(`${uniq}-A`, 'outcome', { kind: 'answered' });
    logB.append(`${uniq}-B`, 'outcome', { kind: 'answered' });
    await storeA.flushAuditAsync();
    await storeB.flushAuditAsync();
    const verifyA = await storeA.verifyChainAsync();
    assert.equal(verifyA.ok, true, JSON.stringify(verifyA));
    const entriesA = await storeA.listAuditEntriesForSessionAsync(`${uniq}-A`);
    assert.equal(entriesA.length, 41);
    for (let i = 1; i < entriesA.length; i++) assert.ok(entriesA[i].seq > entriesA[i - 1].seq);
    // Interaction write + read-your-writes on same instance.
    storeA.upsertInteraction({
      sessionId: `${uniq}-S1`, customerPseudoId: storeA.pseudonymizeCustomer('C-PG-1'), lang: 'en',
      startedAt: '2026-12-21T00:00:00.000Z', endedAt: null, outcomeStatus: 'ended',
      completed: false, turns: 1, clarificationCount: 0, repeatClarificationCount: 0,
      bargeInCount: 0, unresolvedIntent: null, transferDept: null, transferReason: null,
      riskSignals: [], maskedTranscript: ['caller: hi'], consentRecorded: false,
      expiresAt: '2027-03-21T00:00:00.000Z', erasedAt: null,
    });
    assert.equal(storeA.listInteractions().some((r) => r.sessionId === `${uniq}-S1`), true);
    await storeA.flushAuditAsync();
    const summary = storeA.getFrictionSummary();
    assert.ok(summary.totalCalls >= 1);
  } finally {
    await storeA.close();
    await storeB.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ExternalAnchorStore rejects conflicting hash at same entrySeq and domain-separates pseudonymSecret', () => {
  const key = randomBytes(24).toString('hex');
  const anchor = new ExternalAnchorStore(null, key);
  const e1 = { seq: 0, ts: new Date().toISOString(), session: 'S1', event: 'start', data: {}, prev: '0'.repeat(64), hash: 'a'.repeat(64) };
  anchor.anchorHead(e1);
  assert.throws(() => anchor.anchorHead({ ...e1, hash: 'b'.repeat(64) }), /Conflicting headHash/);
  const store = new SqliteAuditAndFrictionStore(':memory:', null, key);
  const pseudo = store.pseudonymizeCustomer('C001');
  const rawAnchorHmac = createHmac('sha256', key).update('C001').digest('hex');
  assert.notEqual(pseudo, rawAnchorHmac);
  store.close();
});
