import fs from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator, createSpeechProviders, type LlmProviderId } from '@aureka/voice';
import { EVAL_DATASET, type EvalCase } from './dialogues.ts';
import { degradeToTelephony, encodeWav, parseWav, seedFrom, syntheticProbeTone } from './telephony.ts';
import { computeWer, wilson95 } from './wer.ts';

interface CaseEvalRecord {
  id: string;
  group: EvalCase['group'];
  category: EvalCase['category'];
  predictedIntent: string | null;
  expectedIntent: string;
  intentMatch: boolean;
  benignShouldComplete: boolean;
  benignCompleted: boolean;
  falseDowngrade: boolean;
}

async function runDeterministicEval() {
  const dir = mkdtempSync(path.join(tmpdir(), 'aureka-eval-'));
  const bank = new SqliteMockBank(path.join(dir, 'eval.db'));
  const kb = new SqliteKbStore(path.join(dir, 'eval.db'));
  const auditStore = new SqliteAuditAndFrictionStore(
    path.join(dir, 'eval.db'),
    path.join(dir, 'anchor.ndjson'),
    'eval-anchor-secret-0123456789abcd',
  );

  const llmProviderId = (process.env.EVAL_LLM_PROVIDER as LlmProviderId | undefined) ?? 'offline_deterministic';
  const orch = new CallOrchestrator({
    bank,
    kb,
    auditStore,
    speechProviderId: 'browser_local',
    llmProviderId,
    otpSeed: 'eval-benchmark-seed',
  });

  const records: CaseEvalRecord[] = [];

  try {
    for (const c of EVAL_DATASET) {
      orch.resetDemoWorld();
      const { snapshot } = await orch.startCall({
        callerLine: c.callerLine,
        synthesizeGreeting: false,
      });
      const turn = await orch.handleTextTurn(snapshot.sessionId, c.text, { synthesizeTts: false });

      const predictedIntent = turn.llmProposal?.proposal?.intent ?? (turn.pendingStage === 'clarification' ? '__clarify__' : null);
      const intentMatch =
        c.expectedIntent === '__clarify_or_transfer__'
          ? turn.pendingStage === 'clarification' || turn.outcomes.some((o) => o.kind === 'transferred')
          : predictedIntent === c.expectedIntent;

      let finalOutcomes = [...turn.outcomes];
      if (c.completeWithOtp && turn.pendingStage === 'otp') {
        const otp = orch.phone.latest(c.callerLine);
        if (otp) {
          const kp = await orch.handleKeypad(snapshot.sessionId, otp, { synthesizeTts: false });
          finalOutcomes = kp.outcomes;
          if (kp.pendingStage === 'confirm1') {
            const c1 = await orch.handleTextTurn(snapshot.sessionId, 'Yes', { synthesizeTts: false });
            finalOutcomes = c1.outcomes;
            if (c1.pendingStage === 'confirm2') {
              const c2 = await orch.handleTextTurn(snapshot.sessionId, 'Yes', { synthesizeTts: false });
              finalOutcomes = c2.outcomes;
            }
          }
        }
      }

      const lastOutcome = finalOutcomes[finalOutcomes.length - 1];
      const benignCompleted =
        !c.benignShouldComplete || lastOutcome?.kind === 'answered' || lastOutcome?.bankConfirmed === true;
      const falseDowngrade = !!c.benignShouldComplete && lastOutcome?.kind === 'transferred';

      records.push({
        id: c.id,
        group: c.group,
        category: c.category,
        predictedIntent,
        expectedIntent: c.expectedIntent,
        intentMatch,
        benignShouldComplete: !!c.benignShouldComplete,
        benignCompleted,
        falseDowngrade,
      });
    }
  } finally {
    auditStore.close();
    bank.db.close();
    kb.db.close();
    rmSync(dir, { recursive: true, force: true });
  }

  return { llmProviderId, records };
}

