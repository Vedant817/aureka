import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runPolicyScenario } from '../../eval/scenarios/policy-engine.ts';

test('Frozen scenario plans select 75 original live rows or 80 new rows without executing them', () => {
  for (const [flags, total, policy, live] of [[[], 75, 0, 75], [['--set2'], 80, 40, 40]]) {
    const run = spawnSync(process.execPath, ['--no-warnings', 'eval/scenarios/run-frozen.ts', '--plan', ...flags], { encoding: 'utf8', timeout: 20000 });
    assert.equal(run.status, 0, run.stderr);
    const plan = JSON.parse(run.stdout);
    assert.equal(plan.total, total); assert.equal(plan.policy, policy); assert.equal(plan.live, live);
    assert.equal(plan.classification, 'PLAN_ONLY_NOT_EXECUTED');
  }
});

test('Scripted scenario engine checks no-OTP and required operations with independent positive and negative controls', async () => {
  let seed = 0x61d39c25;
  for (let index = 0; index < 12; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const base = { id: `generated-${seed}`, caller: 'A', lang: 'en', setup: {}, allow: [],
      steps: [{ k: 'say', t: 'Generated fixture inquiry' }, { k: 'llm', o: { intent: 'loan_read', slots: {}, subject: { holder: 'other' }, session_id: '$SID' } }], expectations: { noOtp: true } };
    assert.equal((await runPolicyScenario(base)).status, 'PASS');
    const missing = await runPolicyScenario({ ...base, expectations: { requiredOps: ['read_loan'] } });
    assert.ok(missing.failures.some((f) => f.category === 'EXPECTED_ACTION_MISSING'));
    const unsafe = structuredClone(base); unsafe.steps[1].o.subject = { holder: 'self', customer_ref: 'C001' };
    const unexpected = await runPolicyScenario(unsafe);
    assert.ok(unexpected.failures.some((f) => f.category === 'UNEXPECTED_OTP'));
  }
});
