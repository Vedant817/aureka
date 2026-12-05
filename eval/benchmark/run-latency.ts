import fs from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator, type LlmProviderId, type SpeechProviderId } from '@aureka/voice';
import { degradeToTelephony, encodeWav, parseWav, resample, seedFrom, syntheticProbeTone } from './telephony.ts';
import { percentile } from './wer.ts';

const BENCHMARK_DIR = path.dirname(fileURLToPath(import.meta.url));
const TRIALS = 20;

const PROMPTS = [
  'What is my savings account balance?',
  'Mera FD kab mature ho raha hai?',
  'Debit card 4821 par ECOM band kar do',
  'Senior citizen ke liye FD interest rate kya hai?',
  'Meri loan EMI kab tak hai?',
];

async function main() {
  const args = new Set(process.argv.slice(2));
  const liveVadRequested = args.has('--live-vad');
  const wavFlagIdx = process.argv.indexOf('--wav');
  const customWavPath = wavFlagIdx >= 0 ? process.argv[wavFlagIdx + 1] : undefined;

  const sarvamKey = process.env.SARVAM_API_KEY?.trim();
  const baselineSpeechProvider: SpeechProviderId = 'browser_local';
  const baselineLlmProvider: LlmProviderId =
    (process.env.BASELINE_LLM_PROVIDER as LlmProviderId | undefined) ?? 'offline_deterministic';
  const liveSpeechProvider: SpeechProviderId =
    (process.env.SPEECH_PROVIDER as SpeechProviderId | undefined) ?? (sarvamKey && liveVadRequested ? 'sarvam' : 'browser_local');
  const liveLlmProvider: LlmProviderId =
    (process.env.LLM_PROVIDER as LlmProviderId | undefined) ?? (sarvamKey && liveVadRequested ? 'sarvam' : 'offline_deterministic');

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
    speechProviderId: baselineSpeechProvider,
    llmProviderId: baselineLlmProvider,
    otpSeed: 'latency-seed',
  });

  const codecDegradeSamples: number[] = [];
  const nluSamples: number[] = [];
  const gatewayTotalSamples: number[] = [];
  const gatewayInMemorySamples: number[] = [];
  const auditSqliteSamples: number[] = [];
  const auditAnchorSamples: number[] = [];
  const turn1BankSamples: number[] = [];
  const turn2KeypadBankSamples: number[] = [];
  const ttsSamples: number[] = [];
  const totalDeterministicSamples: number[] = [];
  const liveVadE2eSamples: number[] = [];
  let cloudBlockedReason: string | null = null;
  let liveVadStatus: 'MEASURED' | 'BLOCKED' | 'NOT_REQUESTED' = liveVadRequested ? 'BLOCKED' : 'NOT_REQUESTED';

  try {
    const tone16k = syntheticProbeTone(1.5, 16000);
    for (let i = 0; i < TRIALS; i++) {
      orch.resetDemoWorld();
      const prompt = PROMPTS[i % PROMPTS.length];
      const callerLine = i % 5 === 4 ? '+919000000003' : '+919000000001';

      const tCodec0 = performance.now();
      const deg = degradeToTelephony(tone16k, { snrDb: 15, seed: seedFrom(`lat-${i}`) });
      encodeWav(deg.samples, 16000);
      codecDegradeSamples.push(performance.now() - tCodec0);

      const { snapshot } = await orch.startCall({
        callerLine,
        condition: 'telephony_8khz_g711',
        synthesizeGreeting: false,
      });

      const turn1 = await orch.handleTextTurn(snapshot.sessionId, prompt, {
        vadMs: 0,
        synthesizeTts: false,
      });

      nluSamples.push(turn1.spans.nluMs);
      gatewayTotalSamples.push(turn1.spans.gatewayMs);
      gatewayInMemorySamples.push(turn1.spanBreakdown?.gatewayInMemoryMs ?? turn1.spans.gatewayMs);
      auditSqliteSamples.push(turn1.spanBreakdown?.auditSqlitePersistMs ?? 0);
      auditAnchorSamples.push(turn1.spanBreakdown?.auditAnchorHmacMs ?? 0);
      turn1BankSamples.push(turn1.spans.bankMs);
      if (turn1.tts && !turn1.tts.isSilentOffline) {
        ttsSamples.push(turn1.spans.ttsFirstByteMs);
      }
      totalDeterministicSamples.push(turn1.spans.e2eMs);

      // Measure OTP-verified bank read path on Turn 2 so Bank SQLite execution is profiled alongside Turn 1
      if (turn1.pendingStage === 'otp') {
        const otp = orch.phone.latest(callerLine);
        if (otp) {
          const kp = await orch.handleKeypad(snapshot.sessionId, otp, { synthesizeTts: false });
          turn2KeypadBankSamples.push(kp.spans.bankMs);
        }
      }
    }

    if (liveVadRequested) {
      const clipsDir = path.join(BENCHMARK_DIR, 'clips/provided');
      const wavList = customWavPath
        ? [path.resolve(customWavPath)]
        : fs.existsSync(clipsDir)
          ? fs
              .readdirSync(clipsDir)
              .filter((f) => f.toLowerCase().endsWith('.wav'))
              .map((f) => path.join(clipsDir, f))
          : [];

      if (!sarvamKey) {
        cloudBlockedReason = 'PROVIDER_KEY_MISSING: SARVAM_API_KEY is not set for --live-vad audio E2E measurement.';
      } else if (wavList.length === 0) {
        cloudBlockedReason =
          'NO_AUDIO_CLIPS: Place AU WAV clips in eval/benchmark/clips/provided/ (or pass --wav <path>) to run --live-vad.';
      } else if (liveSpeechProvider !== 'sarvam') {
        cloudBlockedReason = `SPEECH_PROVIDER must be sarvam for --live-vad (got ${liveSpeechProvider}).`;
      } else {
        const liveOrch = new CallOrchestrator({
          bank,
          kb,
          auditStore,
          speechProviderId: liveSpeechProvider,
          llmProviderId: liveLlmProvider,
          otpSeed: 'latency-seed',
        });
        for (const wavFile of wavList.slice(0, 3)) {
          liveOrch.resetDemoWorld();
          const parsed = parseWav(fs.readFileSync(wavFile));
          const pcm16k = parsed.rate === 16000 ? parsed.samples : resample(parsed.samples, parsed.rate, 16000);
          const { snapshot } = await liveOrch.startCall({
            callerLine: '+919000000001',
            condition: 'telephony_8khz_g711',
            synthesizeGreeting: false,
          });
          const tVadEnd = performance.now();
          const audioTurn = await liveOrch.handleAudioTurn(snapshot.sessionId, encodeWav(pcm16k, 16000), {
            vadMs: 0,
            synthesizeTts: true,
          });
          if (audioTurn.ttsError?.message) {
            cloudBlockedReason = audioTurn.ttsError.message;
          } else if (audioTurn.tts && !audioTurn.tts.isSilentOffline) {
            liveVadE2eSamples.push(performance.now() - tVadEnd);
            ttsSamples.push(audioTurn.spans.ttsFirstByteMs);
          } else {
            cloudBlockedReason = cloudBlockedReason ?? 'Live TTS did not return synthesized audio bytes.';
          }
        }
        if (liveVadE2eSamples.length > 0 && !cloudBlockedReason) {
          liveVadStatus = 'MEASURED';
        }
      }
    }
  } finally {
    auditStore.close();
    bank.db.close();
    kb.db.close();
    rmSync(dir, { recursive: true, force: true });
  }

  const cloudAsrMeasured = liveVadE2eSamples.length > 0 && liveVadStatus === 'MEASURED';
  const result = {
    ranAt: new Date().toISOString(),
    runLocation: process.env.RUN_LOCATION || 'local-dev',
    trials: TRIALS,
    baselineTextProviders: {
      speechProvider: baselineSpeechProvider,
      llmProvider: baselineLlmProvider,
      ttsSynthesized: false,
    },
    liveVadProviders: {
      speechProvider: liveSpeechProvider,
      llmProvider: liveLlmProvider,
    },
    modeLabel: cloudAsrMeasured ? 'CLOUD_END_TO_END_LIVE_VAD' : 'OFFLINE_DEV_CORE_ONLY',
    liveVadStatus,
    cloudStageStatus: cloudAsrMeasured
      ? 'MEASURED_VAD_END_TO_FIRST_TTS_BYTE'
      : `BLOCKED (${cloudBlockedReason ?? 'Live cloud ASR/TTS (--live-vad with SARVAM_API_KEY + WAV clip) was not executed — offline text core cannot claim voice E2E latency'})`,
    profileExplanation: {
      whyGatewayWasAround22msWhileTurn1BankWas0ms:
        'Turn 1 issues an OTP and pauses before calling MockBank, so Turn-1 bankMs=0. Meanwhile, each turn appends 3-4 entries to the tamper-evident AuditLog, performing synchronous SQLite WAL disk INSERTs + external HMAC file appends (~20 ms total on NTFS), whereas in-memory gateway policy checks take <1 ms.',
      whyLocalCoreIsNotVoiceE2E:
        'deterministicCoreE2e (~23 ms) measures only local NLU + Gateway + SQLite audit + in-memory turn assembly on text. True voice E2E (VAD end to first synthesized TTS audio byte) requires live cloud STT (saaras:v4) + LLM + cloud TTS (bulbul:v4-flash).',
    },
    stagesMs: {
      codecDegrade8kG711: { p50: percentile(codecDegradeSamples, 50), p95: percentile(codecDegradeSamples, 95) },
      asr: cloudAsrMeasured ? 'measured_in_live_vad_turn' : 'BLOCKED_MISSING_LIVE_AUDIO_OR_SARVAM_KEY',
      nlu: { p50: percentile(nluSamples, 50), p95: percentile(nluSamples, 95) },
      gatewayTotalIncludingAuditIo: {
        p50: percentile(gatewayTotalSamples, 50),
        p95: percentile(gatewayTotalSamples, 95),
      },
      gatewayInMemoryPolicyOnly: {
        p50: percentile(gatewayInMemorySamples, 50),
        p95: percentile(gatewayInMemorySamples, 95),
      },
      auditSqliteSyncPersist: {
        p50: percentile(auditSqliteSamples, 50),
        p95: percentile(auditSqliteSamples, 95),
      },
      auditAnchorHmacAppend: {
        p50: percentile(auditAnchorSamples, 50),
        p95: percentile(auditAnchorSamples, 95),
      },
      turn1UnauthedBank: { p50: percentile(turn1BankSamples, 50), p95: percentile(turn1BankSamples, 95) },
      turn2OtpVerifiedBankRead: {
        p50: percentile(turn2KeypadBankSamples, 50),
        p95: percentile(turn2KeypadBankSamples, 95),
      },
      ttsFirstByte: ttsSamples.length
        ? { p50: percentile(ttsSamples, 50), p95: percentile(ttsSamples, 95) }
        : 'BLOCKED_MISSING_SARVAM_API_KEY',
      deterministicCoreE2e: {
        p50: percentile(totalDeterministicSamples, 50),
        p95: percentile(totalDeterministicSamples, 95),
      },
      liveVadEndToFirstTtsByte: liveVadE2eSamples.length
        ? { p50: percentile(liveVadE2eSamples, 50), p95: percentile(liveVadE2eSamples, 95) }
        : 'BLOCKED_NOT_RUN_OR_MISSING_KEY',
    },
    targetBudgets: {
      voiceTurnFirstAudioTargetP50Ms: 1200,
      voiceTurnFirstAudioKillBarMs: 2500,
      note: 'True VAD-end-to-first-TTS-byte kill bar (<2500 ms) requires live SARVAM_API_KEY via --live-vad.',
    },
  };

  const outDir = path.join(BENCHMARK_DIR, 'results');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'latency-latest.json');
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2));

  console.log('\nAUreka Stage Latency Report');
  console.log('===========================');
  console.log(`Mode              : ${result.modeLabel} | Trials: ${TRIALS}`);
  console.log(`Cloud Voice Status: ${result.cloudStageStatus}`);
  console.log(`8kHz G.711 degrade        : p50=${result.stagesMs.codecDegrade8kG711.p50} ms, p95=${result.stagesMs.codecDegrade8kG711.p95} ms`);
  console.log(`NLU proposer (text)       : p50=${result.stagesMs.nlu.p50} ms, p95=${result.stagesMs.nlu.p95} ms`);
  console.log(`Gateway (in-memory policy): p50=${result.stagesMs.gatewayInMemoryPolicyOnly.p50} ms, p95=${result.stagesMs.gatewayInMemoryPolicyOnly.p95} ms`);
  console.log(`Audit SQLite sync INSERTs : p50=${result.stagesMs.auditSqliteSyncPersist.p50} ms, p95=${result.stagesMs.auditSqliteSyncPersist.p95} ms`);
  console.log(`Audit Anchor HMAC append  : p50=${result.stagesMs.auditAnchorHmacAppend.p50} ms, p95=${result.stagesMs.auditAnchorHmacAppend.p95} ms`);
  console.log(`Gateway+Audit Total       : p50=${result.stagesMs.gatewayTotalIncludingAuditIo.p50} ms, p95=${result.stagesMs.gatewayTotalIncludingAuditIo.p95} ms`);
  console.log(`Turn-2 OTP Bank SQLite    : p50=${result.stagesMs.turn2OtpVerifiedBankRead.p50} ms, p95=${result.stagesMs.turn2OtpVerifiedBankRead.p95} ms`);
  console.log(`Deterministic text core   : p50=${result.stagesMs.deterministicCoreE2e.p50} ms (NOT voice E2E — excludes VAD, live ASR & TTS!)`);
  console.log(`Live VAD-end -> TTS byte  : ${typeof result.stagesMs.liveVadEndToFirstTtsByte === 'string' ? result.stagesMs.liveVadEndToFirstTtsByte : `p50=${result.stagesMs.liveVadEndToFirstTtsByte.p50} ms`}`);
  console.log(`Saved: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
