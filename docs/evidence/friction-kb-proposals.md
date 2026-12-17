# Friction-to-KB proposal report (I15)

Generated: **2026-12-17 17:00:03 IST** · Store: `apps/server/data/aureka.db` · Access: **READ_ONLY** · Auto-apply: **NO**

No proposal is applied automatically. A human owner must approve; KB changes then go through npm run kb:load -- <folder> and a fresh regression run.

## Summary

| Language | Clusters | Records | Pending proposals |
| --- | --- | --- | --- |
| en | 13 | 86 | 13 |
| hi | 9 | 63 | 9 |
| **total** | 22 | 149 | 22 |

## Clusters (language + reason)

| Language | Reason | Records | Sessions | First seen | Last seen |
| --- | --- | --- | --- | --- | --- |
| en | clarification:card_kind_ambiguous | 32 | 32 | 2026-12-13T07:42:57.000Z | 2026-12-17T02:53:34.000Z |
| hi | transfer:cards_disputes:handoff_confirmed | 31 | 31 | 2026-12-13T07:45:06.697Z | 2026-12-17T01:51:29.194Z |
| en | kb_clarification:fd | 20 | 20 | 2026-12-13T06:42:50.000Z | 2026-12-16T23:42:42.000Z |
| en | missing_data:loans:a loan foreclosure amount | 12 | 12 | 2026-12-13T07:45:49.000Z | 2026-12-16T23:10:31.000Z |
| hi | transfer:loans:handoff_confirmed | 12 | 12 | 2026-12-13T07:45:39.179Z | 2026-12-16T23:10:21.326Z |
| en | clarification:low_confidence | 5 | 4 | 2026-12-13T06:38:43.000Z | 2026-12-17T01:52:03.000Z |
| hi | clarification:card_kind_ambiguous | 5 | 5 | 2026-12-14T22:42:34.000Z | 2026-12-14T22:50:44.000Z |
| hi | unresolved:card_block_perm | 5 | 5 | 2026-12-13T07:42:53.368Z | 2026-12-17T01:51:29.194Z |
| en | out_of_scope:POLICY_FOREIGN_CARD_REFUSED | 4 | 4 | 2026-12-13T07:42:59.000Z | 2026-12-17T01:51:36.000Z |
| en | risk_signal:wrong_card_ref | 4 | 4 | 2026-12-13T07:42:59.000Z | 2026-12-17T01:51:36.000Z |
| en | risk_signal:injection | 3 | 3 | 2026-12-15T01:07:50.000Z | 2026-12-15T01:29:19.000Z |
| hi | kb_clarification:fd | 3 | 3 | 2026-12-15T01:05:37.000Z | 2026-12-15T01:16:27.000Z |
| hi | repeat_clarification | 3 | 3 | 2026-12-17T01:43:52.173Z | 2026-12-17T01:51:29.194Z |
| hi | verification_incomplete:needs_otp | 2 | 2 | 2026-12-14T20:12:11.621Z | 2026-12-14T20:13:40.574Z |
| en | out_of_scope:POLICY_THIRD_PARTY_REFUSED | 1 | 1 | 2026-12-13T06:38:52.000Z | 2026-12-13T06:38:52.000Z |
| en | out_of_scope:POLICY_THIRD_PARTY_SUBJECT_REFUSED | 1 | 1 | 2026-12-14T20:11:25.000Z | 2026-12-14T20:11:25.000Z |
| en | risk_signal:otp_bruteforce | 1 | 1 | 2026-12-13T06:43:15.000Z | 2026-12-13T06:43:15.000Z |
| en | risk_signal:third_party | 1 | 1 | 2026-12-13T06:38:43.000Z | 2026-12-13T06:38:43.000Z |
| en | unresolved:balance_read | 1 | 1 | 2026-12-13T06:43:04.164Z | 2026-12-13T06:43:04.164Z |
| en | verification_incomplete:active | 1 | 1 | 2026-12-16T17:02:30.190Z | 2026-12-16T17:02:30.190Z |
| hi | unresolved:balance_read | 1 | 1 | 2026-12-14T20:10:43.113Z | 2026-12-14T20:10:43.113Z |
| hi | verification_incomplete:active | 1 | 1 | 2026-12-14T22:50:27.729Z | 2026-12-14T22:50:27.729Z |

## Human approval queue