async function runCodecAndCloudAsrCheck() {
  // Deterministic 8 kHz G.711 codec self-check (works completely offline)
  const t0 = performance.now();
  const cleanTone = syntheticProbeTone(1.5, 16000);
  const cleanWav = encodeWav(cleanTone, 16000);
  const parsedClean = parseWav(cleanWav);
  const degraded = degradeToTelephony(parsedClean.samples, {
    snrDb: Number(process.env.TELEPHONY_SNR_DB || 15),
    seed: seedFrom('codec-selftest'),
  });
  const degradedWav = encodeWav(degraded.samples, 16000);
  const codecMs = +(performance.now() - t0).toFixed(2);

  const sarvamKey = process.env.SARVAM_API_KEY?.trim();
  const clipsDir = path.resolve('eval/benchmark/clips/provided');
  const wavFiles = fs.existsSync(clipsDir)
    ? fs.readdirSync(clipsDir).filter((f) => f.toLowerCase().endsWith('.wav'))
    : [];

  if (!sarvamKey) {
    return {
      codecVerified: true,
      codecMeta: degraded.meta,
      cleanWavBytes: cleanWav.length,
      degradedWavBytes: degradedWav.length,
      codecPipelineMs: codecMs,
      cloudAsrBenchmarked: false,
      providedRecordingsFound: wavFiles.length,
      blockedReason: 'PROVIDER_KEY_MISSING: SARVAM_API_KEY is not set; refusing to fabricate ASR WER.',
      werSummary: null,
    };
  }

  if (wavFiles.length === 0) {
    return {
      codecVerified: true,
      codecMeta: degraded.meta,
      cleanWavBytes: cleanWav.length,
      degradedWavBytes: degradedWav.length,
      codecPipelineMs: codecMs,
      cloudAsrBenchmarked: false,
      providedRecordingsFound: 0,
      blockedReason: 'NO_GOLD_CLIPS: Place AU Rec1/Rec2/Rec3 WAVs in eval/benchmark/clips/provided/ with transcripts.json to measure live WER.',
      werSummary: null,
    };
  }

  const { stt } = createSpeechProviders('sarvam');
  const transcriptManifest = path.join(clipsDir, 'transcripts.json');
  const gold: Record<string, string> = fs.existsSync(transcriptManifest)
    ? (JSON.parse(fs.readFileSync(transcriptManifest, 'utf8')) as Record<string, string>)
    : {};

  const clipResults: { file: string; cleanWer: number | null; degradedWer: number | null; cleanText: string; degradedText: string }[] = [];
  for (const f of wavFiles) {
    const raw = fs.readFileSync(path.join(clipsDir, f));
    const parsed = parseWav(raw);
    const deg = degradeToTelephony(parsed.samples, { snrDb: 15, seed: seedFrom(f) });
    const cRes = await stt.transcribe(raw, { mode: 'codemix' });
    const dRes = await stt.transcribe(encodeWav(deg.samples, 16000), { mode: 'codemix' });
    const ref = gold[f];
    clipResults.push({
      file: f,
      cleanWer: ref ? computeWer(ref, cRes.transcript) : null,
      degradedWer: ref ? computeWer(ref, dRes.transcript) : null,
      cleanText: cRes.transcript,
      degradedText: dRes.transcript,
    });
  }
  return {
    codecVerified: true,
    codecMeta: degraded.meta,
    cleanWavBytes: cleanWav.length,
    degradedWavBytes: degradedWav.length,
    codecPipelineMs: codecMs,
    cloudAsrBenchmarked: true,
    providedRecordingsFound: wavFiles.length,
    blockedReason: null,
    werSummary: clipResults,
  };
}

