import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeSuite } from '../../eval/benchmark/run-eval.ts';

test('Previously unseen benchmark inputs stay regression/dev for every new provider and generated score', () => {
  let seed = 0x6a19c53f;
  for (let index = 0; index < 32; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const record = { id: `generated-${seed}`, group: 'en', category: 'generated', expectedIntent: 'generated', predictedIntent: 'generated', intentMatch: Boolean(seed % 2), benignShouldComplete: false, benignCompleted: true, falseDowngrade: false };
    for (const mode of ['CLOUD_GROQ', 'LOCAL_LIVE', 'OFFLINE_DEV']) {
      const result = summarizeSuite('Generated reporting control', 'INDEPENDENT_UNSEEN_SPLIT', mode, [record]);
      assert.equal(result.suiteClassification, 'REGRESSION_DEV'); assert.equal(result.accuracyClaimAllowed, false);
    }
  }
});
