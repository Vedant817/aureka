import assert from 'node:assert/strict';
import test from 'node:test';
import { ASSUMPTIONS, computeBusinessCase } from '../business-case-check.mjs';

test('business case arithmetic: components sum, tiers are monotone, scaling is linear', () => {
  const r = computeBusinessCase();
  assert.equal(r.contacts, 1_000_000);
  for (let i = 0; i < 3; i++) {
    // Cycle 29: scam value is a memo line — the same coaching escalations are
    // already inside preventedUnsafeActions/wrongActionValue, so gross must
    // NOT add scamValueINR (double-counting guard).
    const expectedGross =
      r.containmentValueINR[i] + r.handoffValueINR[i] + r.wrongActionValueINR[i];
    assert.ok(r.scamValueINR[i] > 0, `scam memo positive tier ${i}`);
    assert.equal(Math.round(r.grossBenefitINR[i]), Math.round(expectedGross), `gross tier ${i}`);
    assert.equal(Math.round(r.netINR[i]), Math.round(r.grossBenefitINR[i] - r.layerCostINR[i]), `net tier ${i}`);
    const expectedAvoided = r.contacts * (ASSUMPTIONS.containmentUpliftPts[i] + ASSUMPTIONS.repeatReductionPts[i]);
    assert.equal(Math.round(r.avoidedContacts[i]), expectedAvoided, `avoided tier ${i}`);
  }
  for (const key of ['avoidedContacts', 'grossBenefitINR', 'netINR', 'wrongActionsPrevented', 'scamInterventions']) {
    assert.ok(r[key][0] <= r[key][1] && r[key][1] <= r[key][2], `${key} monotone low<=mid<=high`);
  }
  // Linear scaling: doubling contacts doubles every flow value.
  const doubled = computeBusinessCase({ ...ASSUMPTIONS, contactsPerYear: 2_000_000 });
  assert.equal(Math.round(doubled.grossBenefitINR[1]), Math.round(r.grossBenefitINR[1] * 2));
  assert.equal(Math.round(doubled.avoidedContacts[1]), Math.round(r.avoidedContacts[1] * 2));
  // Core (containment + handoff) stays positive even if fraud-value assumptions are zeroed.
  const noFraudValue = computeBusinessCase({
    ...ASSUMPTIONS,
    valuePerWrongActionPreventedINR: [0, 0, 0],
    avgFraudLossAvoidedINR: [0, 0, 0],
  });
  assert.ok(noFraudValue.netINR[0] > 0, 'low tier net positive on containment+handoff alone');
});
