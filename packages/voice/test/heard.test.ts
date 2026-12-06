import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator, heardPrefix } from '../src/index.ts';

test('heardPrefix stays inside the approved speech and does not invent a later sentence', () => {
  const full = 'The maturity date comes first. Any payout figure stays indicative only.';
  assert.equal(heardPrefix(full, 0), '');
  assert.equal(heardPrefix(full, 1), full);
  assert.equal(heardPrefix(full, Number.NaN), '');
  const mid = heardPrefix(full, 0.4);
  assert.ok(full.startsWith(mid), mid);
  assert.ok(mid.length > 0 && mid.length < full.length);
  assert.equal(full.includes(mid), true);
});

test('barge-in records the heard prefix from a reported playback ratio', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aureka-heard-'));
  const bank = new SqliteMockBank(join(dir, 'bank.db'));
  const kb = new SqliteKbStore(join(dir, 'kb.db'));
  const audit = new SqliteAuditAndFrictionStore(join(dir, 'audit.db'), join(dir, 'anchor.ndjson'), 'heard-anchor-secret-0123456789');
  try {
    const orch = new CallOrchestrator({
      bank,
      kb,
      auditStore: audit,
      speechProviderId: 'browser_local',
      llmProviderId: 'offline_deterministic',
      otpSeed: 'heard-test-seed',
    });
    const started = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
    const snap = await orch.recordBargeIn(started.snapshot.sessionId, 180, { ratio: 0.35, source: 'audio_element' });
    assert.equal(snap.bargeInCount, 1);
    assert.equal(snap.lastHeard?.source, 'audio_element');
    assert.ok(started.greeting.startsWith(snap.lastHeard?.text ?? ''));
    assert.ok((snap.lastHeard?.text.length ?? 0) < started.greeting.length);
  } finally {
    audit.close();
    bank.db.close();
    kb.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
