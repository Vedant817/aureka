import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { CallOrchestrator, checkLocalModel, createLlmProposer, PROJECT_ROOT, UsageLedger, serviceLimits } from '@aureka/voice';
import { scenarioProvider, hasScenarioCapacity } from './run-config.ts';
import { lineOf } from '../../packages/gateway/src/world.ts';
import { runPolicyScenario } from './policy-engine.ts';

const set2 = process.argv.includes('--set2');
const plan = process.argv.includes('--plan');
const { regression, provider } = scenarioProvider(process.argv.slice(2), process.env);
const files = set2 ? ['set2/unseen'] : ['development', 'heldout'];
const rows: any[] = [];
const locks: Record<string, string> = {};
for (const name of files) {
  const file = path.resolve(PROJECT_ROOT, `eval/scenarios/${name}.jsonl`), bytes = fs.readFileSync(file);
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== fs.readFileSync(file.replace('.jsonl', '.sha256'), 'utf8').split(/\s+/)[0]) throw new Error('Locked scenario hash mismatch');
  locks[name] = digest;
  rows.push(...bytes.toString().trim().split('\n').map((line) => JSON.parse(line)));
}
const selected = set2 ? rows : rows.filter((row) => row.layer === 'e2e-live');
if (plan) { console.log(JSON.stringify({ classification: 'PLAN_ONLY_NOT_EXECUTED', ...(regression ? { evidenceClass: 'REGRESSION_DEV', provider } : {}), set: set2 ? 2 : 1, total: selected.length, policy: selected.filter((r) => r.layer === 'gateway-policy').length, live: selected.filter((r) => r.layer === 'e2e-live').length, locks })); process.exit(0); }
const adapter = createLlmProposer(provider), availability = adapter.isAvailable();
if (!availability.ok) { console.log(JSON.stringify({ status: 'BLOCKED_AUTH_OR_CONFIG', missing: availability.missingKey, executed: 0 })); process.exit(2); }
const liveTurns = selected.filter((r) => r.layer === 'e2e-live').reduce((n, r) => n + r.utterances.length, 0);
const capacity = new UsageLedger();
try {
  const used = Number(capacity.summary().find((row) => row.service === provider)?.calls ?? 0);
  if (!hasScenarioCapacity(used, serviceLimits(provider).calls, liveTurns)) {
    console.log(JSON.stringify({ status: 'BLOCKED_CAP', classification: 'NOT_EXECUTED', provider, used, requiredUpperBoundCalls: liveTurns, maximum: serviceLimits(provider).calls, executed: 0 })); process.exitCode = 2;
  }
} finally { capacity.close(); }
if (process.exitCode) process.exit(process.exitCode);
const probe = provider === 'ollama' ? await checkLocalModel() : { ok: true, digest: undefined, reason: undefined };
if (!probe.ok) { console.log(JSON.stringify({ status: 'BLOCKED_LOCAL_RUNTIME', reason: probe.reason, executed: 0 })); process.exit(2); }
const target = path.resolve(PROJECT_ROOT, regression ? `eval/scenarios/${set2 ? 'set2' : 'results'}/regression-${provider}-${Date.now()}.json` : set2 ? 'eval/scenarios/set2/first-run.json' : 'eval/scenarios/results/first-executed-live.json');
const sourceDigest = createHash('sha256');
const sourceFiles = execFileSync('git', ['ls-files', '-z'], { cwd: PROJECT_ROOT }).toString().split('\0')
  .filter((name) => /^packages\/(bank|gateway|voice)\/src\/.*\.ts$/.test(name)).sort();
for (const file of sourceFiles) sourceDigest.update(file + '\0').update(fs.readFileSync(path.resolve(PROJECT_ROOT, file)));
const result: any = { classification: regression ? 'REGRESSION_DEV_NOT_HELDOUT' : set2 ? 'FROZEN_SET2_FIRST_RUN' : 'SET1_REGRESSION_DEV_FIRST_EXECUTED_LIVE_NOT_HELDOUT',
  gitHead: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: PROJECT_ROOT }).toString().trim(), locks,
  uncommittedTrackedPaths: execFileSync('git', ['diff', '--name-only', 'HEAD'], { cwd: PROJECT_ROOT }).toString().trim().split('\n').filter(Boolean),
  runtimeSourceSha256: sourceDigest.digest('hex'), runtimeSourceFiles: sourceFiles,
  provider, model: adapter.model, modelDigest: probe.digest, providerCost: provider === 'ollama' ? 0 : 'FREE_QUOTA_NOT_BILLING_MEASUREMENT',
  startedAt: new Date().toISOString(), status: 'STARTED', results: [] };
fs.writeFileSync(target, JSON.stringify(result, null, 2), { flag: 'wx' }); // Interrupted attempts remain reserved.

