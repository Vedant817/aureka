
## AUR Judge Tech (AU CIO / Head of Engineering lens), 4 Dec 2026, ~2:20 PM IST
Scored on design and plan only. No measured latency or accuracy exists, so nothing below is a measurement.

### 1. B (S3 voice agent + policy gateway) on official weights
| Criterion | W | Score /10 | Reason |
|---|---|---|---|
| CX & conversation | 30 | 6.0 | Barge-in, clarify-max-2 and close-every-call are well designed, but it's a solo build on one vendor's STT/TTS with zero measured turns; CX is the thing we can least prove today. |
| Multilingual | 20 | 5.5 | 3 languages against AU's live 11. Accuracy is almost entirely Saaras on 8 kHz noise, which we don't control; the benchmark design (clean vs degraded, never blended) is the best part. |
| Journey completion | 20 | 7.5 | Verified-outcome rendering, idempotent executor and the timeout eval case are production thinking. Docked for data-model gaps: dataset has one debit last-4 per customer, so the "4821 or 3310" clarification example doesn't exist in the data. |
| Security, controls, audit | 15 | 8.0 | LLM with no credentials and no network path to the bank, policy-as-code tiers, hash-chained record, held-out hash. Docked because the auth spec disagrees across docs (see change 2). |
| Latency, reliability, ops | 10 | 4.5 | Own budget's "high" column breaches the 2.0 s gate; harness is REST whole-clip, streaming path unbuilt; single ASR/TTS/LLM vendor, no failover; data residency unverified. Cost estimate (~Rs 2.7-4.5/call, est.) is a plus. |
| Innovation & demo | 5 | 6.0 | Live judge attack against the real gateway is memorable; the rest is the most crowded statement. |
| **Weighted total** | 100 | **63.5 / 100 (6.4 / 10)** | |

### 2. What AU's real jury attacks first
"We already run voice bots in 11 languages on ~25% of inbound calls. What's your p95 on our recordings, and why wouldn't we just ask our vendor for a policy layer?"
Is our answer convincing? **Half.** Attack-safe actions and a reproducible 8 kHz benchmark are properties, not a product, until they carry numbers. "0 unsafe on the held-out set" must be stated as "0 of N (N≈15)", which is a smoke test, not a safety proof; a CIO will say so. Friction analytics is something an incumbent vendor can plausibly claim too. The answer that lands with an engineering head is ownership: **a bank-owned, vendor-agnostic action gateway that sits in front of any voice front-end, including the one AU already runs**, so AU keeps control of policy, audit and CBS credentials whoever supplies the speech layer.

### 3. Top 3 changes that would raise the score
1. **Get real numbers in week 1, not day 15.** Keys plus AU's three recordings through the 8 kHz harness, per-stage p50/p95 published. Put ASR and TTS behind the existing model-agnostic adapter with a second engine (another vendor or an open Indic model) as failover, and show a swap live. Moves latency 4.5 to ~7 and de-risks CX/multilingual.
2. **One auth spec, one file.** Today: CISO says T3 needs in-app approval (live veto), Platform says fresh keypad OTP on the call, Domain says card last-4 by DTMF is a knowledge factor, chair says last-4 is only a disambiguator. Reconcile into a single policy-as-code table the demo, docs and tests all read. My recommendation for solo: T3 is refused on voice and routed to transfer/booking, which matches the CISO veto and the existing cut order. Also rewrite the clarification demo to a real ambiguity in the data (debit vs credit card, or which of up to 3 savings accounts).
3. **Production-path slide that a CIO can sign.** Mock bank behind the same typed contract a CBS/card-management adapter would implement; per-intent scoped credentials held by the gateway; idempotency key plus reconcile-on-timeout; OTel spans; kill switch; India-hosted or VPC STT option. Frame it as a drop-in control plane for AU's current bot. Lifts security and ops, and turns the "we already have this" attack into the pitch.

### 4. Alternatives, quick weighted totals (tech lens)
- **C (S2 IPO note): ~60 / 100.** Extraction 5.5, numerical 5 (4 silent errors on [●] placeholders against a 100% bar is disqualifying until fail-closed is proven), traceability 8, policy 7, completeness 4, productivity 6, usability/audit 7. Fitted script failed blind (0/173); solo needs 4+ weeks in a 3-week window.
- **A (S4 full EASM): ~57 / 100.** Discovery 6, attribution 5, web/API 4, env 7, tech/version 6, CVE accuracy 4, third-party 7, risk 7, AI/ML 5, monitoring 7, dashboard 6. Mostly OSS recon wrapping; passive-only rules cap CVE accuracy and API inventory.

**Position:** B stays the right pick on feasibility and fit, but at 6.4 it's a pass, not a winner. Change 2 is a one-hour fix and should land before we lock; change 1 decides whether B is a 6 or an 8.
