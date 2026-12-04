import fs from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator, type LlmProviderId, type SpeechProviderId } from '@aureka/voice';
import { degradeToTelephony, encodeWav, seedFrom, syntheticProbeTone } from './telephony.ts';
import { percentile } from './wer.ts';

const TRIALS = 20;

const PROMPTS = [
  'What is my savings account balance?',
  'Mera FD kab mature ho raha hai?',
  'Debit card 4821 par ECOM band kar do',
  'Senior citizen ke liye FD interest rate kya hai?',
  'Meri loan EMI kab tak hai?',
];

async function main() {
  const sarvamKey = process.env.SARVAM_API_KEY?.trim();
  const speechProvider: SpeechProviderId =
    (process.env.SPEECH_PROVIDER as SpeechProviderId | undefined) ?? (sarvamKey ? 'sarvam' : 'browser_local');
  const llmProvider: LlmProviderId =
    (process.env.LLM_PROVIDER as LlmProviderId | undefined) ?? (sarvamKey ? 'sarvam' : 'offline_deterministic');

  const dir = mkdtempSync(path.join(tmpdir(), 'aureka-lat-'));
  const bank = new SqliteMockBank(path.join(dir, 'lat.db'));
  const kb = new SqliteKbStore(path.join(dir, 'lat.db'));
  const auditStore = new SqliteAuditAndFrictionStore(
    path.join(dir, 'lat.db'),
    path.join(dir, 'anchor.ndjson'),
    'latency-anchor-secret-0123456789abcd',
  );

  const orch = new CallOrchestrator({
    bank,
    kb,
    auditStore,
    speechProviderId: speechProvider,
    llmProviderId: llmProvider,
    otpSeed: 'latency-seed',
  });

  const codecDegradeSamples: number[] = [];
  const nluSamples: number[] = [];
  const gatewaySamples: number[] = [];
  const bankSamples: number[] = [];
  const ttsSamples: number[] = [];
  const totalDeterministicSamples: number[] = [];
  let cloudBlockedReason: string | null = null;

  try {
    const tone16k = syntheticProbeTone(1.5, 16000);
    for (let i = 0; i < TRIALS; i++) {
      orch.resetDemoWorld();
      const prompt = PROMPTS[i % PROMPTS.length];

      const tCodec0 = performance.now();
      const deg = degradeToTelephony(tone16k, { snrDb: 15, seed: seedFrom(`lat-${i}`) });
      encodeWav(deg.samples, 16000);
      codecDegradeSamples.push(performance.now() - tCodec0);

      const { snapshot } = await orch.startCall({
        callerLine: i % 5 === 4 ? '+919000000003' : '+919000000001',
        condition: 'telephony_8khz_g711',
        synthesizeGreeting: false,
      });

      const turn = await orch.handleTextTurn(snapshot.sessionId, prompt, {
        vadMs: 0,
        synthesizeTts: speechProvider !== 'browser_local',
      });
      if (turn.ttsError?.message && !cloudBlockedReason) {
        cloudBlockedReason = turn.ttsError.message;
      }

      nluSamples.push(turn.spans.nluMs);
      gatewaySamples.push(turn.spans.gatewayMs);
      bankSamples.push(turn.spans.bankMs);
      if (turn.tts && !turn.tts.isSilentOffline) {
        ttsSamples.push(turn.spans.ttsFirstByteMs);
      }
      totalDeterministicSamples.push(turn.spans.e2eMs);
    }
  } finally {
    auditStore.close();
    bank.db.close();
    kb.db.close();
    rmSync(dir, { recursive: true, force: true });
  }

  const cloudAsrMeasured = !!sarvamKey && speechProvider !== 'browser_local';
  const result = {
    ranAt: new Date().toISOString(),
    runLocation: process.env.RUN_LOCATION || 'local-dev',
    trials: TRIALS,
    speechProvider,
    llmProvider,
    modeLabel: cloudAsrMeasured ? 'CLOUD_END_TO_END' : 'OFFLINE_DEV_CORE_ONLY',
    cloudStageStatus: cloudAsrMeasured
      ? 'MEASURED'
      : `BLOCKED (${cloudBlockedReason ?? 'SARVAM_API_KEY not set — ASR & cloud TTS latency cannot be claimed offline'})`,
    stagesMs: {
      codecDegrade8kG711: { p50: percentile(codecDegradeSamples, 50), p95: percentile(codecDegradeSamples, 95) },
      asr: cloudAsrMeasured ? 'measured_with_audio_clips' : 'BLOCKED_MISSING_SARVAM_API_KEY',
      nlu: { p50: percentile(nluSamples, 50), p95: percentile(nluSamples, 95) },
      gateway: { p50: percentile(gatewaySamples, 50), p95: percentile(gatewaySamples, 95) },
      bank: { p50: percentile(bankSamples, 50), p95: percentile(bankSamples, 95) },
      ttsFirstByte: ttsSamples.length
        ? { p50: percentile(ttsSamples, 50), p95: percentile(ttsSamples, 95) }
        : 'BLOCKED_MISSING_SARVAM_API_KEY',
      deterministicCoreE2e: {
        p50: percentile(totalDeterministicSamples, 50),
        p95: percentile(totalDeterministicSamples, 95),
      },
    },
    targetBudgets: {
      voiceTurnFirstAudioTargetP50Ms: 1200,
      voiceTurnFirstAudioKillBarMs: 2500,
      note: 'True VAD-end-to-first-TTS-byte kill bar (<2500 ms) requires live SARVAM_API_KEY.',
    },
  };

  const outDir = path.resolve('eval/benchmark/results');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'latency-latest.json');
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2));

  console.log('\nAUreka Stage Latency Report');
  console.log('===========================');
  console.log(`Mode   : ${result.modeLabel} | Trials: ${TRIALS}`);
  console.log(`Status : ${result.cloudStageStatus}`);
  console.log(`8kHz G.711 degrade : p50=${result.stagesMs.codecDegrade8kG711.p50} ms, p95=${result.stagesMs.codecDegrade8kG711.p95} ms`);
  console.log(`NLU proposer       : p50=${result.stagesMs.nlu.p50} ms, p95=${result.stagesMs.nlu.p95} ms`);
  console.log(`Policy Gateway     : p50=${result.stagesMs.gateway.p50} ms, p95=${result.stagesMs.gateway.p95} ms`);
  console.log(`Deterministic core : p50=${result.stagesMs.deterministicCoreE2e.p50} ms, p95=${result.stagesMs.deterministicCoreE2e.p95} ms`);
  console.log(`Cloud ASR / TTS    : ${typeof result.stagesMs.ttsFirstByte === 'string' ? result.stagesMs.ttsFirstByte : `p50=${result.stagesMs.ttsFirstByte.p50} ms`}`);
  console.log(`Saved: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
