import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PgAuditStore, SqliteAuditAndFrictionStore } from '../src/index.ts';
import type { InteractionRecord } from '../src/types.ts';

function sampleInteraction(sessionId: string, pseudo: string, expiresAt: string, completed = true): InteractionRecord {
  return {
    sessionId,
    customerPseudoId: pseudo,
    lang: 'en',
    startedAt: '2026-12-01T00:00:00.000Z',
    endedAt: '2026-12-01T00:01:00.000Z',
    outcomeStatus: completed ? 'completed' : 'ended',
    completed,
    turns: 2,
    clarificationCount: 0,
    repeatClarificationCount: 0,
    bargeInCount: 0,
    unresolvedIntent: null,
    transferDept: null,
    transferReason: null,
    riskSignals: [],
    maskedTranscript: ['caller: hello', 'bot: hi'],
    consentRecorded: true,
    expiresAt,
    erasedAt: null,
  };
}

async function runAuditParitySuite(
  makeStore: () => Promise<SqliteAuditAndFrictionStore | PgAuditStore>,
  flush: (s: SqliteAuditAndFrictionStore | PgAuditStore) => Promise<void>,
  verify: (s: SqliteAuditAndFrictionStore | PgAuditStore) => Promise<{ ok: boolean; entryCount: number }>,
  erase: (s: SqliteAuditAndFrictionStore | PgAuditStore, customerId: string) => Promise<number>,
): Promise<void> {
  const store = await makeStore();
  try {
    const log = store.createSyncedAuditLog(() => Date.parse('2026-12-01T00:00:00.000Z'), 2);
    log.append('S-PAR-1', 'call_started', { lang: 'en' });
    log.append('S-PAR-1', 'outcome', { kind: 'answered', decision: 'ALLOW', ruleId: 'KB_OK' });
    await flush(store);

    const v1 = await verify(store);
    assert.equal(v1.ok, true);
    assert.ok(v1.entryCount >= 2);

    const cp = store.anchorNow();
    assert.ok(cp);
    const tampered = store.listAuditEntries().map((e) => ({ ...e, data: { ...e.data } }));
    tampered[0].data = { ...tampered[0].data, tampered: true };
    assert.equal(store.anchor.verifyAgainstEntries(tampered).ok, false);

    const pseudoA = store.pseudonymizeCustomer('C001');
    const pseudoB = store.pseudonymizeCustomer('C002');
    store.upsertInteraction(sampleInteraction('S-PAR-1', pseudoA, '2027-06-01T00:00:00.000Z', true));
    store.upsertInteraction(sampleInteraction('S-PAR-2', pseudoB, '2020-01-01T00:00:00.000Z', false));
    await flush(store);

    const summary = store.getFrictionSummary();
    assert.ok(summary.totalCalls >= 2);
    assert.ok(summary.completedCalls >= 1);

    const erased = await erase(store, 'C001');
    assert.equal(erased, 1);
    const purged = store.purgeExpired('2026-12-15T00:00:00.000Z');
    assert.ok(purged >= 1);
    await flush(store);

    const afterRows = store.listInteractions();
    const row1 = afterRows.find((r) => r.sessionId === 'S-PAR-1');
    const row2 = afterRows.find((r) => r.sessionId === 'S-PAR-2');
    assert.equal(row1?.customerPseudoId, null);
    assert.ok(row1?.erasedAt);
    assert.equal(row2?.customerPseudoId, null);
    assert.deepEqual(row2?.maskedTranscript, ['[EXPIRED_BY_RETENTION_TTL]']);

    const v2 = await verify(store);
    assert.equal(v2.ok, true);
  } finally {
    await store.close();
  }
}

test('audit parity contract: SqliteAuditAndFrictionStore', async () => {
  await runAuditParitySuite(
    async () => new SqliteAuditAndFrictionStore(':memory:', null, randomBytes(24).toString('hex')),
    async (s) => { s.flushAudit(); },
    async (s) => s.verifyChain(),
    async (s, id) => s.eraseCustomerData(id),
  );
});

test('audit parity contract: PgAuditStore (env-gated: AUREKA_TEST_PG_URL)', { skip: !process.env.AUREKA_TEST_PG_URL }, async () => {
  await runAuditParitySuite(
    async () => new PgAuditStore(process.env.AUREKA_TEST_PG_URL as string, null, randomBytes(24).toString('hex')).init(),
    async (s) => { if (s instanceof PgAuditStore) await s.flushAuditAsync(); },
    async (s) => (s instanceof PgAuditStore ? s.verifyChainAsync() : s.verifyChain()),
    async (s, id) => (s instanceof PgAuditStore ? s.eraseCustomerDataAsync(id) : s.eraseCustomerData(id)),
  );
});
