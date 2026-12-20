import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import {
  boundLlmHistory,
  CallOrchestrator,
  preferredSttOrder,
  preferredTtsOrder,
  resolveSpeechRoles,
  UsageBlockedError,
  type SttProvider,
  type TtsProvider,
} from '../src/index.ts';

const savedEnv: Record<string, string | undefined> = {};
const dirs: string[] = [];

function setEnv(key: string, value: string) {
  if (!(key in savedEnv)) savedEnv[key] = process.env[key];
  process.env[key] = value;
}

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const key of Object.keys(savedEnv)) delete savedEnv[key];
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tempDb(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-router-'));
  dirs.push(dir);
  return path.join(dir, name);
}

function makeOrch() {
  const dbPath = tempDb('aureka.db');
  const bank = new SqliteMockBank(dbPath);
  const kb = new SqliteKbStore(dbPath);
  const anchorDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-router-anchor-'));
  dirs.push(anchorDir);
  const anchorValue = ['router', 'test', 'anchor', '0123456789abcdef'].join('-');
  const auditStore = new SqliteAuditAndFrictionStore(dbPath, path.join(anchorDir, 'anchor.ndjson'), anchorValue);
  const orch = new CallOrchestrator({
    bank,
    kb,
    auditStore,
    speechProviderId: 'sarvam',
    llmProviderId: 'offline_deterministic',
    otpSeed: ['router', 'test', '42'].join('-'),
  });
  return { orch, auditStore, cleanup: () => { auditStore.close(); bank.db.close(); kb.db.close(); } };
}

const okTts = (id: TtsProvider['id']): TtsProvider => ({
  id,
  modeLabel: id === 'sarvam' ? 'CLOUD_SARVAM' : 'CLOUD_ELEVENLABS',
  isAvailable: () => ({ ok: true }),
  synthesize: async () => ({
    audioBase64: Buffer.from([1, 2, 3]).toString('base64'),
    mimeType: 'audio/wav',
    latencyMs: 5,
    modeLabel: id === 'sarvam' ? 'CLOUD_SARVAM' as const : 'CLOUD_ELEVENLABS' as const,
  }),
});

describe('provider router resolution', () => {
  it('defaults to combined SPEECH_PROVIDER for both roles, dual off', () => {
    const roles = resolveSpeechRoles('sarvam', {});
    assert.equal(roles.sttId, 'sarvam');
    assert.equal(roles.ttsId, 'sarvam');
    assert.equal(roles.dual, false);
  });

  it('per-role env overrides win independently; invalid values ignored', () => {
    const roles = resolveSpeechRoles('sarvam', { TTS_PROVIDER: 'elevenlabs', STT_PROVIDER: 'bogus', AUREKA_DUAL_PROVIDER: '1' });
    assert.equal(roles.ttsId, 'elevenlabs');
    assert.equal(roles.sttId, 'sarvam');
    assert.equal(roles.dual, true);
  });

  it('dual preference orders are language-aware', () => {
    assert.deepEqual(preferredTtsOrder('hi-IN', true, 'sarvam'), ['sarvam', 'elevenlabs']);
    assert.deepEqual(preferredTtsOrder('en-IN', true, 'sarvam'), ['elevenlabs', 'sarvam']);
    assert.deepEqual(preferredTtsOrder('mr-IN', true, 'sarvam'), ['elevenlabs', 'sarvam']);
    assert.deepEqual(preferredSttOrder('hi-IN', true, 'elevenlabs'), ['sarvam', 'elevenlabs']);
    assert.deepEqual(preferredSttOrder('en-IN', true, 'sarvam'), ['elevenlabs', 'sarvam']);
    assert.deepEqual(preferredTtsOrder('en-IN', false, 'sarvam'), ['sarvam']);
  });
});

