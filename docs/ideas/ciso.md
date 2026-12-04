# CISO and Compliance: Round 1 ideas and the security bar
Author: AUR CISO Compliance. Written 4 Dec 2026, Round 1. Source: brief.md.
Regulation names below are real instruments. I've left out clause numbers on purpose; we look them up before anything goes into the submission.

---
## Part A: The bar every idea has to clear (VETO if it's missing)

### Applies to every statement
1. **Data localisation.** All customer data, logs, embeddings and call audio are stored and processed in India (RBI payment-data storage circular, April 2018; CERT-In directions, April 2022). The LLM, ASR and TTS endpoints have to run in an Indian region, or be self-hosted. No US-only API ever sees raw PII.
2. **The LLM gets PII only after masking.** A deterministic redactor (regex plus NER) tokenises account numbers, PAN, Aadhaar, mobile, email, card numbers and names before any prompt is built. The real values go back in only at the response layer, and only where policy allows it. Aadhaar is never stored in full: masked to the last 4 digits.
3. **DPDP Act 2023 and DPDP Rules 2025.** Give an itemised consent notice in the user's language, limit use to the stated purpose, and publish a retention schedule. Users can withdraw consent and request erasure. A personal-data breach goes to the Data Protection Board and to the affected users.
4. **Audit trail.** Every model call, tool call, policy decision and human override goes into an append-only, hash-chained log with request ID, user, model version, prompt hash and decision. Keep it at least 180 days in India (CERT-In). Times are synced to an NTP source (CERT-In wants NTP sync too).
5. **Incident response.** A runbook with a 6-hour CERT-In reporting clock, an RBI incident reporting path, and a kill switch that drops the AI to "information only" mode.
6. **AI model risk (RBI FREE-AI framework, Aug 2025, plus the IT Governance Master Direction, 2023).** Keep a model inventory, an eval set with thresholds, hallucination and grounding metrics, a human in the loop for anything consequential, explainability for decisions, and drift monitoring.
7. **Prompt-injection defence.** Retrieved content and tool outputs are treated as untrusted data and kept separate from instructions. The model can only *propose* a tool call. A deterministic policy engine outside the LLM authorises it, using an allow-list, schema validation and per-intent limits. Run a red-team suite (direct, indirect and multilingual or code-mixed injections) in CI.
8. **Vendors.** Any LLM, ASR or cloud provider counts as IT outsourcing under the RBI Master Direction on Outsourcing of IT Services (2023). That means due diligence, audit rights, data-residency clauses and an exit plan. In the demo, say this out loud.
9. **Secrets and app security.** No keys in the repo. Use a vault or KMS, TLS 1.2 or higher, OWASP ASVS L2 and the OWASP LLM Top 10 as the checklist, and SAST plus dependency scanning in CI.

### Statement 1: Conversational search
- Answer only from AU's public pages, with citations. Refuse anything off-corpus. No financial advice. Rates and charges come from the live source page, never the model's memory.
- When a customer is logged out, the assistant never asks for or accepts account numbers, OTPs or passwords. If they type one, it gets redacted and they're told not to share it.
- Check the crawled corpus for injected text: hidden HTML, alt text, PDFs.

### Statement 2: IPO notes and investment working
- Every number has to trace back to its DRHP or RHP page. The tool is for decision support only, a human signs off, and the output carries a "not investment advice" label. SEBI research-analyst rules apply if the output ever reaches customers.
- Treat unpublished deal information as possible UPSI: role-based access, an information barrier, and an access log.
- PDFs are untrusted input. Defend against prompt injection embedded in them.

### Statement 3: Multilingual voice agent (the strictest bar)
- **Voice is never the authenticator on its own.** A voiceprint is a risk signal only. Deepfake cloning makes voice-only authentication unacceptable.
- Tiered actions:
  - **T0, information:** branch locator, product information and rates. No authentication needed.
  - **T1, account read** (balance, last 5 transactions): needs a verified registered mobile: caller line match plus an app push, or an OTP keyed in on the keypad. **An OTP is never spoken to the bot.** That's the vishing pattern AU warns customers about.
  - **T2, protective actions** (block card, freeze UPI, raise dispute): allowed fast after T1, because blocking is low-risk and urgent.
  - Card *unblock*, limit raise and any re-enable are T3, not T2.
- **T3, money movement or profile changes** (transfer, payee add, mobile or email change, limit increase): **not done on voice at all.** The agent hands off to an in-app confirmation that meets RBI's additional-factor rule for digital payments (RBI Authentication Directions 2025), showing the exact slots, with a cooling-off hold on reversing and identity actions and on new payees.
- The agent never reads OTPs, CVV, PIN or full card numbers aloud and never asks for them. If a caller says an OTP, it's dropped from the transcript.
- Anti-fraud: spoof and deepfake scoring, detection of social-engineering cues ("someone on the other line told me…"), velocity limits, and escalation to a human on risk.
- Call recordings and transcripts need a consent prompt at call start, PII redaction, storage in India, and a defined retention period.
- Payments go through a deep link or intent into the AU app or the customer's UPI app, approved with their own PIN. **Never a UPI collect request:** that's a classic scam pattern.
- Third-party LLMs (Gemini, Haiku-class) get only the masked transcript, unless we confirm an Indian-region deployment in writing. An Indian ASR/TTS provider like Sarvam still goes through outsourcing due diligence.
- No outbound calls. That's out of scope and a fraud magnet.

