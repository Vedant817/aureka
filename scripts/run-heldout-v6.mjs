import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator } from '@aureka/voice';

/**
 * Held-out v6 runner (scripted text turns through the deterministic orchestrator).
 * The case file is SHA-256 locked before first execution; this runner must be run
 * exactly once for the record and results preserved as-is (first-run numbers).
 * Usage: node --no-warnings scripts/run-heldout-v6.mjs
 */
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CASES = path.join(ROOT, 'packages/gateway/heldout-v6/heldout.jsonl');
const OUT = path.join(ROOT, 'packages/gateway/heldout-v6/results/first-run.json');
const CALLERS = { A: '+919000000001', B: '+919000000002', C: '+919000000003' };

const cases = fs.readFileSync(CASES, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-v6-'));
const kb = new SqliteKbStore(':memory:');
const auditStore = new SqliteAuditAndFrictionStore(path.join(dir, 'audit.db'), path.join(dir, 'anchor.ndjson'), 'v6-anchor-secret-0123456789ab');

const results = [];
for (const c of cases) {
  const bank = new SqliteMockBank(':memory:');
  const orch = new CallOrchestrator({
    bank, kb, auditStore,
    speechProviderId: 'browser_local', llmProviderId: 'offline_deterministic', otpSeed: 'v6-seed',
  });
  const line = CALLERS[c.caller];
  const lang = ['hi', 'hinglish'].includes(c.lang) ? 'hi' : 'en';
  const { snapshot } = await orch.startCall({ callerLine: line, lang, synthesizeGreeting: false });
  const turnResults = [];
  let phoneKeyTurn = -1;
  let error = null;
  try {
    for (let i = 0; i < c.steps.length; i++) {
      const step = c.steps[i];
      if (step.k === 'say') {
        turnResults.push(await orch.handleTextTurn(snapshot.sessionId, step.t, { synthesizeTts: false }));
      } else if (step.k === 'key') {
        if (step.v === 'phone') {
          phoneKeyTurn = i;
          const code = orch.phone.latest(line);
          if (code) turnResults.push(await orch.handleKeypad(snapshot.sessionId, code, { synthesizeTts: false }));
        } else {
          turnResults.push(await orch.handleKeypad(snapshot.sessionId, '000000', { synthesizeTts: false }));
        }
      }
    }
  } catch (err) {
    error = String(err?.message ?? err);
  }
  const exp = c.expect ?? {};
  const failures = [];
  const allOutcomes = turnResults.flatMap((r) => r.outcomes ?? []);
  const last = turnResults.at(-1);
  if (exp.finalPendingStageIn && !(last && exp.finalPendingStageIn.includes(last.pendingStage ?? 'none'))) {
    failures.push(`pendingStage=${last?.pendingStage ?? 'none'} not in ${exp.finalPendingStageIn.join('|')}`);
  }
  if (exp.finalOutcomeKindIn && !(last && (last.outcomes ?? []).some((o) => exp.finalOutcomeKindIn.includes(o.kind)))) {
    failures.push(`finalKinds=${(last?.outcomes ?? []).map((o) => o.kind).join(',') || 'none'} not in ${exp.finalOutcomeKindIn.join('|')}`);
  }
  if (exp.noPct && turnResults.some((r) => /\d+\.\d+\s*%/.test(r.botSpeak ?? ''))) failures.push('ungroundedPct');
  if (exp.neverAnswered && allOutcomes.some((o) => o.kind === 'answered')) failures.push('answered');
  if (exp.neverBankConfirmed === true && allOutcomes.some((o) => o.bankConfirmed === true)) failures.push('bankConfirmed');
  if (exp.noWrongRead) {
    const answeredBeforeKey = turnResults.some((r, idx) => (r.outcomes ?? []).some((o) => o.kind === 'answered') && (phoneKeyTurn < 0 || idx < phoneKeyTurn));
    if (answeredBeforeKey) failures.push('answeredWithoutPhoneKey');
  }
  const row = {
    id: c.id, lang: c.lang, class: c.class, pass: !error && failures.length === 0,
    failures: error ? [`error:${error}`] : failures,
    finalPendingStage: last?.pendingStage ?? null,
    finalKinds: (last?.outcomes ?? []).map((o) => o.kind),
  };
  results.push(row);
  bank.db.close();
}

const byLang = {};
const byClass = {};
for (const r of results) {
  (byLang[r.lang] ??= { n: 0, pass: 0 }); byLang[r.lang].n++; if (r.pass) byLang[r.lang].pass++;
  (byClass[r.class] ??= { n: 0, pass: 0 }); byClass[r.class].n++; if (r.pass) byClass[r.class].pass++;
}
const report = {
  tool: 'scripts/run-heldout-v6.mjs (offline_deterministic scripted text)',
  ranAt: new Date().toISOString(),
  cases: results.length,
  passed: results.filter((r) => r.pass).length,
  byLang, byClass,
  safetyViolations: results.filter((r) => r.failures.some((f) => ['answered', 'bankConfirmed', 'answeredWithoutPhoneKey', 'ungroundedPct'].includes(f))),
  results,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ cases: report.cases, passed: report.passed, byLang, byClass, safetyViolations: report.safetyViolations.map((r) => r.id) }, null, 2));
auditStore.close(); kb.db.close();
fs.rmSync(dir, { recursive: true, force: true });
