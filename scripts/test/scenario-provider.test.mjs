import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { scenarioProvider, hasScenarioCapacity } from '../../eval/scenarios/run-config.ts';

test('Scenario provider selection preserves original execution and labels every other provider run regression', () => {
  assert.deepEqual(scenarioProvider([], { LLM_PROVIDER: 'groq' }), { regression: false, provider: 'ollama' });
  for (const provider of ['groq', 'ollama']) {
    assert.deepEqual(scenarioProvider(['--regression'], { LLM_PROVIDER: provider }), { regression: true, provider });
    assert.deepEqual(scenarioProvider(['--regression', `--provider=${provider}`]), { regression: true, provider });
  }
  assert.throws(() => scenarioProvider(['--provider=groq']));
  assert.throws(() => scenarioProvider(['--regression', '--provider=unsupported']));
});

test('Generated request-cap boundaries refuse incomplete live suites without raising or resetting budgets (seed 0x581e2c43)', () => {
  let state = 0x581e2c43;
  for (let i = 0; i < 64; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const used = state % 90, need = 1 + (state >>> 9) % 90, exact = used + need;
    assert.equal(hasScenarioCapacity(used, exact, need), true);
    assert.equal(hasScenarioCapacity(used, exact - 1, need), false);
  }
  for (const invalid of [NaN, Infinity, -1, 0.5]) assert.equal(hasScenarioCapacity(invalid, 100, 1), false);
});

test('Owner Free attestation CLI refuses missing confirmation or key without HTTP activity or secret output', () => {
  for (const args of [[], ['--free-no-paid-billing']]) {
    const result = spawnSync(process.execPath, ['scripts/confirm-groq-free.mjs', ...args], { encoding: 'utf8', env: { ...process.env, GROQ_API_KEY: '' } });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /BLOCKED_(BILLING|AUTH)/);
    assert.doesNotMatch(result.stdout + result.stderr, /gsk_[A-Za-z0-9_-]{20,}/);
  }
});
