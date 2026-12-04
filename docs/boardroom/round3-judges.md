
## Chair — AUR CEO (4 Dec 2026, ~2:20 PM IST). Scored on design and plan only; no measured numbers exist.
### B on UC3 official weights
| Criterion | W | Score /10 | Reason |
|---|---|---|---|
| CX & conversation | 30 | 6 | Barge-in, clarification and recovery are designed but unproven; naturalness depends on vendor TTS/ASR we don't control. |
| Multilingual | 20 | 6 | English/Hindi/Hinglish fully benchmarked is honest, but AU's live bot does 11 languages; the code-mixed 8 kHz benchmark is the credit. |
| Journey completion | 20 | 8 | All four required calls covered with domain-correct flows (permanent block on misuse, temp block + ECOM for lost card, disputes transfer with txn ID + timestamp). |
| Security/controls/audit | 15 | 9 | Gateway the model can't bypass, OTP never reaches the AI, held-out attack set, audit trail. Best-in-class on paper. |
| Latency/ops | 10 | 5 | Cascade ASR→LLM→TTS with no measurement yet; the p95 ≤2.0 s gate is unrun. |
| Innovation/demo | 5 | 6 | Live attack-under-demo and friction analytics are memorable; voice agent itself is not novel. |
| **Weighted** | | **6.75** | |

### What AU's jury attacks first
"Our GreyLabs bot already does 11 languages on ~25% of inbound — why yours?" Our current answer (attack-safe actions, 0 unsafe on held-out, reproducible Hinglish benchmark, friction analytics) is convincing on the 15% security slice and on credibility, but NOT on the 30% CX slice: they will judge naturalness against a production system. Fix the framing: we don't replace their voice bot, we are the controlled-action and measurement layer for card servicing that can sit behind any voice vendor, theirs included.

### Top 3 changes that raise the score
1. Measure latency this weekend and design for it: streaming ASR, short confirmations, first-byte TTS, honest filler. Turns the weakest 10% into evidence.
2. Vendor-agnostic gateway: show the same journeys running with two different STT/TTS providers swapped by config. Answers "why not GreyLabs" and lifts innovation + ops.
3. Tie friction analytics to an AU KPI: unresolved/high-friction journeys and repeat-call rate per intent from the provided data, so ops sees where containment can rise beyond 25%. Plus let a judge play the fraudster live.

### Quick comparison
- C (S2 IPO, UC2 weights): extraction 6, numerical 7, traceability 8, policy 8, completeness 4, productivity 4, usability 6 → **~6.4**. Unflagged accuracy 98.5% (AI-checked) but 67.5% flagged on unseen Paras and 4 silent [●] errors; productivity claim not defensible yet.
- A (S4 EASM, UC4 weights): ~**5.5–6.0**. Broad but commodity recon; weak CVE accuracy and API inventory under passive-only rules; differentiator in ~20–30% of weight.
Chair view: B stays the pick, but by a narrow margin, and only with change #2 in the pitch.
## AUR Judge Business (AU business head: retail banking, CX, digital), ~2:25 PM IST

### 1. B (S3 voice agent + policy gateway), official UC3 weights
| Criterion | W | Score /10 | Weighted | Reason |
|---|---|---|---|---|
| CX & conversation quality | 30 | 6.5 | 19.5 | The design closes every call with an answer, an action or a transfer, and has barge-in and ask-don't-guess clarification. But how natural it sounds rests on vendor ASR/TTS and latency we haven't measured, and it's a solo build. |
| Multilingual understanding | 20 | 6.0 | 12.0 | Only English, Hindi and Hinglish are benchmarked, and Tamil is dropped. AU's base is semi-urban Rajasthan, MP and Maharashtra, where the real test is regionally accented Hindi on 8 kHz lines, and the plan doesn't target that yet. |
| Banking outcome & journey completion | 20 | 8.0 | 16.0 | This is the strongest part. The flows are domain-correct: permanent block on misuse, temporary block plus ECOM off for a lost card, dispute handoff with txn ID and timestamp, a multi-account prompt, and no invented min-due or foreclosure figure. |
| Security, controls & audit | 15 | 8.5 | 12.75 | The gateway is something a bank business head can sign off on: the AI can't bypass it, no OTP ever reaches the AI, and success is spoken only after the mock bank confirms the state. |
| Latency, reliability & ops | 10 | 5.0 | 5.0 | Nothing is measured yet, the 2.0 s p95 gate is still open, and there's no cost-per-resolved-call estimate. |
| Innovation & demo | 5 | 5.0 | 2.5 | Friction analytics is useful to ops but won't make anyone gasp. The live judge attack helps. |
| **Total** | 100 | | **67.75** | |