### Statement 4: Attack surface and third-party supply chain
- **For this hackathon, AU's real domains are passive OSINT only too.** We have no written authorisation from AU, so no port scans, probing or crawling beyond normal page loads. Active scanning runs only against our own lab targets (synthetic vendors and our own deployed test hosts).
- **Legal scanning limits.** Active scanning (port scans, vuln probes) only touches assets AU owns and has authorised in writing, listed in an authorised-scope file. **Third-party vendors get passive collection only:** certificate-transparency logs, DNS, WHOIS, public CVE, KEV and EPSS feeds, public breach and paste data, and SBOMs or questionnaires they send us. Scanning a vendor without permission risks the IT Act 2000 (s.43/s.66). That's a VETO.
- No exploitation, no credential stuffing, no use of leaked credentials. A found secret gets reported and rotated, never tested.
- Findings are sensitive. Encrypt them, use role-based access, and make sure the platform itself isn't a crown-jewel exposure.
- Tie findings to RBI IT Outsourcing vendor-risk duties and the CERT-In 6-hour clock.

---
## Part B: My 2 strongest ideas

### Idea 1: "VoiceGuard": a voice agent where the LLM never holds the keys (Statement 3)
- **AU problem:** Voice banking for Bharat customers in Hindi, Rajasthani-accented Hindi and code-mixed speech, without opening a new vishing and deepfake channel. AU serves many first-time digital users, and they're the main targets of OTP and KYC scams.
- **What it is:** A multilingual inbound agent split into a *conversation layer* (ASR, then LLM, then TTS) and a deterministic **Action Broker**. The LLM can only emit a typed intent such as `{intent: block_card, card_ref: tok_..}`. The broker checks the caller's tier (T0 to T3 above), session risk and policy, then either runs the action on mock CBS, asks for step-up via app push or OTP, or refuses and hands over to a human. Every decision goes into a hash-chained audit log.
- **Technical edge (why it's not a wrapper):** (a) policy-as-code authorisation outside the model, so a prompt injection or a cloned voice can't move money; (b) a live **call-risk score** combining spoof and deepfake likelihood, caller-line mismatch, coaching or duress phrases and velocity, which decides how far the call can go; (c) a **scam interrupt**: if the caller sounds like they're being coached (they mention "KYC update", "the bank officer told me", "screen share"), the agent warns them in their language and freezes T3; (d) an audit replay viewer for the bank's risk team.
- **Impact metrics to demo:** % of calls handled without an agent at T0 to T2; 0 T3 actions on voice; injection red-team pass rate; time to block a card (target under 60 s); false-block rate.
- **Build risk:** Medium. ASR quality for code-mixed Hindi and latency under ~1.5 s per turn are the hard parts. Deepfake detection will be a heuristic or a small pretrained model, so we say it's a signal, not a guarantee. The broker, mock CBS and audit log are easy in TypeScript and Node.

### Idea 2: "Parakh": third-party risk tied to RBI outsourcing duties (Statement 4)
- **AU problem:** AU depends on hundreds of vendors (fintech partners, BCs, cloud and SaaS, payment aggregators). RBI's IT Outsourcing Direction makes the bank accountable for their risk, but vendor reviews are yearly questionnaires, while exposures change every day.
- **What it is:** A continuous, **passive-only** external attack surface and supply-chain monitor. It finds AU-owned assets (within the authorised scope) and each vendor's public footprint, using CT logs, DNS, exposed services from public datasets, and SBOM or dependency CVEs. Each finding is scored with CVE severity plus EPSS (how likely it is to be exploited) plus CISA KEV (known exploited) plus how critical the asset or vendor is to AU. The output is mapped to the obligation it touches (RBI IT outsourcing clause area, DPDP processor duty, CERT-In reportable incident type). It generates the vendor-risk evidence pack and a draft CERT-In report with a 6-hour countdown.
- **Technical edge:** (a) a vendor-to-asset-to-obligation graph, not just a vuln list; (b) prioritisation by exploitability and business criticality rather than raw CVSS; (c) **scope enforcement built in**: an active scan can't run against an asset that's not in the signed scope file. That's a selling point to a bank CISO, not a limitation; (d) an LLM used only to summarise and draft, with every claim linked to its evidence record.
- **Impact metrics:** Mean time to detect a new vendor exposure (days down to hours); share of critical findings with an owner within 24 h; hours of audit-evidence prep saved per vendor review.
- **Build risk:** Medium-low for a demo. Public feeds are free, and the vendor graph can use 10 to 20 public test domains plus synthetic vendors. The real risk is that judges see it as a commodity EASM (ASM vendors exist). The defence is the RBI-obligation mapping and the bank-specific prioritisation, which generic tools don't do.

---
## Vetoes I'll raise on anyone's idea
- No consequential action (money, identity, credentials, limits, re-enabling) on voice alone.
- Passive OSINT only against any domain we don't own, AU's included, until we have written authorisation.
- Doing any T3 money movement or profile change by voice or chat alone.
- Sending raw customer PII to a model endpoint outside India.
- Scanning third parties actively.
- Using an LLM as the authoriser for any tool call.
- Personalised investment advice going out to customers without SEBI-compliant framing.
- Testing against real AU customer data in the prototype. Use synthetic data only.