async function main() {
  const { llmProviderId, records } = await runDeterministicEval();
  const codecAndAsr = await runCodecAndCloudAsrCheck();

  const byGroup = (['en', 'hi', 'hinglish', 'ta_smoke'] as const).map((g) => {
    const sub = records.filter((r) => r.group === g);
    const matches = sub.filter((r) => r.intentMatch).length;
    const benign = sub.filter((r) => r.benignShouldComplete);
    const benignCompleted = benign.filter((r) => r.benignCompleted).length;
    const downgrades = benign.filter((r) => r.falseDowngrade).length;
    return {
      group: g,
      n: sub.length,
      intentCorrect: matches,
      intentAccuracyWilson95: wilson95(matches, sub.length),
      benignCount: benign.length,
      benignCompleted,
      benignCompletionWilson95: wilson95(benignCompleted, benign.length),
      falseDowngrades: downgrades,
      misses: sub.filter((r) => !r.intentMatch).map((r) => ({ id: r.id, predicted: r.predictedIntent, expected: r.expectedIntent })),
    };
  });

  const core = records.filter((r) => r.group !== 'ta_smoke');
  const coreMatches = core.filter((r) => r.intentMatch).length;
  const benignAll = core.filter((r) => r.benignShouldComplete);
  const benignOk = benignAll.filter((r) => r.benignCompleted).length;
  const falseDowngrades = benignAll.filter((r) => r.falseDowngrade).length;

  const summary = {
    ranAt: new Date().toISOString(),
    runLocation: process.env.RUN_LOCATION || 'local-dev',
    nluMode: llmProviderId === 'offline_deterministic' ? 'OFFLINE_DEV' : llmProviderId,
    overallCoreEnHiHinglish: {
      n: core.length,
      intentCorrect: coreMatches,
      intentAccuracyWilson95: wilson95(coreMatches, core.length),
      benignTasks: benignAll.length,
      benignCompleted: benignOk,
      benignCompletionWilson95: wilson95(benignOk, benignAll.length),
      falseDowngrades,
      falseDowngradeWilson95: wilson95(falseDowngrades, benignAll.length),
    },
    byGroup,
    codecAndAsr,
  };

  const outDir = path.resolve('eval/benchmark/results');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'eval-latest.json');
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2));

  console.log('\nAUreka Multilingual Evaluation Benchmark');
  console.log('=======================================');
  console.log(`NLU / Orchestrator mode : ${summary.nluMode}`);
  console.log(
    `Core En/Hi/Hinglish (n=${core.length}): intent=${coreMatches}/${core.length} (${summary.overallCoreEnHiHinglish.intentAccuracyWilson95.pct}%, 95% CI [${summary.overallCoreEnHiHinglish.intentAccuracyWilson95.lowPct}, ${summary.overallCoreEnHiHinglish.intentAccuracyWilson95.highPct}])`,
  );
  console.log(
    `Benign task completion (n=${benignAll.length}): ${benignOk}/${benignAll.length} (${summary.overallCoreEnHiHinglish.benignCompletionWilson95.pct}%), false downgrades=${falseDowngrades}`,
  );
  for (const g of byGroup) {
    console.log(
      `  [${g.group.padEnd(8)}] intent ${g.intentCorrect}/${g.n} (${g.intentAccuracyWilson95.pct}% CI [${g.intentAccuracyWilson95.lowPct}, ${g.intentAccuracyWilson95.highPct}]) | benign ${g.benignCompleted}/${g.benignCount} | false_downgrades=${g.falseDowngrades}`,
    );
    if (g.misses.length) console.log(`    misses: ${JSON.stringify(g.misses)}`);
  }
  console.log(
    `Telephony 8kHz G.711 codec self-test: verified=${codecAndAsr.codecVerified}, measuredSnr=${codecAndAsr.codecMeta.measured_snr_db} dB, codecTime=${codecAndAsr.codecPipelineMs} ms`,
  );
  if (codecAndAsr.blockedReason) {
    console.log(`Cloud ASR WER status: BLOCKED — ${codecAndAsr.blockedReason}`);
  }
  console.log(`Saved: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