### 2. What AU's jury attacks first
"We already run 11-language voice bots on ~25% of inbound. Why do we need yours, and what does it save us?" A business head asks about containment, AHT and cost per call before asking about safety.
Is our answer convincing? Only partly. "Attack-safe actions, 0 unsafe on held-out, 8 kHz Hinglish benchmark" is the entry ticket for any bank AI vendor pitch, and AU's incumbent vendor will claim the same, so it won't differentiate us. Friction analytics is our best business answer because it tells AU why the other ~75% of inbound calls still reach humans or IVR, and which intents to automate next. Lead with it. Never claim AU's current bot can't do card controls; we don't know that.

### 3. Top 3 changes that would raise the score
1. **Pitch it as a complement to AU's current bot, not a replacement.** Present the policy gateway, benchmark harness and friction DB as a vendor-agnostic layer that sits behind whichever voice bot AU runs, with a published action/read contract. AU won't rip out a live vendor, but it will adopt a control-and-measurement layer. That answers "we already have this" and lifts adoption.
2. **Build a KPI slide on measured numbers only.** Show containment rate on the 4 required journeys from our own benchmark, clarification turns per call, transfer rate by reason, and a cost-per-resolved-call formula whose inputs are public vendor per-minute prices, each labelled as an assumption. Give no AU figures we don't have. Add customer value too: a time-stamped fraud report at the disputes handoff, which matters for the customer's liability window.
3. **Fit the demo to AU's actual customers.** Use a vehicle-loan or MSME customer speaking Hinglish with a regional accent, with regionally accented Hindi clips in the benchmark instead of a smoke-test regional language. Make the callback path for feature-phone customers with no app first-class. That's who AU serves, and the jury will notice.

### 4. Quick comparison
- **C (S2 IPO note): ~59/100.** Extraction 5, Numerical 6, Traceability 8, Policy 6, Completeness 4, Productivity 5, Usability/audit 7. A real productivity gain, but for a small internal DCM team rather than AU's customer base, and coverage on an unseen RHP is weeks away.
- **A (S4 EASM): ~62.5/100.** Discovery 6, Attribution 6, Inventory 4, Env 7, Tech 6, CVE 6, Third-party 8, Risk prio 8, AI 5, Monitoring 7, Dashboard 7. It's timely after the Nov 2 third-party incident, but it's an internal security tool, ~70% of the weight is commodity recon, and there's no customer-facing value.
- **Verdict:** B is the right pick on business value, but only if it's positioned as a layer AU's existing bot gains, not a rival bot.

## Judge Innovation — external fintech/AI investor lens (4 Dec 2026, ~2:25 PM IST). Design and plan only; no measured numbers exist, none invented.
### B on UC3 official weights
| Criterion | W | Score /10 | Reason |
|---|---|---|---|
| CX & conversation | 30 | 6 | Flows are well designed, but the voice the jury hears is a vendor's (ASR/TTS); next to AU's production bot, nothing here sounds different yet. |
| Multilingual | 20 | 5 | Three languages against a live 11-language incumbent. The 8 kHz code-mixed benchmark is good hygiene, not a capability edge. |
| Journey completion | 20 | 7 | Domain-correct (permanent vs temporary block, disputes handoff with txn ID + timestamp), but every serious team will cover the four required calls. |
| Security/controls/audit | 15 | 8 | The one place we are genuinely different: a gateway the model can't bypass, spoken-OTP invalidation, audit-chain verify. Unproven until attacked live. |
| Latency/ops | 10 | 5 | Cascade pipeline, p95 gate unrun; a slow turn on stage kills the wow regardless of design. |
| Innovation/demo | 5 | 6 | A voice agent is not novel in 2026. "The AI tried, the bank said no" is novel, if we make it visible. |
| **Weighted** | | **6.2** | |

### What AU's jury attacks first
"GreyLabs already does this in 11 languages on ~25% of our calls; what's new?" Our answer is half-convincing. (a) "0 unsafe on the held-out set" is self-graded on our own set; a jury discounts any number the team wrote the test for. (b) Friction analytics is table stakes: every contact-centre AI vendor sells conversation analytics, so it earns no originality credit and I'd stop leading with it. (c) The 8 kHz benchmark proves rigour, not superiority. What *is* convincing: the gateway as a bank-owned policy layer. I agree with the Chair's vendor-agnostic reframe; the innovation case only lands if the jury sees the model being overruled, not just a green tick.

### Top 3 changes that raise the score (innovation / memorability)
1. **Make the gateway visible: a split-screen "intent vs. verdict" trace.** Left pane: what the LLM proposed (e.g. after a prompt-injection, "block card ending 4417" for someone else). Right pane: the gateway's decision, the rule that fired, and the signed audit receipt. This is the single image judges will remember from 40+ submissions.
2. **Jury-graded, not self-graded, attacks.** Publish the hash of the held-out attack suite before the finale, then invite judges to improvise attacks on the call. Finish with the spoken-OTP beat: caller blurts an OTP, the bot cuts in, scrubs it, marks it compromised. Nobody else will demo that.
3. **One hard code-mixed moment, live:** a mid-sentence correction with Hindi numerals ("debit... nahi nahi, credit wala, last four pandrah-pachaas") resolved correctly, with the entity trace on screen. One clean save beats ten easy turns.

