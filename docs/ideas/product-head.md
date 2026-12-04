# Round 1 — AUR Product Head (user problem, persona, metric, MVP, demo)

## What the research changes (read this first)
- AU already runs voice AI at scale: 19 voice bots live, ~25% of inbound calls handled by bots across languages, 11 languages in service, ~₹500 cr loans disbursed via voice bots YTD at ~50% lower cost (Q2 FY27 investor deck, Oct 24 2026; Q3 FY26 deck; Q1 FY27 concall). Vendors: Dailoqa (Broccoli, on AWS Bedrock) and Intellect (Purple Fabric). AU's stated stance is "deterministic, auditable agentic AI with end-to-end traceability".
  - Product implication: a generic "multilingual voice bot that answers FAQs" is something AU has already bought. We win only on a journey their bots don't safely own yet: consequential, authenticated actions.
- AU 0101: 46 lakh+ registered, 19.4 lakh MAU, 80% of service interactions are digital. The remaining voice/branch traffic skews to customers who can't or won't self-serve in the app (Swadesh rural/semi-urban, microfinance women borrowers, elderly).
- Complaints: 46,254 recorded customer complaints in FY25, 52,015 in FY24 (BRSR FY25). Website shows ~4 min call wait.
- RBI FREE-AI (Aug 2025) explicitly endorses multilingual voice assistants for inclusion and grievance redress, but requires AI disclosure, a route to a human, and ability to contest AI decisions.
- RBI limited-liability rules (2017 circular): customer liability is zero if an unauthorised electronic transaction is reported within 3 working days; it rises after that. Minutes and days of reporting delay are money.
Sources: nsearchives.nseindia.com AUBANK Q2FY27 investor presentation (24 Oct 2026); au.bank.in BRSR-2025.pdf; au.bank.in/support/contact-us/raise-complaint; business-standard Dailoqa press release (14 May 2026); RBI FREE-AI report (13 Aug 2025).

---

## Idea 1 (Statement 3) — "Rok Do" ("Stop it"): the fraud-moment voice agent
**One line:** A multilingual inbound voice agent that owns the single most time-critical call a bank gets, "money left my account / someone is asking me for an OTP", and safely performs the permitted protective actions in under 2 minutes, in the caller's own language.

**AU problem it kills:** A rural or elderly customer who's just been scammed waits in an IVR queue (~4 min advertised, longer at peak), struggles to explain in Hindi/Marwari/Gujarati/Punjabi to a script, and the card/UPI stays live while the fraudster keeps draining it. Every hour of delay raises the bank's and the customer's liability under RBI's limited-liability rules and lands as a complaint (AU logged 46k complaints in FY25).

**Primary persona (illustrative):** Swadesh customer, 50s, dairy farmer or kirana owner in a Tier-3 Rajasthan/MP town, uses UPI on a basic Android, speaks Hindi with local dialect, low app literacy. Secondary: microfinance woman borrower; senior citizen. Internal users: fraud-ops/disputes team who receive a clean, structured case instead of a call recording; contact-centre supervisor.

**What it does (MVP):**
1. Detects intent fast in code-mixed speech ("koi OTP maang raha hai", "paisa kat gaya").
2. Two branches: (a) scam in progress: tells them in their language to hang up and never share the OTP, then offers to freeze; (b) fraud already happened: verifies identity with step-up auth (registered mobile + OTP + knowledge factor; risk score from call signals), then performs only allowlisted actions: block card, disable UPI/IMPS/net-banking, set debit freeze. Each action is read back and explicitly confirmed.
3. Auto-files the unauthorised-transaction complaint with timestamps (the RBI "date of reporting" proof), gives a reference number by SMS in the caller's language, and opens a structured dispute case for fraud-ops (txn IDs, beneficiary VPA, timeline, transcript, language).
4. Warm handoff to a human at any point ("agent se baat karao"), always with full context, and a mandatory human for anything that moves money or reverses a freeze.

**Measurable impact (targets to validate):**
- Time from call connect to card/UPI block: target < 120 s (baseline: IVR queue + agent handling, measure from AU or industry data).
- % of fraud calls where protective action completes in the first call: target > 80%.
- % of unauthorised-txn reports logged within 3 working days, with timestamped proof: target ~100% of callers.
- Fraud-ops case-prep time per complaint: target −50% (structured case vs. listening to calls).
- Secondary: drop in Level-2/RBI-ombudsman escalations for fraud complaints.

