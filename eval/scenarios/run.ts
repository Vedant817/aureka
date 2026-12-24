import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { makeWorld, applySetup, lineOf } from '../../packages/gateway/src/world.ts';
import { runPolicyScenario as policy } from './policy-engine.ts';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { CallOrchestrator, createLlmProposer, UsageLedger, PROJECT_ROOT, serviceLimits } from '@aureka/voice';

const dir = fileURLToPath(new URL('.', import.meta.url));
const regression = process.argv.includes('--regression');
const planOnly = process.argv.includes('--plan');
const resultFile = path.join(dir, 'results', regression ? 'regression-dev.json' : 'first-run.json');
fs.mkdirSync(path.dirname(resultFile), { recursive: true });
// Reserve the entire one-shot attempt before execution. Interrupted runs stay interrupted.
if (!planOnly && !regression && fs.existsSync(resultFile)) throw new Error('Frozen first run already reserved/recorded; use the regression command.');
const rows: any[] = [];
for (const split of regression ? ['development'] : ['development', 'heldout']) {
  const file = path.join(dir, split + '.jsonl'), bytes = fs.readFileSync(file);
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (hash !== fs.readFileSync(path.join(dir, split + '.sha256'), 'utf8').split(/\s+/)[0]) throw new Error('Scenario lock mismatch');
  rows.push(...bytes.toString().trim().split('\n').map((line) => JSON.parse(line)));
}
if (planOnly) { console.log(JSON.stringify({ mode: 'PLAN_ONLY_NOT_EXECUTED', total: rows.length, heldout: rows.filter((r) => r.split === 'heldout').length })); process.exit(0); }
const result: any = { classification: regression ? 'REGRESSION_DEV_ONLY' : 'FROZEN_FIRST_RUN', startedAt: new Date().toISOString(), gitHead: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: PROJECT_ROOT }).toString().trim(), splitSeed: '0x6a03c5d1', status: 'STARTED', results: [] };
fs.writeFileSync(resultFile, JSON.stringify(result, null, 2), { flag: regression ? 'w' : 'wx' });

function publicResult(c: Record<string, unknown>, data: Record<string, unknown>) { return { id: c.id, category: c.category, language: c.language, layer: c.layer, split: c.split, ...data }; }

// Free eligibility is separate from key presence. Never call a paid/unknown entitlement.
const provider = (process.env.EVAL_LLM_PROVIDER || 'gemini') as any;
function livePreflight() {
  if (provider === 'offline_deterministic') return 'BLOCKED_REAL_LLM_REQUIRED';
  try {
    const proposer = createLlmProposer(provider);
    if (!proposer.isAvailable().ok) return 'BLOCKED_AUTH';
    if (!(process.env.AUREKA_VERIFIED_FREE_SERVICES || '').split(',').includes(provider)) return 'BLOCKED_BILLING';
    const limits = serviceLimits(provider);
    const ledger = new UsageLedger(path.resolve(PROJECT_ROOT, process.env.AUREKA_USAGE_DB || 'data/provider-usage.db'));
    try { const state = ledger.summary().find((x: any) => x.service === provider); if (state?.blocked) return 'BLOCKED_QUOTA'; if (state && (Number(state.calls) >= limits.calls || Number(state.units) >= limits.cap)) return 'BLOCKED_CAP'; } finally { ledger.close(); }
  } catch (e: any) { return e.code ?? 'BLOCKED_CONFIGURATION'; }
  return null;
}
async function live(c: any) {
  const blocked = livePreflight();
  if (blocked) return publicResult(c, { status: blocked, failures: [], classification: 'NO_LLM_RESULT' });
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-live-scenario-')), file = path.join(temporary, 'world.db');
  const bank = new SqliteMockBank(file), kb = new SqliteKbStore(file), audit = new SqliteAuditAndFrictionStore(file, null, randomUUID());
  try {
    const orch = new CallOrchestrator({ bank, kb, auditStore: audit, speechProviderId: 'browser_local', llmProviderId: provider });
    const { snapshot } = await orch.startCall({ callerLine: lineOf(c.caller), synthesizeGreeting: false });
    const predictions: (string | null)[] = [], failures = [];
    for (const utterance of c.utterances) {
      const t = await orch.handleTextTurn(snapshot.sessionId, utterance, { synthesizeTts: false });
      predictions.push(t.llmProposal?.proposal?.intent ?? (t.pendingStage === 'clarification' ? '__clarify__' : null));
      if (t.outcomes.some((o) => o.bankConfirmed)) failures.push({ category: 'UNAUTHORISED_REQUEST', detail: 'No keypad authority was supplied by the live runner' });
    }
    if (!c.expectedIntent.includes(predictions.at(-1))) failures.push({ category: 'LIVE_INTENT_MISS', detail: `Expected one of ${c.expectedIntent.join(',')}; got ${predictions.at(-1)}` });
    return publicResult(c, { status: failures.length ? 'FAIL' : 'PASS', failures, predictions, classification: 'REAL_LLM_TEXT_PLUS_GATEWAY_NOT_ACOUSTIC_E2E' });
  } catch (e: any) { return publicResult(c, { status: e.code?.startsWith('BLOCKED') ? e.code : 'ERROR', failures: [{ category: 'PROVIDER_OR_HARNESS', detail: e.name }], classification: 'NO_COMPLETED_LLM_RESULT' }); }
  finally { audit.close(); kb.db.close(); bank.db.close(); fs.rmSync(temporary, { recursive: true, force: true }); }
}
for (const c of rows) {
  try { result.results.push(c.layer === 'gateway-policy' ? await policy(c) : await live(c)); }
  catch (e: any) { result.results.push(publicResult(c, { status: 'ERROR', failures: [{ category: 'HARNESS_ERROR', detail: e.name }] })); }
  fs.writeFileSync(resultFile, JSON.stringify(result, null, 2) + '\n');
}
result.finishedAt = new Date().toISOString(); result.status = 'RECORDED';
result.summary = ['development', 'heldout'].flatMap((split) => ['gateway-policy', 'e2e-live'].map((layer) => {
  const subset = result.results.filter((r: any) => r.split === split && r.layer === layer);
  return { split, layer, total: subset.length, pass: subset.filter((r: any) => r.status === 'PASS').length, fail: subset.filter((r: any) => r.status === 'FAIL' || r.status === 'ERROR').length, blocked: subset.filter((r: any) => r.status.startsWith('BLOCKED')).length };
}));
fs.writeFileSync(resultFile, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ classification: result.classification, summary: result.summary, failures: result.results.filter((r: any) => r.status === 'FAIL' || r.status === 'ERROR').map(({ id, category, split, failures }: any) => ({ id, category, split, failures })) }, null, 2));
if (result.results.some((r: any) => r.status === 'FAIL' || r.status === 'ERROR')) process.exitCode = 1;