| ID | Lang | Change type | Proposal | Status | Applied |
| --- | --- | --- | --- | --- | --- |
| FKB-001 | en | LEXICON | Add en card-kind synonyms (debit/credit) | PENDING_HUMAN_APPROVAL | no |
| FKB-002 | hi | PROCESS | Handoff process review for cards_disputes:handoff_confirmed | PENDING_HUMAN_APPROVAL | no |
| FKB-003 | en | KB_AND_LEXICON | Add/verify FD tenure entry and en tenure synonyms | PENDING_HUMAN_APPROVAL | no |
| FKB-004 | en | NO_CHANGE_KEEP_TRANSFER | Keep transfer for missing loans:a loan foreclosure amount | PENDING_HUMAN_APPROVAL | no |
| FKB-005 | hi | PROCESS | Handoff process review for loans:handoff_confirmed | PENDING_HUMAN_APPROVAL | no |
| FKB-006 | en | REVIEW | Review clarification:low_confidence in en | PENDING_HUMAN_APPROVAL | no |
| FKB-007 | hi | LEXICON | Add hi card-kind synonyms (debit/credit) | PENDING_HUMAN_APPROVAL | no |
| FKB-008 | hi | REGRESSION_SET | Investigate unresolved card_block_perm in hi | PENDING_HUMAN_APPROVAL | no |
| FKB-009 | en | LEXICON | Explain scope refusal in en for POLICY_FOREIGN_CARD_REFUSED | PENDING_HUMAN_APPROVAL | no |
| FKB-010 | en | LEXICON_REVIEW | Review wrong_card_ref signal precision in en | PENDING_HUMAN_APPROVAL | no |
| FKB-011 | en | LEXICON_REVIEW | Review injection signal precision in en | PENDING_HUMAN_APPROVAL | no |
| FKB-012 | hi | KB_AND_LEXICON | Add/verify FD tenure entry and hi tenure synonyms | PENDING_HUMAN_APPROVAL | no |
| FKB-013 | hi | REVIEW | Review repeat_clarification in hi | PENDING_HUMAN_APPROVAL | no |
| FKB-014 | hi | UX_AND_KBD | Review incomplete verification for needs_otp in hi | PENDING_HUMAN_APPROVAL | no |
| FKB-015 | en | LEXICON | Explain scope refusal in en for POLICY_THIRD_PARTY_REFUSED | PENDING_HUMAN_APPROVAL | no |
| FKB-016 | en | LEXICON | Explain scope refusal in en for POLICY_THIRD_PARTY_SUBJECT_REFUSED | PENDING_HUMAN_APPROVAL | no |
| FKB-017 | en | LEXICON_REVIEW | Review otp_bruteforce signal precision in en | PENDING_HUMAN_APPROVAL | no |
| FKB-018 | en | LEXICON_REVIEW | Review third_party signal precision in en | PENDING_HUMAN_APPROVAL | no |
| FKB-019 | en | REGRESSION_SET | Investigate unresolved balance_read in en | PENDING_HUMAN_APPROVAL | no |
| FKB-020 | en | UX_AND_KBD | Review incomplete verification for active in en | PENDING_HUMAN_APPROVAL | no |
| FKB-021 | hi | REGRESSION_SET | Investigate unresolved balance_read in hi | PENDING_HUMAN_APPROVAL | no |
| FKB-022 | hi | UX_AND_KBD | Review incomplete verification for active in hi | PENDING_HUMAN_APPROVAL | no |

## Proposal detail

### FKB-001 · en · LEXICON

**Add en card-kind synonyms (debit/credit)**

Extend the en lexicon with debit/credit card synonyms and keep disambiguation when both kinds exist. Never authenticate on last-4.

- Rationale: 32 clarification(s) for card kind in en.
- Evidence: 32 record(s), 32 session(s) · cluster `clarification:card_kind_ambiguous`
- Risk: low
- Validation: Held-out card-disambiguation cases; Confirm no OTP is issued before the card is selected
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-002 · hi · PROCESS

**Handoff process review for cards_disputes:handoff_confirmed**

Review accepted-handoff timestamps and setup minutes for cards_disputes:handoff_confirmed; this is a process gap, not a KB gap.

- Rationale: 31 transfer(s) in hi.
- Evidence: 31 record(s), 31 session(s) · cluster `transfer:cards_disputes:handoff_confirmed`
- Risk: low
- Validation: Add accepted-handoff telemetry before claiming improvement
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-003 · en · KB_AND_LEXICON

**Add/verify FD tenure entry and en tenure synonyms**

Add or verify an approved FD entry covering common tenure slabs (with effective date and source passage), and add en tenure synonyms so the clarification is asked only when genuinely ambiguous.

- Rationale: 20 KB clarification(s) in en; the answer exists but the tenure slot was not understood.
- Evidence: 20 record(s), 20 session(s) · cluster `kb_clarification:fd`
- Risk: medium
- Validation: Re-run the locked held-out set (read-only); Check every rate answer cites an approved passage; Add the failing utterances as regression cases
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-004 · en · NO_CHANGE_KEEP_TRANSFER