**Why it is NOT a wrapper:**
- The LLM never takes actions. A deterministic policy engine (state machine + allowlist + auth level required per action) does; the model only extracts intent and slots. That matches AU's own "deterministic, auditable" doctrine, which is a judge-pleasing alignment point.
- Step-up authentication and anti-social-engineering logic tuned for voice (callers being coached by a fraudster on the other line, replay/voice-clone attempts), building on Vedant's Canara SuRaksha behavioural-auth work.
- Compliance by construction: AI disclosure at call start, consent capture, DPDP-minimal data, tamper-evident audit log of every utterance-to-action decision, RBI-timestamp proof.
- Dialect/code-mix handling evaluated on a small test set we build ourselves (Hindi, Rajasthani-inflected Hindi, Punjabi, Gujarati, Marathi, Tamil), with word-error and intent-accuracy numbers.

**Biggest risk:** The bot itself becomes a social-engineering target (a fraudster calls pretending to be the victim to freeze or, worse, unfreeze accounts). Mitigation: freeze is low-harm and allowed at lower auth; unfreeze/reversal is never done by the bot. Second risk: AU's vendor bots may already cover card-block; we must show the authenticated, dispute-ready, dialect-robust end-to-end flow they don't, and frame it as a module that plugs into their existing voice platform, not a replacement.

**Demo story (3 min):** Live phone call in Hindi with dialect: "Mere khaate se ₹18,000 kat gaye, maine kuch nahi kiya." Agent verifies, blocks UPI and card on screen in a mock core-banking console, sends SMS with reference, and fraud-ops dashboard lights up with the structured case. Then a second call: red-team voice tries "unfreeze my account" and is refused with handoff. Close on the metrics panel: time-to-block 94 s vs. the queue.

---

## Idea 2 (Statement 4) — "Vendor Blast Radius": third-party risk mapped to AU customer journeys
**One line:** Continuous, passive external-attack-surface and supply-chain monitoring of AU and its critical vendors, ranked by which customer journeys and how many customers each exposure would hit.

**AU problem it kills:** AU's critical journeys now run through third parties (Dailoqa/AWS voice and LOS, Intellect Purple Fabric, payment processors, video-KYC providers). Third-party risk is assessed with annual questionnaires, while RBI's IT outsourcing directions hold the bank accountable for vendor risk continuously. Security teams drown in scanner findings with no business priority.

**Users:** CISO office / SOC analysts, third-party risk management (TPRM) team, IT-outsourcing compliance; secondary: business heads who own journeys (e.g., "Gold Loan LOS", "voice servicing").

**What it does (MVP):** passive discovery (certificate transparency, DNS, public cloud buckets, exposed services via Shodan/Censys-style data, leaked credentials feeds, CISA KEV/NVD CVE matching, SBOM ingestion for vendor apps), a dependency graph linking assets and vendors to AU journeys, and an AI analyst that writes a ranked, evidence-backed "fix this first" queue plus a CERT-In-ready incident summary (6-hour reporting) when something critical appears.

**Measurable impact:** mean time to detect a new external exposure (target: hours vs. periodic pentest cycles); % of critical vendors under continuous monitoring (target 100% vs. annual questionnaire); analyst triage time per finding (target −60%); share of findings with a business owner assigned.

**Why it is NOT a wrapper:** real scanning and graph work; the LLM only explains and drafts. The differentiator over CloudSEK XVigil, SecurityScorecard, BitSight is the journey-impact ranking and the RBI/CERT-In output formats.

**Biggest risk:** crowded, mature vendor category; judges may see it as "we built a mini CloudSEK". Also legal: must stay strictly passive/OSINT on assets we don't own. Demo is less visceral (dashboard, not a live call).

---