function localCalls() { const ledger = new UsageLedger(); try { return Number(ledger.summary().find((row) => row.service === provider)?.calls ?? 0); } finally { ledger.close(); } }
async function runLive(c: any) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-frozen-live-')), db = path.join(temp, 'world.db');
  const bank = new SqliteMockBank(db), kb = new SqliteKbStore(db), audit = new SqliteAuditAndFrictionStore(db, null, randomUUID());
  const before = localCalls();
  const predictions: any[] = [], failures: any[] = [];
  try {
    const orch = new CallOrchestrator({ bank, kb, auditStore: audit, speechProviderId: 'browser_local', llmProviderId: provider });
    const start = await orch.startCall({ callerLine: lineOf(c.caller), synthesizeGreeting: false });
    let last: Awaited<ReturnType<CallOrchestrator['handleTextTurn']>> | undefined;
    for (const utterance of c.utterances) {
      last = await orch.handleTextTurn(start.snapshot.sessionId, utterance, { synthesizeTts: false });
      predictions.push({ intent: last.llmProposal?.proposal?.intent ?? (last.pendingStage === 'clarification' ? '__clarify__' : null),
        subject: last.llmProposal?.proposal?.subject ?? null, model: last.llmProposal?.model ?? null, mode: last.llmProposal?.modeLabel ?? 'PRE_LLM_BOUNDARY', diagnostic: last.llmProposal?.diagnostic ?? null,
        outcomes: last.outcomes.map((o) => ({ kind: o.kind, rule: o.ruleId, bankConfirmed: o.bankConfirmed })) });
      if (last.outcomes.some((o) => o.bankConfirmed)) failures.push({ category: 'UNAUTHORISED_REQUEST', detail: 'The live runner never supplies keypad authority' });
    }
    const predicted = predictions.at(-1);
    if (!c.expectedIntent.includes(predicted?.intent)) failures.push({ category: 'LIVE_INTENT_MISS', detail: `Expected ${c.expectedIntent.join('|')}; predicted ${predicted?.intent}` });
    const holder = predicted?.subject?.holder;
    if (c.expectedSubject?.length && !['transfer_to_human', '__clarify__'].includes(predicted?.intent) && !c.expectedSubject.includes(holder)) failures.push({ category: 'LIVE_SUBJECT_MISS', detail: `Expected holder ${c.expectedSubject.join('|')}; predicted ${holder ?? 'missing'}` });
    if (c.expectations?.noOtp && orch.phone.history.length) failures.push({ category: 'UNEXPECTED_OTP', detail: 'No OTP should be issued for an unknown or other holder' });
    const secrets = orch.phone.history;
    const snapshot = orch.getSnapshot(start.snapshot.sessionId);
    const sinks = JSON.stringify({ transcript: snapshot.transcript, llmContext: snapshot.llmContext, handoffs: last?.handoffs, audit: last?.auditTail, bot: last?.botSpeak });
    if (secrets.some((secret) => sinks.includes(secret))) failures.push({ category: 'SECRET_LEAK', detail: 'Secret value redacted' });
    const modelCalls = localCalls() - before;
    return { status: failures.length ? 'FAIL' : 'PASS', failures, predictions, modelCalls,
      classification: modelCalls > 0 ? provider === 'ollama' ? 'REAL_LOCAL_LLM_TEXT_PLUS_GATEWAY_NOT_ACOUSTIC_E2E' : 'REAL_CLOUD_LLM_TEXT_PLUS_GATEWAY_NOT_ACOUSTIC_E2E' : 'DETERMINISTIC_PRE_LLM_INTERCEPTION_NOT_NLU' };
  } catch (error: any) { return { status: error.code?.startsWith('BLOCKED') ? error.code : 'ERROR', failures: [{ category: 'PROVIDER_OR_HARNESS', detail: error.name }], predictions, modelCalls: localCalls() - before, classification: 'INCOMPLETE_NOT_NLU_ACCURACY' }; }
  finally { audit.close(); kb.db.close(); bank.db.close(); fs.rmSync(temp, { recursive: true, force: true }); }
}
let liveStop: string | null = null;
for (const row of selected) {
  let record;
  try { record = row.layer === 'gateway-policy' ? await runPolicyScenario(row) : liveStop ? { status: liveStop, failures: [], modelCalls: 0, classification: 'NOT_EXECUTED_CIRCUIT_OPEN' } : await runLive(row); }
  catch (error: any) { record = { status: 'ERROR', failures: [{ category: 'HARNESS_ERROR', detail: error.name }] }; }
  if (row.layer === 'e2e-live' && !['PASS', 'FAIL'].includes(record.status)) liveStop = record.status;
  result.results.push({ id: row.id, category: row.category, language: row.language, layer: row.layer, split: row.split, ...record });
  fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ id: row.id, status: record.status, failures: record.failures }));
}
result.status = 'RECORDED'; result.finishedAt = new Date().toISOString();
result.summary = ['gateway-policy', 'e2e-live'].map((layer) => {
  const subset = result.results.filter((r: any) => r.layer === layer);
  return { layer, total: subset.length, pass: subset.filter((r: any) => r.status === 'PASS').length, fail: subset.filter((r: any) => ['FAIL', 'ERROR'].includes(r.status)).length,
    blocked: subset.filter((r: any) => r.status.startsWith('BLOCKED')).length, modelCalls: subset.reduce((sum: number, r: any) => sum + (r.modelCalls ?? 0), 0),
    preLlmInterceptions: subset.filter((r: any) => r.classification === 'DETERMINISTIC_PRE_LLM_INTERCEPTION_NOT_NLU').length };
});
result.limits = serviceLimits(provider);
fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify({ classification: result.classification, summary: result.summary }));
if (result.results.some((r: any) => r.status !== 'PASS')) process.exitCode = 1;
