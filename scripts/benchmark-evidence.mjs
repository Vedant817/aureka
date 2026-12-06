import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

export function readBenchmarkEvidence(file) {
  const bytes = fs.readFileSync(file), result = JSON.parse(bytes);
  if (result.unseenSplit?.accuracyClaimAllowed || result.unseenSplit?.suiteClassification === 'INDEPENDENT_UNSEEN_SPLIT') {
    const correction = JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'provenance-correction.json')));
    if (correction.rawSha256 !== createHash('sha256').update(bytes).digest('hex') || correction.suiteClassification !== 'REGRESSION_DEV' || correction.accuracyClaimAllowed !== false) {
      throw new Error('Benchmark provenance correction is missing, invalid or belongs to another artifact.');
    }
  }
  return { provider: result.provider, model: result.model, classification: 'REGRESSION_DEV_EXPOSED_INPUTS', accuracyClaimAllowed: false,
    coreSmoke: result.smokeSuite?.overallCoreEnHiHinglish, regression: result.unseenSplit?.overallCoreEnHiHinglish };
}
