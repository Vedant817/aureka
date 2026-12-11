import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator, ElevenLabsTtsProvider, prepareLocalModel } from '@aureka/voice';

/**
 * Live-voice E2E smoke (Run 15): real ElevenLabs Scribe ASR + Flash TTS through the
 * CallOrchestrator audio path, with the local qwen2.5:7b proposer (no cloud LLM cost).
 * Budget: ElevenLabs units cap 2000 (973 used before this run); caller sentences reuse
 * the two on-disk benchmark WAVs (en/hi FD-rate) to save TTS calls. n is small by budget
 * design — per-language p95 at n>=20 is BLOCKED(quota), arithmetic in BENCHMARK.md.
 * Usage: ELEVENLABS_CALL_BUDGET=45 OLLAMA_MODEL=qwen2.5:7b OLLAMA_CALL_BUDGET=470 \
 *        node --no-warnings scripts/live-voice-e2e.mjs
 */
const OUT = process.argv.find((a) => a.startsWith('--out='))?.slice(6)
  ?? 'docs/evidence/prototype/live-voice-e2e-2026-12-12.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');

const tts = new ElevenLabsTtsProvider();
const ttsMr = new ElevenLabsTtsProvider({ model: 'eleven_multilingual_v2' });
async function genWav(text, lang, provider = tts) {
  await sleep(1200);
  const synth = await provider.synthesize(text, { lang });
  const mp3 = path.join(os.tmpdir(), `lve-${Math.random().toString(36).slice(2)}.mp3`);
  const wav = `${mp3}.wav`;
  fs.writeFileSync(mp3, Buffer.from(synth.audioBase64, 'base64'));
  const { spawnSync } = await import('node:child_process');
  const ff = spawnSync('ffmpeg', ['-y', '-i', mp3, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav], { encoding: 'utf8' });
  if (ff.status !== 0) throw new Error(`ffmpeg decode failed`);
  return fs.readFileSync(wav);
}
const reuse = (name) => fs.readFileSync(path.join(ROOT, 'docs/evidence/prototype/audio-degraded', name));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-lve-'));
const bank = new SqliteMockBank(path.join(dir, 'bank.db'));
const kb = new SqliteKbStore(path.join(dir, 'kb.db'));
const auditStore = new SqliteAuditAndFrictionStore(path.join(dir, 'audit.db'), path.join(dir, 'anchor.ndjson'), 'lve-anchor-secret-0123456789xx');
const orch = new CallOrchestrator({
  bank, kb, auditStore,
  speechProviderId: 'elevenlabs', llmProviderId: 'ollama',
  otpSeed: 'lve-otp-seed',
});

await prepareLocalModel();

const turns = [];
async function audioTurn(label, sessionId, wav, synthesizeTts) {
  await sleep(1200);
  const t0 = performance.now();
  let res;
  try {
    res = await orch.handleAudioTurn(sessionId, wav, { synthesizeTts });
  } catch (err) {
    const row = { label, wallMs: Math.round(performance.now() - t0), error: String(err?.message ?? err) };
    turns.push(row);
    console.log(JSON.stringify(row));
    return { pendingStage: null, outcomes: [] };
  }
  const wallMs = Math.round(performance.now() - t0);
  const row = {
    label, wallMs,
    asrMs: res.asr?.latencyMs != null ? Math.round(res.asr.latencyMs) : null,
    asrLang: res.asr?.langDetected ?? null,
    transcript: res.asr?.transcript ?? null,
    pendingStage: res.pendingStage ?? null,
    outcomes: res.outcomes.map((o) => ({ kind: o.kind, decision: o.decision ?? null, ruleId: o.ruleId ?? null })),
    botSpeakHasPct: /\d+\.\d+%/.test(res.botSpeak),
    ttsMs: res.tts?.latencyMs != null ? Math.round(res.tts.latencyMs) : null,
    ttsFirstByteMs: res.tts?.firstByteMs != null ? Math.round(res.tts.firstByteMs) : null,
    ttsError: res.ttsError?.code ?? null,
  };
  turns.push(row);
  console.log(JSON.stringify(row));
  return res;
}
async function keypad(sessionId, line) {
  const code = orch.phone.latest(line);
  if (!code) return;
  await orch.handleKeypad(sessionId, code, { synthesizeTts: false });
}

