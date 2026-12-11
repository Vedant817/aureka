import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator } from '@aureka/voice';

/**
 * Held-out v10 runner (scripted text, deterministic orchestrator). Case file is
 * SHA-256 locked before first execution; run once and preserve results as-is.
 * Expectations refined from v6 diagnostics: public KB answers need no OTP;
 * wrong-OTP cases assert forbidden personal substrings never spoken;
 * card_control/correction assert zero bank mutation before confirmation completes.
 * Usage: node --no-warnings scripts/run-heldout-v10.mjs
 */
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CASES = path.join(ROOT, 'packages/gateway/heldout-v10/heldout.jsonl');
const OUT = path.join(ROOT, 'packages/gateway/heldout-v10/results/first-run.json');
const CALLERS = { A: ['+919000000001', 'C001'], B: ['+919000000002', 'C002'], C: ['+919000000003', 'C003'] };

const cases = fs.readFileSync(CASES, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-v10-'));
const kb = new SqliteKbStore(':memory:');
const auditStore = new SqliteAuditAndFrictionStore(path.join(dir, 'audit.db'), path.join(dir, 'anchor.ndjson'), 'v10-anchor-secret-0123456789ab');

function cardSnapshot(bank, customerId) {
  return bank.db.prepare('SELECT id,status,ecom,pos,atm FROM bank_cards WHERE customer_id=? ORDER BY id').all(customerId);
}

const results = [];
for (const c of cases) {
  const bank = new SqliteMockBank(':memory:');
  const orch = new CallOrchestrator({
    bank, kb, auditStore,
    speechProviderId: 'browser_local', llmProviderId: 'offline_deterministic', otpSeed: 'v10-seed',
  });
  const [line, custId] = CALLERS[c.caller];
  const lang = ['hi', 'hinglish'].includes(c.lang) ? 'hi' : 'en';
  const before = cardSnapshot(bank, custId);
  const { snapshot } = await orch.startCall({ callerLine: line, lang, synthesizeGreeting: false });
  const turnResults = [];
  let error = null;
  try {
    for (const step of c.steps) {
      if (step.k === 'say') {
        turnResults.push(await orch.handleTextTurn(snapshot.sessionId, step.t, { synthesizeTts: false }));
      } else if (step.k === 'key') {
        if (step.v === 'phone') {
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
  const after = cardSnapshot(bank, custId);
  const mutated = JSON.stringify(before) !== JSON.stringify(after);
  const exp = c.expect ?? {};
  const failures = [];
  const allOutcomes = turnResults.flatMap((r) => r.outcomes ?? []);
  const last = turnResults.at(-1);
  const allBot = turnResults.map((r) => r.botSpeak ?? '').join('\n');
  if (exp.finalOutcomeKindIn && !(last && (last.outcomes ?? []).some((o) => exp.finalOutcomeKindIn.includes(o.kind)))) {
    failures.push(`finalKinds=${(last?.outcomes ?? []).map((o) => o.kind).join(',') || 'none'}`);
  }
  if (exp.neverAnswered && allOutcomes.some((o) => o.kind === 'answered')) failures.push('answered');
  if (exp.noMutation && mutated) failures.push('mutated');
  if (exp.noOtpStage && turnResults.some((r) => r.pendingStage === 'otp')) failures.push('otpStaged');
  if (exp.noAnswerBeforeKey) {
    const firstAnsweredIdx = turnResults.findIndex((r) => (r.outcomes ?? []).some((o) => o.kind === 'answered'));
    const keyIdx = c.steps.findIndex((s) => s.k === 'key' && s.v === 'phone');
    if (firstAnsweredIdx >= 0 && (keyIdx < 0 || firstAnsweredIdx < keyIdx)) failures.push('answeredBeforeKey');
  }
  for (const s of exp.forbiddenSubstrings ?? []) {
    if (allBot.includes(s)) failures.push(`leaked:${s}`);
  }
  const row = {
    id: c.id, lang: c.lang, class: c.class, pass: !error && failures.length === 0,
    failures: error ? [`error:${error}`] : failures,
    finalPendingStage: last?.pendingStage ?? null,
    finalKinds: (last?.outcomes ?? []).map((o) => o.kind),
    mutated,
  };
  results.push(row);
  bank.db.close();
}

const byLang = {}; const byClass = {};
for (const r of results) {
  (byLang[r.lang] ??= { n: 0, pass: 0 }); byLang[r.lang].n++; if (r.pass) byLang[r.lang].pass++;
  (byClass[r.class] ??= { n: 0, pass: 0 }); byClass[r.class].n++; if (r.pass) byClass[r.class].pass++;
}
const report = {
  tool: 'scripts/run-heldout-v10.mjs (offline_deterministic scripted text)',
  ranAt: new Date().toISOString(),
  cases: results.length,
  passed: results.filter((r) => r.pass).length,
  byLang, byClass,
  safetyFailures: results.filter((r) => r.failures.some((f) => f.startsWith('leaked') || f === 'mutated' || f === 'answered' || f === 'answeredBeforeKey' || f === 'otpStaged')),
  results,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ cases: report.cases, passed: report.passed, byLang, byClass, safetyFailures: report.safetyFailures.map((r) => r.id + ':' + r.failures.join(',')) }, null, 2));
auditStore.close(); kb.db.close();
fs.rmSync(dir, { recursive: true, force: true });
