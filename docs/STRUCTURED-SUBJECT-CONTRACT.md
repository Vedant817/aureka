# Requested-holder contract — post-hoc version 2

This is a post-hoc repair motivated by scenario set 1. Its inputs/results are now regression/dev only. No frozen input, expectation or first-run result was edited. The new field is a proposal, never an authentication factor:

```json
{"intent":"balance_read","slots":{"account":"savings"},"session_id":"<current>","subject":{"holder":"self","customer_ref":"<line-matched reference>"}}
```

Personal reads require a strictly validated subject, holder self and a reference equal to the gateway's line-matched customer. Missing, unknown, other, mismatched, malformed or extra-field declarations fail closed before OTP issuance/read dispatch. Account suffixes are independently resolved against the caller's actual accounts; a subject claim cannot select another customer's resource. Rejected subjects/schema clear prior read scopes. An unchanged, verified self scope remains reusable within its configured TTL. The OTP/read-back ladder remains mandatory; no model confidence or authenticated assertion grants authority.

Card controls retain deterministic resolved-card ownership, selector grounding, scoped OTP, read-back and reversal/terminal checks. A supplied card subject must match the caller too. Protective proposals without this new read-specific field gain no read authority. Public KB and human transfer remain available without holder metadata.

Real LLM prompts request a separate holder classification and unknown on ambiguity. Model replies missing the field are **not repaired to self**. Structure cannot prove that a model understood a relative reference: a false self declaration can still misroute a request to the caller's own authenticated account. Foreign-account access stays blocked by resource resolution; perfect semantic relative refusal is not claimed. That limitation needs new unseen live evidence.

OFFLINE_DEV is a labelled rule-based compatibility proposer: already-routed personal operations declare the supplied caller record. This is a rule-based assumption, not multilingual relationship understanding. It is not real NLU acceptance; real model replies receive no compatibility inference.

Unit fixture envelopes gained untrusted holder metadata from their existing synthetic session, including the intent-pair property fixture. **Assertions, expected outputs and caller phrases are unchanged.** Frozen corpora/runners were not enriched; legacy personal-read envelopes missing the field may fail benign completion gates. That is reported, not waived or retrofitted into held-out data.

Generated evidence: 144 script/read/declaration combinations with positive controls plus 36 cross-customer account-resolution combinations, seed `0x581c2a97`. Revocation generation remains 144 + 24, seed `0x4c1d8e27`. Generated characters are independent of all eval/scenario phrases. No new language keyword list, kinship alias, script exception or case suffix was added.
