import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator, SarvamTtsProvider } from '@aureka/voice';

/**
 * Sarvam live proof (application track Part 2): ONE Hindi/Hinglish banking
 * journey end-to-end on Sarvam — Bulbul TTS generates the caller audio,
 * Saaras v4 (codemix) transcribes it, sarvam-105b-conversations proposes,
 * the deterministic gateway decides (scoped OTP → keypad → balance answer),
 * Bulbul TTS speaks replies. Synthetic voice loopback only: this measures
 * provider wiring, NOT human speech quality (no WER claim).
 *
 * Guards: refuses without --confirm-live; refuses without SARVAM_API_KEY in
 * env (never prints the key). Budget is enforced by the quota guard
 * (SARVAM_CALL_BUDGET in local .env; keep <= 50 for this proof).
 * Usage: SPEECH_PROVIDER=sarvam LLM_PROVIDER=sarvam \
 *        node --no-warnings scripts/sarvam-live-journey.mjs --confirm-live
 */
const UTTERANCE = 'Namaste, kripya mere bachat khaate mein baaki rakam bata dijiye';
const LINE = '+919000000001';

function excerpt(text, n = 180) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

if (!process.argv.includes('--confirm-live')) {
  console.log(JSON.stringify({ status: 'REFUSED', reason: 'pass --confirm-live to spend Sarvam budget' }));
  process.exit(0);
}
if (!process.env.SARVAM_API_KEY) {
  console.log(JSON.stringify({ status: 'BLOCKED', reason: 'SARVAM_API_KEY missing from environment/.env (presence checked only)' }));
  process.exit(3);
}

const calls = { ttsCaller: 0, stt: 0, llm: 0, ttsReplies: 0 };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-sarvam-live-'));
const bank = new SqliteMockBank(path.join(dir, 'bank.db'));
const kb = new SqliteKbStore(path.join(dir, 'kb.db'));
const auditStore = new SqliteAuditAndFrictionStore(
  path.join(dir, 'audit.db'),
  path.join(dir, 'anchor.ndjson'),
  'sarvam-live-proof-anchor-secret-0123456789',
);

try {
  // 1) Caller audio via Bulbul TTS.
  const tts = new SarvamTtsProvider();
  const callerAudio = await tts.synthesize(UTTERANCE, { lang: 'hi-IN' });
  calls.ttsCaller += 1;
  const wav = Buffer.from(callerAudio.audioBase64, 'base64');

  // 2) Orchestrator with Sarvam speech + LLM routing for this session only.
  const orch = new CallOrchestrator({
    bank,
    kb,
    auditStore,
    speechProviderId: 'sarvam',
    llmProviderId: 'sarvam',
    otpSeed: 'sarvam-live-proof-seed',
  });
  const { snapshot } = await orch.startCall({ callerLine: LINE, lang: 'hi', synthesizeGreeting: false });

  // 3) Audio turn: Saaras STT -> Sarvam LLM proposal -> gateway (scoped OTP).
  const turn1 = await orch.handleAudioTurn(snapshot.sessionId, wav, { synthesizeTts: true });
  if (turn1.asr) calls.stt += 1;
  if (turn1.llmProposal?.modeLabel === 'CLOUD_SARVAM') calls.llm += 1;
  if (turn1.tts) calls.ttsReplies += 1;

  // 4) Keypad OTP (simulated SMS) -> gateway executes the scoped balance read.
  const code = orch.phone.latest(LINE);
  let final = null;
  if (code && turn1.pendingStage === 'otp') {
    final = await orch.handleKeypad(snapshot.sessionId, code, { synthesizeTts: true });
    if (final.tts) calls.ttsReplies += 1;
  }

  console.log(JSON.stringify({
    status: 'OK',
    intendedUtterance: UTTERANCE,
    calls,
    totalCalls: calls.ttsCaller + calls.stt + calls.llm + calls.ttsReplies,
    asr: {
      transcript: excerpt(turn1.asr?.transcript),
      langDetected: turn1.asr?.langDetected ?? null,
      modeLabel: turn1.asr?.modeLabel ?? null,
      latencyMs: turn1.asr?.latencyMs ?? null,
    },
    turn1: {
      intent: turn1.llmProposal?.proposal?.intent ?? null,
      llmModeLabel: turn1.llmProposal?.modeLabel ?? null,
      pendingStage: turn1.pendingStage,
      slots: turn1.llmProposal?.proposal?.slots ?? null,
      subject: turn1.llmProposal?.proposal?.subject ?? null,
      outcomes: (turn1.outcomes ?? []).map((o) => ({ kind: o.kind, ruleId: o.ruleId ?? null, reason: o.reason ?? null })),
      ttsError: turn1.ttsError ? { code: turn1.ttsError.code, message: String(turn1.ttsError.message ?? '').slice(0, 200) } : null,
      botSpeak: excerpt(turn1.botSpeak),
    },
    final: final ? {
      ruleId: final.outcomes?.[0]?.ruleId ?? null,
      kind: final.outcomes?.[0]?.kind ?? null,
      bankConfirmed: final.outcomes?.[0]?.bankConfirmed ?? null,
      ttsError: final.ttsError ? { code: final.ttsError.code, message: String(final.ttsError.message ?? '').slice(0, 200) } : null,
      botSpeak: excerpt(final.botSpeak),
    } : null,
  }, null, 2));
} catch (err) {
  console.log(JSON.stringify({
    status: 'ERROR',
    calls,
    error: String(err?.message ?? err).slice(0, 300),
  }, null, 2));
  process.exitCode = 1;
} finally {
  auditStore.close();
  bank.db.close();
  kb.db.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