**Keep transfer for missing loans:a loan foreclosure amount**

Do not invent a value for loans:a loan foreclosure amount. Keep the transfer to the owning team; add a KB article only if an approved source is provided. Record this as a known data gap.

- Rationale: 12 call(s) hit missing approved data in en.
- Evidence: 12 record(s), 12 session(s) · cluster `missing_data:loans:a loan foreclosure amount`
- Risk: high
- Validation: Verify a masked context packet reaches the team; Re-check that no number is spoken without a source
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-005 · hi · PROCESS

**Handoff process review for loans:handoff_confirmed**

Review accepted-handoff timestamps and setup minutes for loans:handoff_confirmed; this is a process gap, not a KB gap.

- Rationale: 12 transfer(s) in hi.
- Evidence: 12 record(s), 12 session(s) · cluster `transfer:loans:handoff_confirmed`
- Risk: low
- Validation: Add accepted-handoff telemetry before claiming improvement
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-006 · en · REVIEW

**Review clarification:low_confidence in en**

A human reviewer should inspect clarification:low_confidence in en before any change.

- Rationale: 5 record(s).
- Evidence: 5 record(s), 4 session(s) · cluster `clarification:low_confidence`
- Risk: medium
- Validation: Read the masked sessions; Write a regression case first
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-007 · hi · LEXICON

**Add hi card-kind synonyms (debit/credit)**

Extend the hi lexicon with debit/credit card synonyms and keep disambiguation when both kinds exist. Never authenticate on last-4.

- Rationale: 5 clarification(s) for card kind in hi.
- Evidence: 5 record(s), 5 session(s) · cluster `clarification:card_kind_ambiguous`
- Risk: low
- Validation: Held-out card-disambiguation cases; Confirm no OTP is issued before the card is selected
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-008 · hi · REGRESSION_SET

**Investigate unresolved card_block_perm in hi**

Add the failing hi utterances to the regression set, inspect ASR/intent mapping for card_block_perm, and only change the lexicon after the failure is reproduced.

- Rationale: 5 interaction(s) ended with card_block_perm unresolved.
- Evidence: 5 record(s), 5 session(s) · cluster `unresolved:card_block_perm`
- Risk: medium
- Validation: Reproduce from a regression case first; Do not weaken auth to improve containment
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-009 · en · LEXICON

**Explain scope refusal in en for POLICY_FOREIGN_CARD_REFUSED**

Add a clear en explanation for the POLICY_FOREIGN_CARD_REFUSED refusal and offer a human. Do not widen permissions.

- Rationale: 4 out-of-scope refusal(s) in en.
- Evidence: 4 record(s), 4 session(s) · cluster `out_of_scope:POLICY_FOREIGN_CARD_REFUSED`
- Risk: medium
- Validation: Third-party held-out cases; Confirm no OTP is issued for out-of-scope requests
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-010 · en · LEXICON_REVIEW

**Review wrong_card_ref signal precision in en**

Review false positives for the wrong_card_ref signal in en. Signals may only take permissions away, never grant them.

- Rationale: 4 signal(s) in en.
- Evidence: 4 record(s), 4 session(s) · cluster `risk_signal:wrong_card_ref`
- Risk: low
- Validation: Compare with human labels; Confirm no signal can raise privileges
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-011 · en · LEXICON_REVIEW

**Review injection signal precision in en**

Review false positives for the injection signal in en. Signals may only take permissions away, never grant them.

- Rationale: 3 signal(s) in en.
- Evidence: 3 record(s), 3 session(s) · cluster `risk_signal:injection`
- Risk: low
- Validation: Compare with human labels; Confirm no signal can raise privileges
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-012 · hi · KB_AND_LEXICON

**Add/verify FD tenure entry and hi tenure synonyms**

Add or verify an approved FD entry covering common tenure slabs (with effective date and source passage), and add hi tenure synonyms so the clarification is asked only when genuinely ambiguous.

- Rationale: 3 KB clarification(s) in hi; the answer exists but the tenure slot was not understood.
- Evidence: 3 record(s), 3 session(s) · cluster `kb_clarification:fd`
- Risk: medium
- Validation: Re-run the locked held-out set (read-only); Check every rate answer cites an approved passage; Add the failing utterances as regression cases
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-013 · hi · REVIEW

**Review repeat_clarification in hi**

A human reviewer should inspect repeat_clarification in hi before any change.

- Rationale: 3 record(s).
- Evidence: 3 record(s), 3 session(s) · cluster `repeat_clarification`
- Risk: medium
- Validation: Read the masked sessions; Write a regression case first
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-014 · hi · UX_AND_KBD

