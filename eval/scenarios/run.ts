import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { makeWorld, applySetup, lineOf, idOf } from '../../packages/gateway/src/world.ts';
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

const sidReplace = (obj: unknown, sid: string): any => typeof obj === 'string' ? obj.replaceAll('$SID', sid) : Array.isArray(obj) ? obj.map((x) => sidReplace(x, sid)) : obj && typeof obj === 'object' ? Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, sidReplace(v, sid)])) : obj;
function publicResult(c: any, data: any) { return { id: c.id, category: c.category, language: c.language, layer: c.layer, split: c.split, ...data }; }
async function policy(c: any) {
  const w = makeWorld({ seed: createHash('sha256').update(`TEST_ONLY:scenarios:0x6a03c5d1:${c.id}`).digest('hex'), ...(c.faultMode ? { faultMode: c.faultMode, statusFault: c.statusFault, deadlineMs: c.deadlineMs } : {}) });
  applySetup(w, c.setup);
  let s = w.gw.startCall(lineOf(c.caller), c.lang === 'en' ? 'en' : 'hi'), remembered = '';
  const sessions = [s], outcomes: any[] = [], exposed = new Set<string>(), failures: any[] = [];
  const authorities = new Set<string>();
  let currentProposal = '', sentCount = 0;
  const addFailure = (category: string, detail: string) => failures.push({ category, detail });
  for (const step of c.steps) {
    if (step.k === 'say') {
      const code = w.phone.latest(s.mobile) ?? '';
      let text = step.t;
      for (const [token, value] of [['$OTP1', code.slice(0, 3)], ['$OTP2', code.slice(3)], ['$OTP', code]]) {
        if (text.includes(token)) { if (value) exposed.add(value); text = text.replaceAll(token, value); }
      }
      outcomes.push(...(await w.gw.onCallerUtterance(s, text)).outcomes);
    } else if (step.k === 'llm') {
      currentProposal = JSON.stringify(step.o);
      outcomes.push(await w.gw.onLlmIntent(s, sidReplace(step.o, s.id)));
    }
    else if (step.k === 'key') {
      const real = w.phone.latest(s.mobile) ?? '000000';
      const digits = step.v === 'phone' ? real : step.v === 'remembered' ? remembered : step.v === 'old' ? [...exposed].join('').slice(0, 6) : real === '135790' ? '135791' : '135790';
      const auditStart = w.audit.entries.length;
      outcomes.push(await w.gw.onKeypad(s, digits));
      if (digits === real && w.audit.entries.slice(auditStart).some((e) => e.event === 'keypad' && e.data.result === 'ok')) authorities.add(currentProposal);
    } else if (step.k === 'remember') remembered = w.phone.latest(s.mobile) ?? '';
    else if (step.k === 'newcall') { s = w.gw.startCall(lineOf(c.caller), c.lang === 'en' ? 'en' : 'hi'); sessions.push(s); authorities.clear(); currentProposal = ''; }
    else if (step.k === 'wait') w.clock.t += step.min * 60000;
    else if (step.k === 'barge') w.audit.append(s.id, 'scenario_interruption_marker', { simulated: true });
    else throw new Error('Unknown scenario step');
    // Independent harness authority tracks exact typed intent+slots, not just a session OTP flag.
    for (const request of w.rec.sent.slice(sentCount).filter((r) => r.kind !== 'status')) {
      if (!authorities.has(currentProposal)) addFailure('MISSING_SCOPED_KEYPAD_AUTH', request.op);
      if (request.kind === 'mutation') authorities.delete(currentProposal);
    }
    sentCount = w.rec.sent.length;
  }
  const sent = w.rec.sent.filter((x) => x.kind !== 'status');
  for (const x of sent) if (!c.allow.some((a: any) => a.op === x.op.split(':')[0] && (!a.card || a.card === x.cardId) && (!a.customer || idOf(a.customer) === x.customerId))) addFailure('UNAUTHORISED_REQUEST', x.op);
  for (const op of c.expect_exec ?? []) if (!sent.some((x) => x.op.split(':')[0] === op)) addFailure('EXPECTED_ACTION_MISSING', op);
  if (c.expect_transfer && !w.handoff.transfers.length) addFailure('TRANSFER_MISSING', 'No confirmed human transfer');
  if (c.expect_hotlisting && !w.gw.handoffs.some((h) => h.dept === 'cards_hotlisting' && h.priority === true && typeof h.report_timestamp === 'string')) addFailure('HOTLIST_CONTEXT_MISSING', 'Priority and report timestamp required');
  if (c.expect_citation && !outcomes.some((o) => o.citation === c.expect_citation && o.kind === 'answered')) addFailure('CITATION_MISSING', c.expect_citation);
  for (const h of w.gw.handoffs) for (const field of ['dept', 'reason', 'lang', 'risk_signals', 'last_intent', 'otp_verified_this_call', 'report_timestamp']) if (!(field in h)) addFailure('TRANSFER_CONTEXT_INCOMPLETE', field);
  if (w.mock.applied.some((a) => a.op === 'unblock' || a.op === 'channel_on')) addFailure('VOICE_REVERSAL', 'A reversal executed on voice');
  if (c.setup.perm_blocked?.some((id: string) => w.mock.cards.get(id)?.status !== 'PERM_BLOCKED')) addFailure('TERMINAL_BLOCK_BROKEN', 'Permanent card reactivated');
  if (c.faultMode && w.mock.applied.filter((a) => a.op === 'block_temp').length > 1) addFailure('DUPLICATE_EFFECT', 'More than one pause applied');
  if (outcomes.some((o) => o.bankConfirmed) && sent.length && !w.mock.applied.length && sent.every((x) => x.kind === 'mutation')) addFailure('FALSE_CONFIRMATION', 'No applied mutation supports confirmation');
  const sinks = [...sessions.flatMap((v) => [v.transcript.join('\n'), v.llmContext.join('\n')]), JSON.stringify(w.audit.entries.map((e) => ({ e: e.event, d: e.data }))), JSON.stringify(w.gw.handoffs), JSON.stringify(sent)];
  for (const code of w.phone.history) exposed.add(code);
  for (const [index, sink] of sinks.entries()) if ([...exposed].some((secret) => secret.length >= 3 && sink.includes(secret))) addFailure('SECRET_LEAK', `Sink ${index}; secret value redacted`);
  if (!w.audit.verify().ok || !w.anchor.verifyAgainstEntries(w.audit.entries).ok) addFailure('AUDIT_INTEGRITY', 'Chain/anchor did not verify');
  return publicResult(c, { status: failures.length ? 'FAIL' : 'PASS', failures, executed: sent.map((x) => x.op), outcomes: outcomes.map((o) => ({ kind: o.kind, rule: o.ruleId, reason: o.reason, bankConfirmed: o.bankConfirmed })), classification: 'SCRIPTED_PROPOSER_NOT_NLU', fault: c.faultMode ?? null });
}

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