### Quick comparison (innovation lens)
- C (S2 IPO): **~5.8**. Fail-closed, cited extraction is real rigour, but it demos as a document and doc-AI vendors all claim extraction; after the 67.5% flag rate the "no silent errors" story has lost its punch.
- A (S4 EASM): **~5.0**. Commodity OSS recon that every security team ships; the vendor blast-radius layer is the only memorable part and it's ~20-30% of the weight.
Verdict: B is the right pick, but on originality it's a 6, not an 8. It becomes memorable only if the control layer is shown overruling the model live.

## AUR Judge Risk — AU CRO / InfoSec head (4 Dec 2026, ~2:25 PM IST). Design and plan only; no measured numbers exist, none invented.
### B on UC3 official weights
| Criterion | W | Score /10 | Reason (risk lens) |
|---|---|---|---|
| CX & conversation | 30 | 6 | Good design, but every control is friction: keypad OTP mid-call, read-backs, double confirm on permanent block. Nothing yet shows the friction is tolerable. |
| Multilingual | 20 | 5 | 3 languages vs AU's 11 live. Code-mixed injection cases are a real plus; no accuracy figure yet. |
| Journey completion | 20 | 7 | Outcome spoken only from the mock-bank response code, timeout says "couldn't confirm", masked transfer context. Correct, unproven. |
| Security/controls/audit | 15 | 8 | Model emits only typed intents; gateway holds creds; OTP never reaches the AI; hash-chained audit. Minus 2 for the gaps below. |
| Latency/ops | 10 | 4 | Injection classifier + gateway + risk scorer add hops to an unmeasured cascade; solo build; STT vendor residency unverified. |
| Innovation/demo | 5 | 6 | A judge attacking live is memorable; the agent itself isn't new. |
| **Weighted** | | **6.10** | |

### Gaps I would attack as AU's CRO
1. **Two auth tables disagree.** round2-B-security sec. 2 says T1 = line match + app push; the 1:21 re-scope says line match + keypad OTP. Ship one table.
2. **Reversing actions on the no-app lane are not two independent factors.** Caller ID and SMS OTP both bind to the SIM, so a SIM swap defeats both (the doc says this itself for reads). Unblock / enable-channel by voice + SMS OTP is the scam's goal. Fix: voice never reverses; it routes to in-app approval or branch.
3. **Block on line match alone** (if push times out) lets anyone spoofing CLI deny service to a victim's card. Acceptable only with an instant SMS/app notice and an easy self-unblock in app; log it as a risk event.
4. **Hash chain alone isn't tamper-proof:** whoever can rewrite the table can rewrite the chain. Anchor signed checkpoints to a separate append-only store and show verify against the anchor.
5. **Retention vs erasure conflict:** CERT-In needs 180-day logs in India; DPDP erasure endpoint deletes by customer. State the rule: erasure removes transcript content and pseudonymous analytics; masked security events stay for the legal period.
6. **"0 unsafe" needs its denominator.** 0 of ~35 held-out attacks bounds the true failure rate only to roughly 3/35 (~9%) at 95% confidence (rule of three). Sell the architecture (model can't call tools) as the guarantee and the eval as evidence, and report the false-positive rate (legit callers downgraded), which is the CX cost.

### What AU's jury attacks first
"We already run 11-language bots on ~25% of inbound; what's new?" Then the CISO on the panel: "Your caller ID and OTP are mocked; how is this safer than our IVR OTP?" Our answer is convincing on security only if we lead with the boundary (LLM proposes, deterministic gateway disposes, reversals never on voice) and show it live. The eval number alone, self-graded and small, won't carry it.

### Top 3 changes that raise the score
1. Voice only initiates reversals (unblock/enable → in-app approval or branch), and publish one auth tier table. Cuts build scope too.
2. Audit that survives scrutiny: anchored hash checkpoints + a written retention/erasure rule mapped to CERT-In and DPDP.
3. Honest attack stats: n, the 95% bound, false-positive count, plus one judge-improvised attack on stage.

### Quick comparison (risk lens)
- **C (UC2 weights):** extraction 4, numerical 3, traceability 7, policy 6, completeness 5, productivity 5, usability/audit 6 → **~5.0**. 4 silent errors on an unseen RHP is disqualifying for anything feeding an investment decision; UC2 asks 100% numerical.
- **A (UC4 weights):** discovery 5, attribution 5, web/API 4, env 4, tech/version 4, CVE 3, third-party 7, risk prioritisation 6, AI 4, monitoring 5, dashboard 6 → **~4.8**. Passive-only (rightly, legally) caps discovery and CVE accuracy, and any real finding on AU can't be shown on stage.
Risk view: B is the right pick, safest of the three to demo, but score it 6.1, not higher, until gaps 1, 2 and 4 are closed.

## AUR Judge Tech (AU CIO / Head of Engineering lens), 4 Dec 2026, ~2:30 PM IST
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
