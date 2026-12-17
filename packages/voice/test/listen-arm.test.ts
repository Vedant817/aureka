import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { CallOrchestrator, listenGateDecision } from '../src/dialogueManager.ts';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';

function makeStores() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-listen-arm-'));
  const file = path.join(dir, 'test.db');
  const bank = new SqliteMockBank(file);
  const kb = new SqliteKbStore(file);
  const audit = new SqliteAuditAndFrictionStore(file, null, randomUUID());
  const cleanup = () => {
    audit.close(); kb.db.close(); bank.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { bank, kb, audit, cleanup };
}

function stubStt(orch: CallOrchestrator, transcript: string) {
  const counter = { calls: 0 };
  orch['stt'] = {
    id: 'browser_local',
    modeLabel: 'FIXTURE',
    isAvailable: () => ({ ok: true }),
    transcribe: async () => {
      counter.calls += 1;
      return { transcript, latencyMs: 0, modeLabel: 'FIXTURE' as const };
    },
  };
  return counter;
}

test('S01 listenGateDecision: OTP pending wins, then not-armed, then allow', () => {
  assert.equal(listenGateDecision({ otpPending: true, listenArmed: true }), 'otp_pending');
  assert.equal(listenGateDecision({ otpPending: true, listenArmed: false }), 'otp_pending');
  assert.equal(listenGateDecision({ otpPending: false, listenArmed: false }), 'not_armed');
  assert.equal(listenGateDecision({ otpPending: false, listenArmed: true }), 'allow');
});

test('S01 greeting arms listen; pre-arm audio is rejected before any STT call', async () => {
  const { bank, kb, audit, cleanup } = makeStores();
  try {
    const orch = new CallOrchestrator({ bank, kb, auditStore: audit, speechProviderId: 'browser_local', llmProviderId: 'offline_deterministic' });
    const start = await orch.startCall({ callerLine: '+919000000001', synthesizeGreeting: false });
    const sid = start.snapshot.sessionId;
    assert.equal(start.snapshot.listenArmed, true);
    assert.equal(start.snapshot.listenArmReason, 'greeting_issued');
    // Greeting now carries the keypad-only instruction before listen can arm.
    assert.match(start.greeting, /never speak any OTP, PIN or password aloud/i);

    const stt = stubStt(orch, 'Hello there');
    const ok = await orch.handleAudioTurn(sid, Buffer.from('FIXTURE_AUDIO'), { synthesizeTts: false });
    assert.equal(stt.calls, 1);
    assert.equal(ok.callerScrubbed, 'Hello there');

    // Simulate the pre-arm window (session exists, greeting not yet issued):
    // audio must be rejected with LISTEN_NOT_ARMED and never reach STT.
    const state = orch['sessions'].get(sid)!;
    state.listenArmed = false;
    state.listenArmReason = null;
    await assert.rejects(
      orch.handleAudioTurn(sid, Buffer.from('FIXTURE_AUDIO'), { synthesizeTts: false }),
      /LISTEN_NOT_ARMED/,
    );
    assert.equal(stt.calls, 1);
    assert.ok(JSON.stringify(orch.audit.entries).includes('audio_turn_rejected_listen_not_armed'));
  } finally { cleanup(); }
});

test('S01 OTP issuance disarms listen; keypad resolution re-arms only via a later bot turn', async () => {
  const { bank, kb, audit, cleanup } = makeStores();
  try {
    const orch = new CallOrchestrator({ bank, kb, auditStore: audit, speechProviderId: 'browser_local', llmProviderId: 'offline_deterministic' });
    const start = await orch.startCall({ callerLine: '+919000000001', synthesizeGreeting: false });
    const sid = start.snapshot.sessionId;
    const stt = stubStt(orch, 'My code is ready');

    const otpTurn = await orch.handleTextTurn(sid, 'Report available balance for savings account.', { synthesizeTts: false });
    assert.equal(otpTurn.pendingStage, 'otp');
    assert.equal(otpTurn.listenArmed, false);
    assert.equal(otpTurn.listenArmReason, 'otp_pending');
    assert.equal(orch.getSnapshot(sid).listenArmed, false);

    await assert.rejects(
      orch.handleAudioTurn(sid, Buffer.from('FIXTURE_AUDIO'), { synthesizeTts: false }),
      /OTP_PENDING_AUDIO_BLOCKED/,
    );
    assert.equal(stt.calls, 0);

    const code = orch.phone.latest('+919000000001')!;
    const resolved = await orch.handleKeypad(sid, code, { synthesizeTts: false });
    assert.notEqual(resolved.pendingStage, 'otp');
    assert.equal(resolved.listenArmed, true);
    assert.equal(resolved.listenArmReason, 'post_otp_bot_turn_issued');

    const after = await orch.handleAudioTurn(sid, Buffer.from('FIXTURE_AUDIO'), { synthesizeTts: false });
    assert.equal(stt.calls, 1);
    assert.equal(after.callerScrubbed, 'My code is ready');
  } finally { cleanup(); }
});
