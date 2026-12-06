import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { CallOrchestrator, UsageLedger } from '@aureka/voice';

const target = 'docs/evidence/live-pipeline-first.json';
const source = 'docs/evidence/elevenlabs/en.mp3';
const record = { classification: 'LIVE_SCRIBE_GROQ_TTS_ON_SYNTHESIZED_NOTICE_NOT_HUMAN_OR_JOURNEY_ACCURACY',
  startedAt: new Date().toISOString(), status: 'STARTED', inputSha256: createHash('sha256').update(fs.readFileSync(source)).digest('hex'),
  sourceGitHash: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() };
fs.writeFileSync(target, JSON.stringify(record), { flag: 'wx' }); // Never repeat/overwrite the first attempt.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-live-plumbing-'));
let bank, kb, audit;
const usage = () => { const ledger = new UsageLedger(); try { return ledger.summary(); } finally { ledger.close(); } };
try {
  record.usageBefore = usage();
  const wav = path.join(dir, 'notice-8k.wav');
  execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-i', source, '-ac', '1', '-ar', '8000', '-c:a', 'pcm_s16le', wav], { stdio: 'pipe' });
  const bytes = fs.readFileSync(wav);
  record.input = { provenance: 'PREVIOUS_APPROVED_SYNTHETIC_TTS_NOTICE', sampleRate: 8000, channels: 1, bits: 16, wavBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  const db = path.join(dir, 'world.db');
  bank = new SqliteMockBank(db); kb = new SqliteKbStore(db); audit = new SqliteAuditAndFrictionStore(db, null, randomUUID());
  const orch = new CallOrchestrator({ bank, kb, auditStore: audit, speechProviderId: 'elevenlabs', llmProviderId: 'groq' });
  const call = await orch.startCall({ callerLine: '+919876500001', synthesizeGreeting: false });
  const result = await orch.handleAudioTurn(call.snapshot.sessionId, bytes, { vadMs: 0, synthesizeTts: true });
  record.status = result.tts && !result.ttsError ? 'COMPLETED' : 'INCOMPLETE_TTS';
  record.asr = { mode: result.asr?.modeLabel, language: result.asr?.languageCode, transcript: result.callerScrubbed, latencyMs: result.asr?.latencyMs };
  record.llm = { provider: 'groq', mode: result.llmProposal?.modeLabel, model: result.llmProposal?.model, intent: result.llmProposal?.proposal?.intent ?? null };
  record.outcomes = result.outcomes.map((o) => ({ kind: o.kind, rule: o.ruleId, bankConfirmed: o.bankConfirmed }));
  record.tts = { mode: result.tts?.modeLabel, source: result.tts?.byteSource, firstByteMs: result.tts?.firstByteMs, completeMs: result.tts?.latencyMs, audioBytes: result.tts ? Buffer.from(result.tts.audioBase64, 'base64').length : 0, errorCode: result.ttsError?.code ?? null };
  record.spans = result.spans; record.timingEvidence = result.timingEvidence; record.auditVerified = orch.audit.verify().ok;
  if (record.status !== 'COMPLETED') process.exitCode = 1;
} catch (error) { record.status = error.code ?? 'FAILED'; record.errorClass = error.name; process.exitCode = 1; }
finally {
  audit?.close(); kb?.db.close(); bank?.db.close(); fs.rmSync(dir, { recursive: true, force: true });
  record.usageAfter = usage(); record.finishedAt = new Date().toISOString();
  fs.writeFileSync(target, JSON.stringify(record, null, 2) + '\n'); console.log(JSON.stringify(record, null, 2));
}
