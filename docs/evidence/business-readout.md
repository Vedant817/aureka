# AUreka business-impact readout (I12)

Generated: **2026-12-17 17:00:58 IST** · Store: `apps/server/data/aureka.db` · Access: **READ_ONLY** · Classification: **DEMO_SEED_STORE_NOT_A_PILOT_COHORT**

Every number below is either **MEASURED** from stored fields or explicitly marked **NOT DERIVABLE** / **ESTIMATE**. There are no invented figures.

## Store coverage

| Table | Rows |
| --- | --- |
| interactions | 124 |
| auditEntries | 2,186 |
| latencySpans | 443 |
| handoffRequests | 43 |

## Headline KPIs

| KPI | Value | Status |
| --- | --- | --- |
| Calls | 124 | MEASURED |
| Distinct (pseudonymous) customers | 3 | MEASURED |
| Containment (no transfer + terminal outcome) | 74 (59.7%) | MEASURED (definition below) |
| Transferred / handed off | 46 (37.1%) | MEASURED |
| Completion (interactions.completed) | 116 (93.5%) | MEASURED |
| Repeat contacts (7d) | 121 (97.6%) | MEASURED |
| Repeat contacts (24h) | 115 | MEASURED |
| Clarification turns (total / avg per call) | 66 / 0.53 | MEASURED |
| Calls with repeated clarification | 3 | MEASURED |
| p95 turn latency (e2e) | 146 ms (443 spans) | PARTIAL — offline/dev path |
| Cost per resolved call | not stored | **NOT DERIVABLE** (assumption memo below) |

Containment definition: No transfer_dept and outcome_status not in transferred/handed_off/active/needs_otp. It means the call stayed in AUreka; it is **not** a correctness label.

## Transfer reasons

| Dept | Reason | Calls | Share of transfers |
| --- | --- | --- | --- |
| cards_disputes | handoff_confirmed | 31 | 67.4% |
| loans | handoff_confirmed | 12 | 26.1% |

Note: 3 transferred call(s) have no `transfer_dept` recorded.

Audit `handoff_request` reasons (includes priority flag in the raw store):

| Dept | Reason | Events |
| --- | --- | --- |
| cards_disputes | fraud | 28 |
| loans | unsupported | 12 |
| cards_disputes | low_confidence | 3 |

## Clarification and unresolved intents

| Audit clarification reason | Count |
| --- | --- |
| card_kind_ambiguous | 37 |
| low_confidence | 5 |
| kb_clarification: fd | 23 |

| Unresolved intent | Calls |
| --- | --- |
| card_block_perm | 5 |
| balance_read | 2 |

## By language

| Lang | Calls | Contained | Containment % | Transfers | Avg clarifications | Avg turns |
| --- | --- | --- | --- | --- | --- | --- |
| hi | 117 | 71 | 60.7% | 43 | 0.56 | 2.62 |
| en | 7 | 3 | 42.9% | 3 | 0.14 | 1.43 |

## Cost per resolved call

**Status: NOT_DERIVABLE_FROM_STORE.** No cost, price, minute or INR field exists in the audit/friction store (or in the provider usage ledger).

Missing fields:
- interactions: no cost/price/minute column
- audit_entries: no cost/price column
- latency_spans: durations only, no tariff
- data/provider-usage.db: characters/units only, no INR price

Assumption memo (**ESTIMATE_FROM_ASSUMPTIONS_NOT_A_MEASUREMENT**, source: docs/final/BUSINESS-CASE.md (assumption ranges; the pilot replaces them)):

| Basis | Low (₹) | Mid (₹) | High (₹) |
| --- | --- | --- | --- |
| Per contained/resolved call (layer cost only) | 0.5 | 1.5 | 4 |
| Per transferred call (layer + handoff setup) | 8.5 | 31.5 | 104 |
| Blended per call | 3.47 | 12.63 | 41.1 |

## 90-day pilot KPI targets

Targets are copied from `docs/final/BUSINESS-CASE.md` §90-day pilot design. The demo store is not a pilot cohort and has no matched baseline, so no target can be marked met.

| KPI | Pilot target | Demo-store value | Status |
| --- | --- | --- | --- |
| Correct-outcome containment vs baseline | >= +3 percentage points | 59.7% contained (no baseline in the demo store) | NEEDS PILOT BASELINE |
| Unauthorized executed actions | zero | 32 verified action receipts; zero unauthorized is not provable from this store alone | NEEDS PILOT BASELINE |
| Repeat-contact rate | -10% relative | 97.6% repeat within 7d (no baseline in the demo store) | NEEDS PILOT BASELINE |
| Handoff setup minutes (median) | -20% median | NOT DERIVABLE from stored fields | NOT DERIVABLE (missing accepted-handoff timestamps / human-confirmed labels) |
| Scam-pause precision on human-confirmed labels | >= 85% | NOT DERIVABLE from stored fields | NOT DERIVABLE (missing accepted-handoff timestamps / human-confirmed labels) |
| p95 turn latency | within existing voice-AI budget | p95 e2e 146 ms across 443 spans (offline dev path) | PARTIAL (demo path only) |

## Honest limits

- Containment here means "no human transfer and a terminal AUreka outcome"; it is not proof the outcome was correct. Correct-outcome labels need human review.
- Repeat-contact rate is computed from the same pseudonymous customer id within 7 days; erased calls lose the pseudonym and drop out.
- The demo store comes from repeated rehearsal runs by a handful of synthetic callers, so its repeat rate reflects rehearsal repetition, not real customer behaviour.
- Cost per resolved call is NOT stored: no cost, price, minute or INR fields exist in interactions, audit_entries or latency_spans.
- The provider usage ledger (data/provider-usage.db) records characters/units but no INR tariff, so it cannot price a call either.
- Scam-pause precision and handoff setup minutes need human-confirmed labels and accepted-handoff timestamps that the store does not record.
- Latency spans come from the offline/dev demo path; they are not a live-speech p95 measurement.
- This is the demo/seed store, not a pilot cohort, so the pilot targets can only be shown as "needs baseline".