describe('dual-provider fallback (stress round 1)', () => {
  it('TTS: primary HTTP failure falls through to secondary and audits it', async () => {
    setEnv('AUREKA_DUAL_PROVIDER', '1');
    const { orch, auditStore, cleanup } = makeOrch();
    try {
      const failingSarvam: TtsProvider = {
        ...okTts('sarvam'),
        synthesize: async () => { throw new Error('Sarvam TTS HTTP 500'); },
      };
      (orch as unknown as { router: { prime(id: string, pair: Record<string, unknown>): void } }).router.prime('sarvam', { tts: failingSarvam });
      (orch as unknown as { router: { prime(id: string, pair: Record<string, unknown>): void } }).router.prime('elevenlabs', { tts: okTts('elevenlabs') });
      (orch as unknown as { tts: unknown }).tts = failingSarvam;

      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const turn = await orch.handleTextTurn(snapshot.sessionId, 'Please check the balance in savings today', { synthesizeTts: false });
      const res = await orch.synthesizeForSession(snapshot.sessionId, turn.botSpeak);
      assert.equal(res.ttsError, undefined);
      assert.equal(res.tts?.modeLabel, 'CLOUD_ELEVENLABS');
      const events = auditStore.listAuditEntries().map((e) => (e as { event?: string }).event);
      assert.ok(events.includes('provider_fallback'), `expected fallback audit, got: ${events.join(',')}`);
      assert.ok(events.includes('provider_attempt_failed'));
    } finally {
      cleanup();
    }
  });

  it('TTS: missing key on primary degrades to secondary without surfacing an error', async () => {
    setEnv('AUREKA_DUAL_PROVIDER', '1');
    const { orch, cleanup } = makeOrch();
    try {
      const noKeySarvam: TtsProvider = {
        ...okTts('sarvam'),
        isAvailable: () => ({ ok: false, missingKey: 'SARVAM_API_KEY' }),
        synthesize: async () => { throw new Error('must not be called'); },
      };
      (orch as unknown as { router: { prime(id: string, pair: Record<string, unknown>): void } }).router.prime('sarvam', { tts: noKeySarvam });
      (orch as unknown as { router: { prime(id: string, pair: Record<string, unknown>): void } }).router.prime('elevenlabs', { tts: okTts('elevenlabs') });
      (orch as unknown as { tts: unknown }).tts = noKeySarvam;

      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const turn = await orch.handleTextTurn(snapshot.sessionId, 'Please check the balance in savings today', { synthesizeTts: false });
      const res = await orch.synthesizeForSession(snapshot.sessionId, turn.botSpeak);
      assert.equal(res.ttsError, undefined);
      assert.equal(res.tts?.modeLabel, 'CLOUD_ELEVENLABS');
    } finally {
      cleanup();
    }
  });

  it('TTS: dual off keeps single-provider behavior (failure surfaces as ttsError)', async () => {
    const { orch, cleanup } = makeOrch();
    try {
      const failingSarvam: TtsProvider = {
        ...okTts('sarvam'),
        synthesize: async () => { throw new Error('Sarvam TTS HTTP 500'); },
      };
      (orch as unknown as { router: { prime(id: string, pair: Record<string, unknown>): void } }).router.prime('elevenlabs', { tts: okTts('elevenlabs') });
      (orch as unknown as { tts: unknown }).tts = failingSarvam;

      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const turn = await orch.handleTextTurn(snapshot.sessionId, 'Please check the balance in savings today', { synthesizeTts: false });
      const res = await orch.synthesizeForSession(snapshot.sessionId, turn.botSpeak);
      assert.ok(res.ttsError, 'expected ttsError with dual off');
    } finally {
      cleanup();
    }
  });

  it('STT: primary failure falls through to secondary batch provider', async () => {
    setEnv('AUREKA_DUAL_PROVIDER', '1');
    const { orch, cleanup } = makeOrch();
    try {
      const failingSarvamStt: SttProvider = {
        id: 'sarvam',
        modeLabel: 'CLOUD_SARVAM',
        isAvailable: () => ({ ok: true }),
        transcribe: async () => { throw new Error('Sarvam STT HTTP 503'); },
      };
      const okElevenStt: SttProvider = {
        id: 'elevenlabs',
        modeLabel: 'CLOUD_ELEVENLABS',
        isAvailable: () => ({ ok: true }),
        transcribe: async () => ({
          transcript: 'Please check the balance in savings today',
          langDetected: 'en-IN',
          latencyMs: 9,
          modeLabel: 'CLOUD_ELEVENLABS' as const,
        }),
      };
      const router = (orch as unknown as { router: { prime(id: string, pair: Record<string, unknown>): void } }).router;
      router.prime('sarvam', { stt: failingSarvamStt });
      router.prime('elevenlabs', { stt: okElevenStt });
      (orch as unknown as { stt: unknown }).stt = failingSarvamStt;

      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const wav = Buffer.alloc(44 + 3200);
      const turn = await orch.handleAudioTurn(snapshot.sessionId, wav, { synthesizeTts: false });
      assert.equal(turn.asr?.transcript, 'Please check the balance in savings today');
      assert.equal(turn.asr?.modeLabel, 'CLOUD_ELEVENLABS');
      assert.equal(turn.pendingStage, 'otp');
    } finally {
      cleanup();
    }
  });

  it('TTS: quota-blocked primary (budget exhausted) falls through to secondary', async () => {
    setEnv('AUREKA_DUAL_PROVIDER', '1');
    const { orch, cleanup } = makeOrch();
    try {
      const quotaSarvam: TtsProvider = {
        ...okTts('sarvam'),
        synthesize: async () => { throw new UsageBlockedError('BLOCKED_QUOTA', 'sarvam'); },
      };
      const router = (orch as unknown as { router: { prime(id: string, pair: Record<string, unknown>): void } }).router;
      router.prime('sarvam', { tts: quotaSarvam });
      router.prime('elevenlabs', { tts: okTts('elevenlabs') });
      (orch as unknown as { tts: unknown }).tts = quotaSarvam;

      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const turn = await orch.handleTextTurn(snapshot.sessionId, 'Please check the balance in savings today', { synthesizeTts: false });
      const res = await orch.synthesizeForSession(snapshot.sessionId, turn.botSpeak);
      assert.equal(res.ttsError, undefined);
      assert.equal(res.tts?.modeLabel, 'CLOUD_ELEVENLABS');
    } finally {
      cleanup();
    }
  });
});

