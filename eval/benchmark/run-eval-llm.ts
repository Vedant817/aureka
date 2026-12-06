import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLlmProposer, checkLocalModel, type LlmProviderId } from '@aureka/voice';
import { INDEPENDENT_UNSEEN_SPLIT, LEXICON_SMOKE_SUITE } from './dialogues.ts';
import { printSuiteSummary, runEvalSuite, summarizeSuite } from './run-eval.ts';

const BENCHMARK_DIR = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = path.resolve(process.argv.find((a) => a.startsWith('--output-dir='))?.slice(13) ?? path.join(BENCHMARK_DIR, 'results'));

const CLOUD_PROVIDER_CANDIDATES: { id: Exclude<LlmProviderId, 'offline_deterministic'>; envVar: string }[] = [
  { id: 'groq', envVar: 'GROQ_API_KEY' },
  { id: 'ollama', envVar: 'LOCAL_OLLAMA_REQUIRED_NO_KEY' },
  { id: 'sarvam', envVar: 'SARVAM_API_KEY' },
  { id: 'gemini', envVar: 'GEMINI_API_KEY' },
  { id: 'anthropic', envVar: 'ANTHROPIC_API_KEY' },
  { id: 'openai_compatible', envVar: 'OPENAI_API_KEY' },
];

function resolveConfiguredProvider(): { id: Exclude<LlmProviderId, 'offline_deterministic'> | null; reason?: string } {
  const providerFlag = process.argv.find((a) => a.startsWith('--provider='))?.slice('--provider='.length);
  const requested = (providerFlag ?? process.env.EVAL_LLM_PROVIDER ?? process.env.LLM_PROVIDER)?.trim() as LlmProviderId | undefined;

  if (requested) {
    if (requested === 'offline_deterministic') {
      return {
        id: null,
        reason: 'eval:llm evaluates a real local or cloud LLM only; offline_deterministic is excluded.',
      };
    }
    const known = CLOUD_PROVIDER_CANDIDATES.find((c) => c.id === requested);
    if (!known) {
      return {
        id: null,
        reason: `Unknown LLM provider "${requested}". Expected one of: ${CLOUD_PROVIDER_CANDIDATES.map((c) => c.id).join(', ')}.`,
      };
    }
    return { id: requested };
  }

  return {
    id: null,
    reason: 'Select --provider=ollama after starting the local qwen3:4b model. Legacy cloud keys are never auto-selected.',
  };
}

async function main() {
  const requireLive = process.argv.includes('--require-live');
  const outDir = OUTPUT_DIR;
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'eval-llm-latest.json');

  const resolved = resolveConfiguredProvider();
  if (resolved.id === 'ollama') {
    const local = await checkLocalModel();
    if (!local.ok) { resolved.reason = local.reason; resolved.id = null; }
  }
  const proposer = resolved.id ? createLlmProposer(resolved.id) : null;
  const avail = proposer ? proposer.isAvailable() : { ok: false, missingKey: undefined };

  if (!resolved.id || !proposer || !avail.ok) {
    const blockedPayload = {
      status: 'BLOCKED',
      ranAt: new Date().toISOString(),
      configuredProvider: resolved.id,
      model: proposer?.model ?? null,
      missingKey: avail.missingKey ?? null,
      acceptedEnvVars: CLOUD_PROVIDER_CANDIDATES.map((c) => c.envVar),
      smokeSuiteCount: LEXICON_SMOKE_SUITE.length,
      unseenSplitCount: INDEPENDENT_UNSEEN_SPLIT.length,
      reason:
        resolved.reason ??
        `Missing required API key ${avail.missingKey ?? 'UNKNOWN'} for configured provider ${resolved.id}.`,
      note: 'Printed BLOCKED honestly with zero mock/offline LLM fallback.',
    };
    fs.writeFileSync(outPath, JSON.stringify(blockedPayload, null, 2));
    console.log('\nAUreka Real LLM Evaluation (`npm run eval:llm`)');
    console.log('===============================================');
    console.log(`STATUS: BLOCKED — ${blockedPayload.reason}`);
    console.log(
      `Pending suites: ${LEXICON_SMOKE_SUITE.length} smoke utterances + ${INDEPENDENT_UNSEEN_SPLIT.length} unseen utterances.`,
    );
    console.log(
      `Set one of ${CLOUD_PROVIDER_CANDIDATES.map((c) => `${c.envVar} (provider=${c.id})`).join(', ')} and re-run \`npm run eval:llm\`.`,
    );
    console.log(`Saved: ${outPath}`);
    if (requireLive) process.exitCode = 2;
    return;
  }

  console.log(`\nAUreka Real LLM Evaluation (\`npm run eval:llm\`) — provider=${resolved.id}, model=${proposer.model}`);
  console.log('==============================================================================================');

  const smokeRun = await runEvalSuite(LEXICON_SMOKE_SUITE, resolved.id);
  const unseenRun = await runEvalSuite(INDEPENDENT_UNSEEN_SPLIT, resolved.id);

  const smokeSummary = summarizeSuite(
    '58 smoke utterances (real LLM proposer)',
    'SMOKE_TEST_ONLY',
    proposer.modeLabel,
    smokeRun.records,
  );
  const unseenSummary = summarizeSuite(
    '25 previously unseen utterances (now exposed regression/dev)',
    'REGRESSION_DEV',
    proposer.modeLabel,
    unseenRun.records,
  );

  const result = {
    status: 'COMPLETED',
    ranAt: new Date().toISOString(),
    provider: resolved.id,
    model: proposer.model,
    modeLabel: proposer.modeLabel,
    smokeSuite: smokeSummary,
    unseenSplit: unseenSummary,
  };
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2));

  printSuiteSummary(`1) Smoke Suite (n=${LEXICON_SMOKE_SUITE.length}, real LLM: ${proposer.model})`, smokeSummary);
  printSuiteSummary(`2) Exposed regression/dev split (n=${INDEPENDENT_UNSEEN_SPLIT.length}, real LLM: ${proposer.model})`, unseenSummary);
  console.log(`\nSaved: ${outPath}`);
}

main().catch((err) => {
  // Provider response bodies may contain identifiers; persist only the error class and HTTP status.
  const httpStatus = String(err?.message ?? '').match(/HTTP\s+(\d{3})/)?.[1] ?? null;
  const failure = {
    status: err?.code === 'BLOCKED_QUOTA' ? 'BLOCKED_QUOTA' : err?.code === 'BLOCKED_BILLING' || err?.code === 'BLOCKED_CAP' ? err.code : 'FAILED', ranAt: new Date().toISOString(),
    configuredProvider: resolveConfiguredProvider().id,
    errorClass: err?.name ?? 'Error', httpStatus,
    reason: 'Real provider evaluation did not complete; no accuracy result is available. No offline fallback was used.',
  };
  const outDir = OUTPUT_DIR;
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'eval-llm-latest.json'), JSON.stringify(failure, null, 2));
  console.error(`STATUS: FAILED — provider=${failure.configuredProvider}, HTTP=${httpStatus ?? 'unavailable'}. ${failure.reason}`);
  process.exitCode = 1;
});
