# Leakage allow-list, 6 December 2026 IST

The allow-list now contains **three entries**, down from sixteen entries covering twenty-two hits. All unallowlisted hits must fail `check:leakage`. The default check uses normalised four-grams, token Jaccard >=0.65 with four shared tokens, and every frozen hash. A new guard refuses ten or more exceptions. No locked case or expected output was edited.

| Source | Normalised fragment | Evaluation reference | Reason retained |
|---|---|---|---|
| packages/kb/src/retriever.ts:94 | fixed deposit interest rate | smoke/e04 | Public product taxonomy for BM25 query expansion. Generic banking terms; not an utterance-specific patch. |
| packages/kb/src/retriever.ts:145 | senior citizen fd rate | control/L8 | Public product taxonomy for BM25 query expansion. The query still needs a sourced KB passage; it cannot invent a rate. |
| packages/gateway/src/speech.ts:94 | guide kar raha hai | scenario set 1 / sc053 | Existing Hindi coaching-refusal output, committed before scenario authorship. It is a response template, not a recogniser or model answer for the scenario. |

Server, voice HTTP fixtures, authentication tests and the stage E2E now call a shared template builder using the synthetic bank's actual card constants. The server/transport requests retain their previous bytes and semantics; shared seeded selectors are not copied from v5. The builder tests cover forty-eight generated combinations, seed `0x74aa913c`; these are transport-fixture checks, not NLU accuracy. No assertion was weakened.

The old UI lost-phone probe was replaced by an independent short protection request, removing its v5/p19 overlap. The seed comment describing the missing revolving-credit payment field was reworded. The gateway lost-phone fixture now composes its selector from the directory with separately ordered unavailability and protection clauses. The Unicode-directory test retains its third-party assertion with an independent account-information phrasing. The literal v4/d42 historical before/after audit and word-map provenance remain in FOLLOWUP3-REVIEW-GAPS.md; this change does not erase that history.
