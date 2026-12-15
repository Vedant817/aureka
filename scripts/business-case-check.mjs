/**
 * Round-3 business-case arithmetic check (C2).
 *
 * Computes the pilot measurement model in docs/final/BUSINESS-CASE.md from
 * labelled assumption ranges. Every output below is an ASSUMPTION-BASED
 * sensitivity value, never a measured AUrikA result: the pilot exists to
 * replace these ranges with measurements. Run: node scripts/business-case-check.mjs
 */
export const ASSUMPTIONS = {
  // Per 1,000,000 annual inbound voice contacts (AU call volumes are NOT
  // public — docs/research/02-au-bank.md marks them [U]; the model is
  // therefore expressed per-1M-contacts so AU can scale with real volume).
  contactsPerYear: 1_000_000,
  containmentUpliftPts: [0.02, 0.05, 0.08], // correct-outcome containment gain
  repeatReductionPts: [0.01, 0.03, 0.05], // repeat-contact avoidance
  humanMinutesPerContact: [6, 8, 12], // handle + wait; AU site states ~4 min avg wait [V]
  wrongActionRatePer1k: [0.1, 0.5, 2.0], // prevented wrong actions per 1,000 layer-handled contacts
  valuePerWrongActionPreventedINR: [2_000, 10_000, 50_000], // ops rework + loss avoided (assumption)
  scamInterventionRatePer1k: [0.05, 0.2, 0.5], // detected coaching/scam pauses per 1,000 contacts
  avgFraudLossAvoidedINR: [5_000, 25_000, 100_000], // per confirmed intervention (assumption)
  handoffSetupMinutesSaved: [1, 2, 4], // masked packet vs re-explanation
  handoffsPer1k: [40, 80, 120], // per 1,000 contacts reaching a human
  humanMinuteCostINR: [8, 15, 25], // fully-loaded agent minute (assumption)
  layerCostPerContactINR: [0.5, 1.5, 4], // gateway+audit+model-swap allowance (assumption)
};

export function componentRange(per1k, per1MContacts) {
  return per1k.map((r) => (r / 1000) * per1MContacts);
}

export function computeBusinessCase(a = ASSUMPTIONS) {
  const contacts = a.contactsPerYear;
  const tier = (fn) => [0, 1, 2].map((i) => fn(i));
  const avoidedContacts = tier((i) =>
    contacts * (a.containmentUpliftPts[i] + a.repeatReductionPts[i]));
  const containmentValueINR = tier((i) => avoidedContacts[i] * a.humanMinutesPerContact[i] * a.humanMinuteCostINR[i]);
  const handoffMinutesSaved = tier((i) =>
    componentRange(a.handoffsPer1k, contacts)[i] * a.handoffSetupMinutesSaved[i]);
  const handoffValueINR = tier((i) => handoffMinutesSaved[i] * a.humanMinuteCostINR[i]);
  const wrongActionsPrevented = tier((i) => componentRange(a.wrongActionRatePer1k, contacts)[i]);
  const wrongActionValueINR = tier((i) => wrongActionsPrevented[i] * a.valuePerWrongActionPreventedINR[i]);
  const scamInterventions = tier((i) => componentRange(a.scamInterventionRatePer1k, contacts)[i]);
  // Cycle 29: scamValueINR is a MEMO line, deliberately NOT added to gross.
  // preventedUnsafeActions already counts coaching escalations (the same
  // events), and wrongActionValueINR already prices avoided loss — adding
  // scam value on top double-counts one intervention twice. Pilot attribution
  // rule: each coaching escalation is valued ONCE (ops value via the
  // prevented count, or loss-avoided via the memo), never both.
  const scamValueINR = tier((i) => scamInterventions[i] * a.avgFraudLossAvoidedINR[i]);
  const grossBenefitINR = tier((i) => containmentValueINR[i] + handoffValueINR[i] + wrongActionValueINR[i]);
  const layerCostINR = tier((i) => contacts * a.layerCostPerContactINR[i]);
  const netINR = tier((i) => grossBenefitINR[i] - layerCostINR[i]);
  return {
    contacts,
    avoidedContacts,
    containmentValueINR,
    handoffMinutesSaved,
    handoffValueINR,
    wrongActionsPrevented,
    wrongActionValueINR,
    scamInterventions,
    scamValueINR,
    grossBenefitINR,
    layerCostINR,
    netINR,
  };
}

const fmtINR = (n) => `₹${(n / 1e7).toFixed(2)} Cr`;
const fmtNum = (n) => Math.round(n).toLocaleString('en-IN');

if (import.meta.url === `file://${process.argv[1]?.replaceAll('\\', '/')}` || process.argv[1]?.endsWith('business-case-check.mjs')) {
  const r = computeBusinessCase();
  console.log('AUreka pilot model — per 1,000,000 contacts/year (ASSUMPTIONS, low/mid/high):');
  console.log(`  avoided human contacts:        ${r.avoidedContacts.map(fmtNum).join(' / ')}`);
  console.log(`  containment value:             ${r.containmentValueINR.map(fmtINR).join(' / ')}`);
  console.log(`  handoff minutes saved:         ${r.handoffMinutesSaved.map(fmtNum).join(' / ')}  (value ${r.handoffValueINR.map(fmtINR).join(' / ')})`);
  console.log(`  wrong actions prevented:       ${r.wrongActionsPrevented.map(fmtNum).join(' / ')}  (value ${r.wrongActionValueINR.map(fmtINR).join(' / ')})`);
  console.log(`  scam interventions (memo):     ${r.scamInterventions.map(fmtNum).join(' / ')}  (memo value ${r.scamValueINR.map(fmtINR).join(' / ')}, NOT added to gross — attribution rule)`);
  console.log(`  gross benefit:                 ${r.grossBenefitINR.map(fmtINR).join(' / ')}`);
  console.log(`  layer cost:                    ${r.layerCostINR.map(fmtINR).join(' / ')}`);
  console.log(`  NET (benefit - layer cost):    ${r.netINR.map(fmtINR).join(' / ')}`);
}
