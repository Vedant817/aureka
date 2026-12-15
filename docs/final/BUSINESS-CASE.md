# AUreka — business case: a pilot measurement model (not promised savings)

**Claim discipline.** Nothing below is a measured AU saving. AU's call volumes are not public
(`docs/research/02-au-bank.md` marks them [U]); AU's scale anchors that *are* sourced are
12.24M unique customers (FY26-end) and ~4-minute average call wait on the support site [V, 02].
The model is therefore expressed **per 1,000,000 contacts/year** with labelled assumption ranges,
and every figure is recomputed by `scripts/business-case-check.mjs` (test: `scripts/test/business-case.test.mjs`).
The 90-day pilot exists to replace these ranges with measurements.

## Drivers (what the pilot measures, from the audit/friction store)

| Driver | Definition (dashboard metric, B4) | Why it pays |
|---|---|---|
| Containment with correct outcome | First-contact resolution + correction recovery (`computeResolutionMetrics`) | Each correct containment avoids a full human contact |
| Repeat contacts | Repeat-contact rate | Avoided re-explanation and re-work |
| Wrong actions prevented | `preventedUnsafeActions` (policy DENY + coaching + supersede-mismatch) | Avoided reversal ops and customer harm |
| Scam interventions | Coaching/scam pauses routed to fraud desk (A2) | Fraud loss avoided where confirmed |
| Human minutes per handoff | Setup minutes with masked packet vs re-explanation | Packet carries case, dispute, done actions (B1) |

## Formula (per 1M contacts/year; assumptions labelled)

```
avoidedContacts   = contacts × (containmentUplift + repeatReduction)      [2+1 … 8+5 pts]
containmentValue  = avoidedContacts × humanMinutesPerContact × minuteCost [6–12 min, ₹8–25]
handoffValue      = handoffs × setupMinutesSaved × minuteCost             [40–120/1k, 1–4 min saved]
wrongActionValue  = prevented × valuePerPrevented                          [0.1–2.0/1k, ₹2k–50k]
scamMemoValue     = interventions × avgLossAvoided                         [0.05–0.5/1k, ₹5k–100k]  (MEMO — excluded, see attribution rule)
net               = (containment + handoff + wrongAction) − layerCost      [₹0.5–4/contact]
```

**Attribution rule (Cycle-29 fix):** `preventedUnsafeActions` already includes coaching
escalations — the same events counted as scam interventions. Valuing both (ops value *and*
loss-avoided) double-counts one intervention. The pilot therefore values each coaching
escalation **once** (in the prevented count) and reports scam loss-avoided as a non-additive
memo line until Finance attributes interventions distinctly.

Sensitivity (computed by the script; ₹ Cr per 1M contacts/year, low/mid/high):

| Component | Low | Mid | High |
|---|---|---|---|
| Containment + repeat avoidance | 0.14 | 0.96 | 3.90 |
| Handoff setup minutes | 0.03 | 0.24 | 1.20 |
| Wrong actions prevented (count: 100 / 500 / 2,000) | 0.02 | 0.50 | 10.00 |
| Scam interventions — memo only, NOT in gross (count: 50 / 200 / 500) | 0.03 | 0.50 | 5.00 |
| **Gross benefit (additive components only)** | **0.20** | **1.70** | **15.10** |
| Layer cost | 0.05 | 0.15 | 0.40 |
| **Net** | **+0.15** | **+1.55** | **+14.70** |

Reading it honestly: the high tier is dominated by the wrong-action value assumption, which is
exactly why it is *not* the pitch. The defensible core — containment + handoff minutes —
is positive in every tier even with fraud values zeroed (asserted in the script's test).
Scale: multiply per-1M figures by AU's real annual contact volume once measured in the pilot
baseline; do not multiply by customer count.

## 90-day pilot design

- **Scope:** inbound servicing intents only (balance, FD maturity/rates, transactions, card
  status/temp-block/ECOM-off); Hindi + English first (prototype-proven), regional languages added
  only after ASR acceptance per language. Layer sits behind the existing voice front end; no
  channel replacement, no money movement.
- **Cohort & baseline:** 30-day baseline on matched IVR/voice-AI cohort (same intents, regions,
  hours) → 60 days with the layer on a randomized eligible subset. Primary metrics from the
  audit/friction store (B4 definitions), computed identically for both cohorts.
- **Success criteria (all must hold):** ≥ +3 pts correct-outcome containment vs baseline;
  zero unauthorized executed actions; repeat-contact rate −10% relative; handoff setup minutes
  −20% median; scam-pause precision ≥85% on human-confirmed labels; p95 turn latency within
  existing voice-AI budget.
- **Stop criteria (any one):** any unauthorized action or Rule-4 breach (secret reaching
  ASR/LLM/TTS/log); containment −2 pts vs baseline; scam-pause precision <70%; audit-chain
  verification failure. Rollback = kill switch to `human_only` (existing control, A5-era).
- **Measurement integrity:** metrics definitions frozen before day 1 (B4 formulas); fraud-value
  drivers reported as *counts* until Finance signs the per-incident value assumption; every
  figure in the readout traceable to audit entries (hash-chained, anchor-verified).

**Bottom line:** pilot cost is bounded (layer cost ₹0.5–4/contact assumption), the pilot stops
itself on any safety breach, and the business case is decided by measured containment/repeat/
handoff rates — not by assumed fraud values.