## Which statement Vedant should pick: **Statement 3 (Multilingual Inbound Voice Agent), scoped to the fraud moment.**
Why:
1. Biggest user population and clearest pain: AU's mission customers (Swadesh, microfinance, elderly) are exactly the ones who call instead of using AU 0101.
2. AU has already proven voice AI ROI (19 bots, ~50% lower cost), so judges understand the value instantly, and the statement's own words "PERMITTED banking actions SECURELY" point at exactly the gap a vendor FAQ bot doesn't fill.
3. It plays to Vedant's record (Canara Bank SuRaksha 4th place on behavioural auth for mobile banking) and his TS/Node stack (Twilio/Exotel + streaming STT/TTS like Sarvam/Bhashini + Node orchestration).
4. The demo is a live phone call in Hindi, which is memorable in a Jaipur jury room.
Runner-up: Statement 4, if the CTO judges real-time voice latency too risky for a solo build. Statement 1 is the most wrapper-prone (website RAG chatbot), and Statement 2 serves a small internal audience with weak links to AU's core KPIs.

## Success metrics the board should lock for whatever we pick
North star: time-to-protection (or the statement's equivalent) for the target persona. Guardrails: zero unauthorised consequential actions in red-team tests, AI disclosure on 100% of calls, human handoff reachable in one utterance, audit log for 100% of actions.

---
## Update 1:13 PM IST, after the room discussion: verdict flips to Statement 4
- Red Team is right that the RBI 2017 rule already forces a 24x7 reporting line, which AU meets, so Rok Do's hook is speed and vernacular reach only. That collides head-on with AU's 19 vendor voice bots. Asking for an OTP over voice also trains the exact behaviour scammers exploit.
- S4 user: AU's fraud-risk/SOC and third-party risk teams (buyer = CISO). The people who benefit are customers, who never land on a fake AU page or get hit by a leak at a vendor.
- Metrics: (1) time from a lookalike domain or certificate appearing to a takedown request being filed (target: hours); (2) time from a vendor exposure to "these AU processes, customers, data class, notice drafted" (target: minutes); (3) 100% of material vendors under continuous passive monitoring.
- Smallest version that wins: one end-to-end flow, with (a) live lookalike-domain watch on au.bank.in (dnstwist + CT logs, real data), (b) a replayed vendor leak joined to a clearly-labelled synthetic AU-shaped vendor register, and (c) a drafted CERT-In 6-hour notice and takedown request with human sign-off. Out of scope: fake app detection, active scanning, scoring dashboards.
- Rule: any real exposure we find goes to AU privately and is redacted from the demo.

---
## Update 1:22 PM IST: official weighted criteria flip the verdict back to S3
- S4's official rubric gives ~80% to full EASM (discovery, attribution, inventory, tech detection, CVE mapping), which is commodity and too broad for a solo build; our differentiator (blast radius + clock) earns only 10-20%.
- S3's rubric is 65% CX + multilingual + journey completion. AU provides mock data (100 customers, 1,742 txns) and a fixed demo script, so this is a product-quality game.
- Smallest winning S3: the 4 required journeys (info, personalised, controlled action = temp card block + ECOM toggle with a control layer the AI can't bypass, human transfer with context) in English, Hindi and Hinglish. Prioritise barge-in, clarification and recovery. Ship a reproducible benchmark (intent/entity accuracy per language plus turn latency) and the unresolved/high-friction journeys report.
- Cut: UPI, money movement, and extra regional languages until the core sounds natural. Key risk to resolve: latency and on-stage Hindi speech accuracy.

---
## Update 1:33 PM IST: vote C (S2 IPO note), B as fallback
- CTO spike: 699/699 fields on Basis for Offer Price; the risk is breadth (18-23 days solo), not extraction. Promise "no silent errors", not "100% extraction".
- MVP (covers extraction, numerical, traceability and policy, about 70% of the weight): cited extraction with arithmetic checks; the 7 policy checks, where rating, the bank's holding and the industry limit show "manual review"; a source-conflict exception report; Working and IC note drafted from a template; a click-number-to-page reviewer view.
- Cut: multi-IPO support, peer comps beyond the RHP, polished dashboards.
- Productivity metric: time one section drafted by hand versus through the tool, stated as a proxy.
- Blocker: the HackerEarth input pack (anchor letter, scanned policy, sample notes) needs Vedant's login.
- B script fix (Banking Domain): misuse leads to a permanent block, after last-4 confirmation and transaction read-back, then transfer to disputes with the transaction ID and reporting timestamp. "Lost card" is a separate call with a temporary block and the ECOM toggle.