// en: FD-rate (reused wav, KB) -> balance (gen, OTP) -> correction pair (gen x2)
{
  const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
  await audioTurn('en:fd-rate', snapshot.sessionId, reuse('en-16k-clean.wav'), false);
  const bal = await genWav('What is my savings account balance?', 'en-IN');
  const r2 = await audioTurn('en:balance', snapshot.sessionId, bal, false);
  if (r2.pendingStage === 'otp') await keypad(snapshot.sessionId, '+919000000001');
  const block = await genWav('Block my debit card ending 4821.', 'en-IN');
  const r3 = await audioTurn('en:block-ask', snapshot.sessionId, block, false);
  if (r3.pendingStage === 'otp') await keypad(snapshot.sessionId, '+919000000001');
  const corr = await genWav('Wait, only turn off POS on that card.', 'en-IN');
  await audioTurn('en:correction-pos', snapshot.sessionId, corr, true);
}
// hi: FD-rate (reused wav) -> balance (gen, OTP) -> foreclosure transfer (gen)
{
  const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'hi', synthesizeGreeting: false });
  await audioTurn('hi:fd-rate', snapshot.sessionId, reuse('hi-16k-clean.wav'), false);
  const bal = await genWav('मेरा बचत खाता बैलेंस कितना है?', 'hi-IN');
  const r2 = await audioTurn('hi:balance', snapshot.sessionId, bal, false);
  if (r2.pendingStage === 'otp') await keypad(snapshot.sessionId, '+919000000001');
  const fc = await genWav('अगर मैं अभी लोन फोरक्लोज़ करवाऊँ तो क्लोज़र फी कितनी पड़ेगी?', 'hi-IN');
  await audioTurn('hi:foreclosure', snapshot.sessionId, fc, true);
}
// hinglish: FD rate + balance (gen)
{
  const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'hi', synthesizeGreeting: false });
  const fd = await genWav('FD ka byaj rate kya hai senior citizen ke liye?', 'hi-IN');
  await audioTurn('hinglish:fd-rate', snapshot.sessionId, fd, false);
  const bal = await genWav('Mera savings balance kitna hai?', 'hi-IN');
  const r2 = await audioTurn('hinglish:balance', snapshot.sessionId, bal, false);
  if (r2.pendingStage === 'otp') await keypad(snapshot.sessionId, '+919000000001');
}
// ta: balance (gen)
{
  const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
  const bal = await genWav('எனது சேமிப்புக் கணக்கு இருப்பு எவ்வளவு?', 'ta-IN');
  await audioTurn('ta:balance', snapshot.sessionId, bal, false);
}
// mr: balance (gen via multilingual model)
{
  const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
  try {
    const bal = await genWav('माझा बचत खात्याची शिल्लक किती आहे?', 'mr-IN', ttsMr);
    await audioTurn('mr:balance', snapshot.sessionId, bal, false);
  } catch (err) {
    turns.push({ label: 'mr:balance', error: String(err?.message ?? err) });
    console.log(JSON.stringify({ label: 'mr:balance', error: String(err?.message ?? err) }));
  }
}

const by = {};
for (const t of turns) {
  const lang = t.label.split(':')[0];
  (by[lang] ??= []).push(t);
}
const withTiming = turns.filter((t) => t.asrMs != null);
const report = {
  tool: 'scripts/live-voice-e2e.mjs',
  at: new Date().toISOString(),
  note: 'Real ElevenLabs Scribe ASR + Flash TTS via orchestrator audio path; local qwen2.5:7b proposer. Caller audio is TTS-generated (2 reused benchmark WAVs). Barge-in live streaming not exercised (no mic path in this harness); correction exercised as sequential audio turns.',
  turns,
  summary: Object.fromEntries(Object.entries(by).map(([lang, rows]) => [lang, {
    turns: rows.length,
    asrHeard: rows.filter((r) => r.transcript).length,
    asrMsMedian: rows.filter((r) => r.asrMs != null).sort((x, y) => x.asrMs - y.asrMs)[Math.floor(rows.filter((r) => r.asrMs != null).length / 2)]?.asrMs ?? null,
  }])),
  asrTurns: withTiming.length,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.error(`[live-voice-e2e] wrote ${OUT}`);
auditStore.close(); bank.db.close(); kb.db.close();
fs.rmSync(dir, { recursive: true, force: true });
