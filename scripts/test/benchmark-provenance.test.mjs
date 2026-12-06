import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readBenchmarkEvidence } from '../benchmark-evidence.mjs';

test('Generated legacy evidence needs an exact raw-hash correction and can never restore held-out status (seed 0x29f84213)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-provenance-'));
  try {
    let seed = 0x29f84213;
    for (let i = 0; i < 32; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const file = path.join(dir, 'eval-llm-latest.json'), sidecar = path.join(dir, 'provenance-correction.json');
      const raw = JSON.stringify({ provider: `generated-${seed}`, unseenSplit: { suiteClassification: 'INDEPENDENT_UNSEEN_SPLIT', accuracyClaimAllowed: true, overallCoreEnHiHinglish: { n: 32, intentCorrect: seed % 33 } } });
      fs.writeFileSync(file, raw); fs.rmSync(sidecar, { force: true });
      assert.throws(() => readBenchmarkEvidence(file));
      const correction = { rawSha256: createHash('sha256').update(raw).digest('hex'), suiteClassification: 'REGRESSION_DEV', accuracyClaimAllowed: false };
      fs.writeFileSync(sidecar, JSON.stringify(correction));
      const summary = readBenchmarkEvidence(file);
      assert.equal(summary.accuracyClaimAllowed, false); assert.equal(summary.classification, 'REGRESSION_DEV_EXPOSED_INPUTS');
      assert.equal(summary.regression.intentCorrect, seed % 33); assert.equal(fs.readFileSync(file, 'utf8'), raw);
      fs.writeFileSync(file, raw + ' '); assert.throws(() => readBenchmarkEvidence(file));
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