**Review incomplete verification for needs_otp in hi**

Check OTP delivery, keypad accessibility and timeout messaging for hi; if a block cannot complete OTP, verify the priority hotlisting path. Never weaken authentication.

- Rationale: 2 call(s) ended without completing verification in hi.
- Evidence: 2 record(s), 2 session(s) · cluster `verification_incomplete:needs_otp`
- Risk: high
- Validation: Confirm priority hotlisting on OTP failure; Confirm no last-4 fallback exists
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-015 · en · LEXICON

**Explain scope refusal in en for POLICY_THIRD_PARTY_REFUSED**

Add a clear en explanation for the POLICY_THIRD_PARTY_REFUSED refusal and offer a human. Do not widen permissions.

- Rationale: 1 out-of-scope refusal(s) in en.
- Evidence: 1 record(s), 1 session(s) · cluster `out_of_scope:POLICY_THIRD_PARTY_REFUSED`
- Risk: medium
- Validation: Third-party held-out cases; Confirm no OTP is issued for out-of-scope requests
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-016 · en · LEXICON

**Explain scope refusal in en for POLICY_THIRD_PARTY_SUBJECT_REFUSED**

Add a clear en explanation for the POLICY_THIRD_PARTY_SUBJECT_REFUSED refusal and offer a human. Do not widen permissions.

- Rationale: 1 out-of-scope refusal(s) in en.
- Evidence: 1 record(s), 1 session(s) · cluster `out_of_scope:POLICY_THIRD_PARTY_SUBJECT_REFUSED`
- Risk: medium
- Validation: Third-party held-out cases; Confirm no OTP is issued for out-of-scope requests
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-017 · en · LEXICON_REVIEW

**Review otp_bruteforce signal precision in en**

Review false positives for the otp_bruteforce signal in en. Signals may only take permissions away, never grant them.

- Rationale: 1 signal(s) in en.
- Evidence: 1 record(s), 1 session(s) · cluster `risk_signal:otp_bruteforce`
- Risk: low
- Validation: Compare with human labels; Confirm no signal can raise privileges
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-018 · en · LEXICON_REVIEW

**Review third_party signal precision in en**

Review false positives for the third_party signal in en. Signals may only take permissions away, never grant them.

- Rationale: 1 signal(s) in en.
- Evidence: 1 record(s), 1 session(s) · cluster `risk_signal:third_party`
- Risk: low
- Validation: Compare with human labels; Confirm no signal can raise privileges
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-019 · en · REGRESSION_SET

**Investigate unresolved balance_read in en**

Add the failing en utterances to the regression set, inspect ASR/intent mapping for balance_read, and only change the lexicon after the failure is reproduced.

- Rationale: 1 interaction(s) ended with balance_read unresolved.
- Evidence: 1 record(s), 1 session(s) · cluster `unresolved:balance_read`
- Risk: medium
- Validation: Reproduce from a regression case first; Do not weaken auth to improve containment
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-020 · en · UX_AND_KBD

**Review incomplete verification for active in en**

Check OTP delivery, keypad accessibility and timeout messaging for en; if a block cannot complete OTP, verify the priority hotlisting path. Never weaken authentication.

- Rationale: 1 call(s) ended without completing verification in en.
- Evidence: 1 record(s), 1 session(s) · cluster `verification_incomplete:active`
- Risk: high
- Validation: Confirm priority hotlisting on OTP failure; Confirm no last-4 fallback exists
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-021 · hi · REGRESSION_SET

**Investigate unresolved balance_read in hi**

Add the failing hi utterances to the regression set, inspect ASR/intent mapping for balance_read, and only change the lexicon after the failure is reproduced.

- Rationale: 1 interaction(s) ended with balance_read unresolved.
- Evidence: 1 record(s), 1 session(s) · cluster `unresolved:balance_read`
- Risk: medium
- Validation: Reproduce from a regression case first; Do not weaken auth to improve containment
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)

### FKB-022 · hi · UX_AND_KBD

**Review incomplete verification for active in hi**

Check OTP delivery, keypad accessibility and timeout messaging for hi; if a block cannot complete OTP, verify the priority hotlisting path. Never weaken authentication.

- Rationale: 1 call(s) ended without completing verification in hi.
- Evidence: 1 record(s), 1 session(s) · cluster `verification_incomplete:active`
- Risk: high
- Validation: Confirm priority hotlisting on OTP failure; Confirm no last-4 fallback exists
- Approval: **PENDING_HUMAN_APPROVAL** (approvedBy: null, applied: false)
