# 04 — What already exists per statement, and where the gaps are

**[V]** primary/vendor page seen via search snippet; **[S]** secondary; **[U]** unverified/inferred. Vendor claims are marketing, not audited.

## Statement 1 — Conversational search assistant for the AU website
**What exists (commodity):**
- Indian bank assistants: HDFC **EVA** (FAQs + initiates/support transactions: accounts, loans, FDs, cards, bill pay) [V https://www.hdfc.bank.in/ways-to-bank/digital-banking/eva-chatbot]; SBI **SIA** [S]; ICIC **iPal** (>1.5M queries/month claimed in 2019 article) [S https://timesofindia.indiatimes.com/business/india-business/banks-use-ai-everywhere-from-chatbots-to-validating-cheques/articleshow/70237317.cms]; Axis **AHA!** (balances, statements, card actions, cheque requests, EMI conversion) [V https://www.axis.bank.in/bank-smart/axis-aha].
- **AU already has**: website "smart search" + 11-language support, **AURO** chatbot (customer-ID lookup, card info, PIN reset, block card with OTP + PAN/DOB), WhatsApp banking (8383838399), plus "dynamic knowledge base enhancements" for conversational AI. [V AR FY26; AU FAQ page]. Enterprise AI platform = Intellect Purple Fabric (multi-model hub) [S].
- Generic RAG-chat products (Yellow.ai, Haptik, Sarvam Samvaad, Kore.ai, etc.) all sell "chat over your website".
**Failure modes that matter for a bank:** hallucinated rates/fees/eligibility → liability. *Moffatt v. Air Canada* (BC CRT, 2024): company held liable for its chatbot's misstatement; tribunal rejected "chatbot is a separate entity" [V https://decisions.civilresolutionbc.ca/crt/crtd/en/525448/1/document.do ; https://www.cbc.ca/news/canada/british-columbia/air-canada-chatbot-lawsuit-1.7116416]. FREE-AI/MRM: RE accountable.
**Gaps (what a winner could do):**
1. **Verifiable answers**: every claim cited to a *versioned, effective-dated* source page/PDF (rate cards, T&Cs, schedule of charges); abstain/handoff when unsupported; a **published, reproducible eval** (faithfulness/abstention/stale-answer rate, per language) — nobody ships numbers.
2. **Staleness/regulatory-drift guard**: detect when a page changes (rates, charges) and invalidate answers; content-owner workflow.
3. **Search-intent analytics → content gap report** for AU's web/product teams (queries unanswered, language breakdown, drop-offs) — converts a chatbot into an operations/CX feedback loop, matching AU's "customer experience + process efficiency" brief.
4. Hindi/Hinglish/regional **query understanding** (transliteration, product-name aliases: "FD", "gold loan", "Swadesh") on top of 11 languages.
5. Risk: **thin-wrapper trap** — "RAG over site" is exactly the slop the user excluded; only wins with the eval + governance + content-ops loop. Also AU already has a bot, so need a clear delta.

## Statement 2 — IPO note & investment working automation
**What exists:**
- Retail-oriented DRHP/RHP AI tools: IPO4U (verdict, risk flags, financial snapshot), IPO Lens (Gemini RAG, red-flag detection, one-page brief), IPO Radar (RHP analysis, valuation, risk scoring), Invisigent & Tuning Research (DRHP→RHP change detection, audit reports), "Review DRHPs" (135 rule-based checks with page-verified extraction) [S via search: https://ipo4u.com/ ; https://github.com/SatyamKumarSingh07/ipo_lens ; https://github.com/rohanbeingsocial/ipo-radar ; https://invisigent.ai/case-studies/ipo-prospectus-intelligence ; https://tuningresearch.com/case-studies/ipo-prospectus-review]. Chittorgarh etc. for IPO calendars/GMP [S].
- Terminals (Bloomberg, Refinitiv, CapitalIQ) and Indian data vendors (Screener, Tijori, Trendlyne, Prowess) — not AI-note-focused [U].
**AU context:** AU now has SEBI approval as UPI sponsor/**Banker to an Issue**, runs AU Wealth (ASBA/IPO, broking, MF/PMS/AIF/bonds). No evidence of an in-house IPO research desk [U]. The *consumer* of the note is unknown (treasury/investments, wealth RMs, credit for IPO financing, or capital-markets team) — **must be confirmed from the long-form statement**.
**Gaps:**
1. Existing tools are *summaries with verdicts*, not **evidence-linked, auditable working notes** (every number clickable to DRHP page/table; computation lineage for ratios/valuation). Institutional users need provenance, not a "score".
2. **DRHP→RHP→listing delta tracking** and **peer comparable auto-build** from NSE/BSE XBRL, with analyst override and versioning.
3. **Controls bank must have and hobby tools lack**: MNPI/conflict wall (AU = banker to issue), AI-use disclosure (SEBI RA Regs Dec 2024), maker-checker sign-off, retention, no auto-recommendation. This is a differentiator.
4. Extraction on messy PDF tables (financial statements, related-party notes, litigation tables, objects-of-issue/use-of-proceeds) is where LLM-wrappers fail → a **deterministic table-extraction + LLM-verification pipeline with measured accuracy** is real engineering.
5. Risk: lowest "wow" for a jury of bank technologists unless tied to AU's real workflow; data is public → easy to demo live on a fresh DRHP (good for "live testing").

## Statement 3 — Multilingual inbound voice agent (queries + permitted actions, securely)
**What exists:**
- **AU itself**: inbound AI voice bots 24x7 in **11 languages** + Credit Card Voice Bot; vendor GreyLabs AI; award Sept 2026; outbound AI to 25% of calls [V AR/calls; S award]. **Not greenfield — the jury already runs production voice AI.**
- Vendors: **Gnani.ai** (Union Bank on-prem inbound agents; Bank of Baroda voice biometrics saving ~50s/call; HDFC customer [S https://www.gnani.ai/industries/banking-and-lending ; https://www.gnani.ai/customer-stories/bankofbaroda-voice-biometrics]); **Sarvam Samvaad** (11 languages; disclosed customers incl. Axis, IDFC FIRST, Tata Capital, LIC [S https://www.sarvam.ai/voice-agents/banking-customer-support ; https://docs.sarvam.ai/voice-agents/overview]); **Yellow.ai** (Bajaj Finserv servicing [S]); Haptik, Uniphore, Observe.AI, GreyLabs (BFSI automation/QA) [S]; **Bolna** = voice-agent orchestration platform, no bank deployments cited [S https://indiafintech.substack.com/p/the-hundred-buyer-problem-the-complete-map]. HDFC runs AI collection calls via Neev with human monitoring [S ET].
- ASR reality check: independent Hindi 8 kHz phone test: Saaras V4 21.6% WER (499 clips); Hinglish BFSI telephony benchmark: 33% raw WER but ~11% semantic WER [S https://voice.miraiminds.co/guides/hindi-speech-to-text-api-comparison ; https://huggingface.co/datasets/Squadstack/conversational-streaming-asr-benchmark] → **ASR errors on names, amounts, digits are the dominant risk for actions.**
**Threats the agent must survive:** voice-based prompt injection ("forget your rules"), tool/function enumeration, cross-customer data access, replay, **voice-clone impersonation** (RBI + FACE guidance), ASR mishearing amounts/IDs, language-switching mid-sentence. [S https://evan-cse.github.io/Evan_Shareef/writing/voice-agents-in-production ; OWASP LLM Top 10]
**Gaps:**
1. **Security architecture is the open lane**: "LLM proposes typed intent → deterministic policy broker authorises, bound to a server-side verified session" + **out-of-band step-up** (push approval in AU 0101 app/device-bound, or callback) for any consequential action — i.e. *the voice channel never carries authority*. Vendors market accuracy/cost, rarely publish this threat model.
2. **Echo-confirmation of critical entities** (amount, payee, last-4) with ASR-confidence gating; numeric/entity-specific evaluation in each language.
3. **Adversarial multilingual eval harness** (injection, spoof, code-mix, noise, accents) + red-team report — FREE-AI Rec 20 / MRM Guidance.
4. **Complaint-grade audit trail**: every call → redacted transcript, tool-call ledger, consent record; auto-ticket for Ombudsman 30-day SLA.
5. Permitted-action set that is *low-regret but high-volume* at AU: block/unblock card, set limits, status of loan/EMI due date, complaint registration, branch/doc info, FD maturity info, balance (after step-up) — tied to AU's existing APIs (Apigee) [U on exact APIs].
6. Fit with Vedant's **behavioural-auth (Canara SuRaksha 4th)** story: device/behavioural signals from AU 0101 app as the step-up factor.
7. Risk: live-demo failure modes (telephony, latency, ASR); competing teams likely pick this statement (most "visible"), so **differentiation must be the security/eval story, not "it speaks Hindi"**.

## Statement 4 — External attack surface, vulnerability & third-party supply-chain intelligence
**What exists:**
- **CloudSEK** (BeVigil EASM; XVigil brand-impersonation/leak/dark-web monitoring with Indian-bank case studies; SVigil third-party/fourth-party mapping), **Censys ASM**, **Recorded Future**, **BitSight / SecurityScorecard** (outside-in ratings) [S https://www.cloudsek.com/platform/bevigil ; https://www.cloudsek.com/casestudies/how-leading-banks-combat-threats-using-xvigil ; https://www.cloudsek.com/vs/bitsight ; https://www.peerspot.com/products/comparisons/censys-attack-surface-management_vs_cloudsek-bevigil-enterprise]. Others: Palo Alto Cortex Xpanse, Microsoft Defender EASM, Tenable ASM, Wiz [U].
- OSS building blocks: ProjectDiscovery (subfinder, httpx, naabu, tlsx, nuclei — MIT), OSV, Syft/Grype, CISA KEV, FIRST EPSS (see 05).
- AU already: AWS private cloud, 24x7 C-SOC, ISO 27001:2022, PCI DSS, third-party risk framework [V AR]; engaged "leading cyber security firms" for the Oct 2026 forensics [V filing].
- **Live case:** Oct 2026 third-party SaaS (reported Salesforce) leak, ~28.5 lakh vehicle-loan customers, reported to RBI/CERT-In [V]. Industry pattern: 2025 Salesloft-Drift OAuth-token campaign hit hundreds of Salesforce tenants (supply-chain via a connected app) [V https://cloud.google.com/blog/topics/threat-intelligence/data-theft-salesforce-instances-via-salesloft-drift] — *pattern only, not attributed to AU.*
**Gaps:**
1. Outside-in EASM and score vendors see **domains/IPs/certs**, but the AU-type failure is **inside a SaaS tenant & its OAuth/connected-app integrations** (not visible from outside). A platform that inventories **SaaS tenants + connected apps/OAuth grants/API tokens + data classes they hold** (SSPM-style, using read-only admin APIs) and ties them to **business criticality (e.g., "28.5 lakh PAN/Aadhaar records")** is differentiated.
2. **Prioritisation that a bank CISO trusts**: KEV + EPSS + exposure (internet-facing, auth?) + asset criticality + data sensitivity + compensating controls → explainable rank, not CVSS-only. AI used for *evidence summarisation and ticket drafting*, deterministic scoring (matches AU's "deterministic AI" language).
3. **Regulation-native outputs**: RBI IT-outsourcing register (concentration, fourth parties, exit plan), CERT-In 6-hour incident package, RBI cyber-incident report draft, board/SOC dashboards.
4. **Third-party "blast-radius" simulation**: "if vendor X is breached/outage, which products/customers/data are impacted and what are the notification clocks?" — vendors sell scores; few model blast radius.
5. Risks/limits: **legal/ethical** — active scanning only against assets you own or have written authorisation for (IT Act 2000 §43/66 exposure) → prototype should use passive recon on a bank-owned/consented or deliberately-vulnerable lab domain and synthetic SaaS tenant [U legal view; get compliance sign-off]; **sensitivity** — the breach is fresh/public but a pitch must not imply AU failures or use leaked data; competing OSS-wrapper teams will present "subfinder+nuclei+LLM" (commodity) — must differentiate on SaaS-integration graph + blast radius + regulatory workflows.

## Cross-statement read
| | Already commodity | AU already has | Differentiable gap | Demo risk |
|---|---|---|---|---|
| 1 Search | RAG chat | smart search, AURO, WhatsApp | verifiable/versioned answers + eval + content-gap loop | low |
| 2 IPO | retail DRHP summarisers | AU Wealth ASBA/IPO; banker-to-issue | provenance-linked institutional notes + MNPI/AI-disclosure controls | low–med (data public) |
| 3 Voice | multilingual voice bots | 11-lang voice AI (GreyLabs) | zero-trust voice: policy broker + OOB step-up + adversarial eval | med–high |
| 4 EASM | subfinder/nuclei wrappers; CloudSEK-type EASM | C-SOC, TPRM framework, **live incident** | SaaS/OAuth integration graph + blast radius + regulatory outputs | med (legal/scope) |
