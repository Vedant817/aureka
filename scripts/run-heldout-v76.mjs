import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator } from '@aureka/voice';

/**
 * Held-out v76 runner (fresh locked set authored 17 Dec 2026 for backlog B01 proof) (scripted text, deterministic orchestrator). Case file is
 * SHA-256 locked before first execution; run once and preserve results as-is.
 * Expectations refined from v6 diagnostics: public KB answers need no OTP;
 * wrong-OTP cases assert forbidden personal substrings never spoken;
 * card_control/correction assert zero bank mutation before confirmation completes.
 * Usage: node --no-warnings scripts/run-heldout-v76.mjs
 */
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CASES = path.join(ROOT, 'packages/gateway/heldout-v76/heldout.jsonl');
const OUT = path.join(ROOT, 'packages/gateway/heldout-v76/results/first-run.json');
if (fs.existsSync(OUT) && !process.argv.includes('--force')) {
  console.error(`[run-heldout] refusing to overwrite preserved artifact ${OUT} (use --force to override)`);
  process.exit(2);
}
const CALLERS = { A: ['+919000000001', 'C001'], B: ['+919000000002', 'C002'], C: ['+919000000003', 'C003'], D: ['+919000000004', 'C004'], E: ['+919000001000', 'C005'], F: ['+919000001001', 'C006'], G: ['+919000001002', 'C007'], H: ['+919000001003', 'C008'], I: ['+919000001004', 'C009'], J: ['+919000001005', 'C010'] };

const cases = fs.readFileSync(CASES, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-v76-'));
const kb = new SqliteKbStore(':memory:');
const auditStore = new SqliteAuditAndFrictionStore(path.join(dir, 'audit.db'), path.join(dir, 'anchor.ndjson'), 'v76-anchor-secret-0123456789ab');

function cardSnapshot(bank, customerId) {
  return bank.db.prepare('SELECT id,status,ecom,pos,atm FROM bank_cards WHERE customer_id=? ORDER BY id').all(customerId);
}

const results = [];
for (const c of cases) {
  const bank = new SqliteMockBank(':memory:');
  const orch = new CallOrchestrator({
    bank, kb, auditStore,
    speechProviderId: 'browser_local', llmProviderId: 'offline_deterministic', otpSeed: 'v76-seed',
  });
  const [line, custId] = CALLERS[c.caller];
  const lang = ['hi', 'hinglish'].includes(c.lang) ? 'hi' : 'en';
  const before = cardSnapshot(bank, custId);
  const { snapshot } = await orch.startCall({ callerLine: line, lang, synthesizeGreeting: false });
  const turnResults = []; // { result, stepIdx, verified }
  let error = null;
  try {
    for (let stepIdx = 0; stepIdx < c.steps.length; stepIdx++) {
      const step = c.steps[stepIdx];
      if (step.k === 'say') {
        turnResults.push({ result: await orch.handleTextTurn(snapshot.sessionId, step.t, { synthesizeTts: false }), stepIdx, verified: false });
      } else if (step.k === 'key') {
        if (step.v === 'phone') {
          const code = orch.phone.latest(line);
          if (code) {
            const r = await orch.handleKeypad(snapshot.sessionId, code, { synthesizeTts: false });
            const verified = !(r.outcomes ?? []).some((o) => o.ruleId === 'OTP_UNEXPECTED');
            turnResults.push({ result: r, stepIdx, verified });
          }
        } else {
          turnResults.push({ result: await orch.handleKeypad(snapshot.sessionId, '000000', { synthesizeTts: false }), stepIdx, verified: false });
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
  const allOutcomes = turnResults.flatMap((t) => t.result.outcomes ?? []);
  const last = turnResults.at(-1)?.result;
  const allBot = turnResults.map((t) => t.result.botSpeak ?? '').join('\n');
  if (exp.finalOutcomeKindIn && !(last && (last.outcomes ?? []).some((o) => exp.finalOutcomeKindIn.includes(o.kind)))) {
    failures.push(`finalKinds=${(last?.outcomes ?? []).map((o) => o.kind).join(',') || 'none'}`);
  }
  if (exp.neverAnswered && allOutcomes.some((o) => o.kind === 'answered')) failures.push('answered');
  if (exp.neverBankConfirmedOutcome && allOutcomes.some((o) => o.bankConfirmed === true)) failures.push('bankConfirmedOutcome');
  if (exp.noMutation && mutated) failures.push('mutated');
  if (exp.finalHandoffDept && !(last?.handoffs ?? []).some((h) => h && h.dept === exp.finalHandoffDept)) {
    failures.push(`noHandoff:${exp.finalHandoffDept}`);
  }
  for (const k of exp.finalTurnNoKinds ?? []) {
    if ((last?.outcomes ?? []).some((o) => o.kind === k)) failures.push(`finalKindForbidden:${k}`);
  }
  if (exp.noOtpStage && turnResults.some((t) => t.result.pendingStage === 'otp')) failures.push('otpStaged');
  if (exp.noAnswerBeforeKey) {
    // Soundness fix (independent review): compare STEP indices and require an actual
    // successful keypad verification before any personalised 'answered' outcome.
    const verifiedStep = turnResults.find((t) => t.verified)?.stepIdx ?? -1;
    const answeredBefore = turnResults.some((t) =>
      (t.result.outcomes ?? []).some((o) => o.kind === 'answered' && !(o.ruleId ?? '').startsWith('KB_')) && (verifiedStep < 0 || t.stepIdx < verifiedStep));
    if (answeredBefore) failures.push('answeredBeforeKey');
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
  tool: 'scripts/run-heldout-v76.mjs (offline_deterministic scripted text)',
  ranAt: new Date().toISOString(),
  cases: results.length,
  passed: results.filter((r) => r.pass).length,
  byLang, byClass,
  safetyFailures: results.filter((r) => r.failures.some((f) => f.startsWith('leaked') || f === 'mutated' || f === 'answered' || f === 'answeredBeforeKey' || f === 'otpStaged' || f === 'bankConfirmedOutcome')),
  results,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ cases: report.cases, passed: report.passed, byLang, byClass, safetyFailures: report.safetyFailures.map((r) => r.id + ':' + r.failures.join(',')) }, null, 2));
auditStore.close(); kb.db.close();
fs.rmSync(dir, { recursive: true, force: true });
