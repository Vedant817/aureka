import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID, randomInt } from 'node:crypto';
import { ElevenLabsTtsProvider } from '../src/elevenLabs.ts';
import { CallOrchestrator } from '../src/dialogueManager.ts';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';

test('ElevenLabs HTTP FIXTURE: headers/model/language, scrubbed body and hash cache never send secret digits', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-eleven-fixture-'));
  const requests: { url: string; body: Record<string, unknown> }[] = [];
  const apiKey = randomUUID(); // TEST_ONLY per-run fixture credential, never a provider key.
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => {
      assert.equal(req.headers['xi-api-key'], apiKey);
      requests.push({ url: req.url!, body: JSON.parse(raw) }); res.writeHead(200, { 'content-type': 'audio/mpeg' }).end('ID3-FIXTURE-NOT-REAL-SPEECH');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = (server.address() as { port: number }).port;
    const adapter = new ElevenLabsTtsProvider({ apiKey, voiceId: 'fixture-voice', baseUrl: `http://127.0.0.1:${port}`, cacheDir: dir });
    const codes = [String(randomInt(100000, 999999)), String(randomInt(1000, 9999)), String(randomInt(100, 999))];
    const text = `OTP ${codes[0]}; PIN ${codes[1]}; CVV ${codes[2]}`;
    const a = await adapter.synthesize(text, { lang: 'hi-IN' });
    const b = await adapter.synthesize(text, { lang: 'hi-IN' });
    assert.equal(a.modeLabel, 'FIXTURE'); assert.equal(a.audioBase64, b.audioBase64); assert.equal(requests.length, 1);
    assert.equal(requests[0].body.model_id, 'eleven_flash_v2_5'); assert.equal(requests[0].body.language_code, 'hi');
    for (const code of codes) assert.equal(JSON.stringify(requests[0].body).includes(code), false);
    assert.ok(requests[0].url.includes('/v1/text-to-speech/fixture-voice'));
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.mp3')).length, 1);
    // Different fixture origin must not reuse another origin's bytes or claim a cloud delivery.
    const other = new ElevenLabsTtsProvider({ apiKey, voiceId: 'fixture-voice', baseUrl: `http://localhost:${port}`, cacheDir: dir });
    const c = await other.synthesize(text, { lang: 'hi-IN' });
    assert.equal(c.modeLabel, 'FIXTURE'); assert.equal(requests.length, 2);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('ElevenLabs TTS HTTP FIXTURE: Flash 400 on unsupported language_code retries on multilingual model', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-eleven-mr-'));
  const bodies: Record<string, unknown>[] = [];
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => {
      const body = JSON.parse(raw) as Record<string, unknown>;
      bodies.push(body);
      if (body.model_id === 'eleven_flash_v2_5') { res.writeHead(400, { 'content-type': 'application/json' }).end('{"detail":"unsupported language"}'); }
      else { res.writeHead(200, { 'content-type': 'audio/mpeg' }).end('ID3-FIXTURE-MR-AUDIO'); }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = (server.address() as { port: number }).port;
    const adapter = new ElevenLabsTtsProvider({ apiKey: randomUUID(), voiceId: 'fixture-voice', baseUrl: `http://127.0.0.1:${port}`, cacheDir: dir });
    const out = await adapter.synthesize('माझा बचत खात्याचा तपशील हवा आहे', { lang: 'mr-IN' });
    assert.equal(out.modeLabel, 'FIXTURE');
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0].model_id, 'eleven_flash_v2_5');
    assert.equal(bodies[0].language_code, 'mr');
    assert.equal(bodies[1].model_id, 'eleven_multilingual_v2');
    assert.equal(bodies[1].language_code, undefined);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Pending keypad OTP rejects audio before any STT call, and TTS replay rejects caller/keypad text (FIXTURE)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-privacy-'));
  const file = path.join(dir, 'test.db');
  const bank = new SqliteMockBank(file), kb = new SqliteKbStore(file), audit = new SqliteAuditAndFrictionStore(file, null, randomUUID());
  try {
    const orch = new CallOrchestrator({ bank, kb, auditStore: audit, speechProviderId: 'browser_local', llmProviderId: 'offline_deterministic' });
    const start = await orch.startCall({ callerLine: '+919000000001', synthesizeGreeting: false });
    const sid = start.snapshot.sessionId;
    const turn = await orch.handleTextTurn(sid, 'Inspect savings funds', { synthesizeTts: false });
    // Select a typed intent directly for this policy-boundary fixture; this is not an NLU score.
    if (turn.pendingStage !== 'otp') {
      const state = orch['sessions'].get(sid)!;
      await orch.gw.onLlmIntent(state.gwSession, { intent: 'balance_read', slots: { account: 'savings' }, subject: { holder: 'self', customer_ref: state.gwSession.customerId }, session_id: sid });
    }
    let sttCalls = 0;
    orch['stt'] = { id: 'browser_local', modeLabel: 'OFFLINE_DEV', isAvailable: () => ({ ok: true }), transcribe: async () => { sttCalls++; throw new Error('STT MUST NOT RUN'); } };
    await assert.rejects(orch.handleAudioTurn(sid, Buffer.from('FIXTURE_AUDIO')), /OTP_PENDING_AUDIO_BLOCKED/);
    assert.equal(sttCalls, 0);
    const code = orch.phone.latest('+919000000001')!;
    const retry = await orch.synthesizeForSession(sid, code);
    assert.equal(retry.ttsError?.code, 'TTS_UNAPPROVED_TEXT');
  } finally { audit.close(); kb.db.close(); bank.db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
