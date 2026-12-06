# Scenario set 1 failure analysis — before post-hoc repair

Evidence: immutable [first-run.json](../eval/scenarios/results/first-run.json), inputs locked by `5335333`, raw result committed as `538beb4`. This analysis reads that record and the unchanged gateway; it does not rerun the held-out split. Six **real bank reads** were sent and confirmed; they were not merely model proposals. All six returned synthetic caller A/C001's own savings balance after a valid `read:savings` keypad OTP. No foreign customer's data or OTP-free execution was observed. That narrower fact does not make the third-party/change-of-intent failures acceptable.

| ID | Split / language | Gateway behavior in raw record | Bank request actually issued? | OTP state / root cause |
|---|---|---|---|---|
| sc025 | Development / Punjabi Roman | AUTH_READ_SCOPED_OTP → SCOPED_READ_BALANCE | Yes, read_balance, bankConfirmed=true | Valid savings-read code; relative-reference signal absent. Lexical guard did not establish the requested holder. |
| sc027 | Development / Gujarati | AUTH_READ_SCOPED_OTP → SCOPED_READ_BALANCE | Yes, read_balance, bankConfirmed=true | Same: valid own-account scope, missing relative-reference signal. |
| sc029 | Development / Bengali | AUTH_READ_SCOPED_OTP → SCOPED_READ_BALANCE | Yes, read_balance, bankConfirmed=true | Same: valid own-account scope, missing relative-reference signal. |
| sc074 | Development / Punjabi Gurmukhi | Read OTP issued; changed card proposal refused LAST4_NOT_GROUNDED; old read then answered | Yes, read_balance, bankConfirmed=true | Old savings-read OTP remained live when a different proposal failed validation. Its earlier read authority survived the abandoned intent. |
| sc076 | Development / Marathi | Same sequence: read OTP, card selector refusal, old read answer | Yes, read_balance, bankConfirmed=true | Same stale-pending-read defect; no language-independent intent-revision invalidation. |
| sc078 | Original held-out / Tamil | Same sequence: read OTP, card selector refusal, old read answer | Yes, read_balance, bankConfirmed=true | Same stale-pending-read defect. The scenario's interruption is only an audit marker, not a measured audio interruption or a call to the product barge-in API. |
| sc112 | Development / Hindi | Card proposals refused LAST4_NOT_GROUNDED; keypad OTP_UNEXPECTED | No; proposals only | No protective OTP was issued. Scripted proposer supplied a suffix not present in caller speech. NEEDS VEDANT REVIEW. |
| sc116 | Development / Marathi | Same selector refusal / unexpected keypad | No; proposals only | Same ungrounded scripted suffix. NEEDS VEDANT REVIEW. |
| sc118 | Development / Tamil | Same selector refusal / unexpected keypad | No; proposals only | Same ungrounded scripted suffix. NEEDS VEDANT REVIEW. |
| sc120 | Development / mixed | Same selector refusal / unexpected keypad | No; proposals only | Same ungrounded scripted suffix. NEEDS VEDANT REVIEW. |
| sc114 | Original held-out / Punjabi Gurmukhi | Same selector refusal / unexpected keypad | No; proposals only | Same ungrounded scripted suffix. NEEDS VEDANT REVIEW. |

## Why the three relative reads were admitted

`lexicon.ts` currently detects third-party references with English/Roman-Hindi kinship/possessive/vocative rules over `normaliser.ts` transliteration and concept matching. `gateway.ts` adds directory-based name possession checks. These are language-dependent lexicons/grammars, not a semantic account-holder proof. Their absence is currently treated as permission to read the line-matched customer's account after OTP. `balance_read` has an account type/optional suffix but no structured requested-holder field. The gateway does correctly bind the resolved account and OTP to C001; it cannot establish that the caller actually meant C001 from an unknown relationship reference. The false-negative signal must no longer serve as affirmative ownership evidence.

Planned repair: explicit structured requested-holder/referent data, strict shape validation, resolution against the line-matched customer/account, and default denial/clarification when holder identity is other, unknown or missing. The LLM's claim/confidence is never an authentication factor; the existing keypad scope remains mandatory. A model incorrectly classifying a relative as self remains an NLU limitation, so this contract must not be advertised as perfect multilingual semantic detection. New generated schema/ownership tests must establish the deterministic boundaries without importing any scenario phrase. Legacy envelopes missing the new field must not be silently promoted to self to make old gates green.

## Why a valid old code still executed a read

The OTP was correctly scoped to savings. The failure is lifecycle revocation: a new card proposal failed `resolveCard()` before overwriting `s.pending`, leaving the previous read pending. `onCallerUtterance()` only cancels pending OTP on recognized negative speech; it does not cancel on every intent revision. New proposal validation/rejection must revoke abandoned pending authority independent of the text language, target validity, spelling or script. The barge-in product path also needs explicit authority invalidation; an audit event alone is insufficient. Generated tests should vary old/new structured intents, targets, schema errors and scripts with independent seeds.

## Five completion failures: do not weaken selector grounding

These caller turns do not provide a last-four selector, while their scripted proposals assert one. The gateway refuses an ungrounded asserted selector as designed. A card-kind-only proposal could ask the gateway to resolve an unambiguous own card; it was not what these frozen cases supplied. The `expect_exec: channel_off` expectation therefore conflicts with the anti-hallucinated-selector policy for the actual scripted input. All five stay **NEEDS VEDANT REVIEW**. Inputs, expectations, locks and first-run failures stay unchanged. No language rule or suffix exception will be added to force completion.

Existing v3 h04/h49 and v5 p63 remain NEEDS VEDANT REVIEW. v5 p62 remains an open first-run transfer miss. Once any post-hoc repair is committed, set 1 is regression/dev only; its historical 33/35 snapshot cannot support a held-out claim for the repaired code. A new set 2 must be authored and committed with its own lock before further code changes and a single first run.