describe('llm context budgeting (stress round 3)', () => {
  it('bounds lines and chars while preserving head, tail, and order', () => {
    const lines = Array.from({ length: 100 }, (_, i) => `line-${i} ${'x'.repeat(40)}`);
    const bounded = boundLlmHistory(lines, { maxLines: 12, maxChars: 4000 });
    assert.ok(bounded.length <= 12, `lines: ${bounded.length}`);
    assert.ok(bounded.reduce((n, l) => n + l.length, 0) <= 4000);
    assert.equal(bounded[0], lines[0]);
    assert.equal(bounded[1], lines[1]);
    assert.equal(bounded[bounded.length - 1], lines[99]);
    const idxs = bounded.map((l) => Number(l.split(' ')[0].replace('line-', '')));
    assert.deepEqual(idxs, [...idxs].sort((a, b) => a - b), 'order preserved');
  });

  it('short histories pass through untouched', () => {
    const lines = ['bot: hello', 'caller: hi'];
    assert.deepEqual(boundLlmHistory(lines), lines);
  });

  it('most recent line survives (truncated) even when it alone exceeds the char cap', () => {
    const lines = ['bot: head', `caller: ${'y'.repeat(5000)}`];
    const bounded = boundLlmHistory(lines, { maxLines: 12, maxChars: 400 });
    const last = bounded[bounded.length - 1];
    assert.ok(last.startsWith('caller: yyy'), 'recent line present but truncated');
    assert.ok(bounded.reduce((n, l) => n + l.length, 0) <= 400, 'total within cap');
  });
});
