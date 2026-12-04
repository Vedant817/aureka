# 05 — Tech options, costs, and what's free for a prototype

Prices are as read from vendor pages on 4 Dec 2026 and **will change**; INR ex-GST. **[V]** vendor doc seen; **[S]** secondary; **[U]** unverified.

## A. Indian-language speech (ASR / TTS / translation)
| Option | Languages | Licence / access | Cost for prototype |
|---|---|---|---|
| **Sarvam Saaras v4** (ASR; REST, realtime WS, batch; `mode=codemix`) | 22 Indian + English [S MarkTechPost 26 Sep 2026] | hosted API | **₹0.49/min** pay-go (₹0.38 on top plans); diarised batch ₹0.59/min [V https://docs.sarvam.ai/api/getting-started/pricing] |
| **Sarvam Bulbul v4 Flash / v3** (TTS) | 11 langs | hosted API; production-audio commercial licence terms apply (see docs) | ₹2.00 / 1,000 chars (v4 Flash), ₹3.00 (v3) [V same page] |
| Sarvam LLMs: Sarvam-105B / 30B | 10 Indian langs | **open weights, Apache-2.0**, self-hostable via Transformers/vLLM/SGLang [S https://www.sarvam.ai/blogs/sarvam-30b-105b]; API ₹10 in / ₹25 out per 1M tokens (introductory through end-2026) [V pricing page] | free credits: **₹100 on signup** (never expire) [V] — enough for a small demo only; budget a few hundred ₹ |
| **AI4Bharat IndicConformer** (ASR) | 22 | open source, MIT (HF `ai4bharat/indic-conformer-600m-multilingual`) [S] | free; needs GPU/CPU infra |
| **AI4Bharat IndicTrans2** (MT) | 22 | MIT [S https://github.com/ai4bharat/IndicTrans2] | free |
| **Indic Parler-TTS** | 20 + English | Apache-2.0 [S https://huggingface.co/ai4bharat/indic-parler-tts] | free; quality/latency to be tested |
| **Bhashini / ULCA** (govt DPI: ASR, TTS, NMT, OCR) | 22 | free API keys after registration (up to 5 keys); **free access intended for proof-of-concept only; production/paid-to-end-users needs paid plan** [S https://bhashini.gitbook.io/bhashini-apis/pre-requisites-and-onboarding] | free for PoC; also politically attractive ("DPI", FREE-AI Rec 5) |
| Gnani, Yellow.ai, GreyLabs etc. | 10+ | commercial/enterprise | n/a for hackathon |
**Caveats:** Hindi 8 kHz telephony WER ~18–22% (independent test), Hinglish BFSI raw WER ~33% but semantic WER ~11% [S sources in 04] → design for confirmation of entities; test on *telephony-grade* audio (8 kHz, noise), not studio clips. Telephony for demo: browser WebRTC/softphone or a Twilio/Exotel-style number [cost U]; avoid real PSTN if short on time.

## B. LLM / RAG stack (self-hosted-capable, India-resident)
- **LLM**: model-agnostic gateway. Options: Sarvam-105B (Apache-2.0, Indic) [S]; open models via Sarvam Token Factory (Gemma 4 31B ₹35/₹90 per 1M tokens, GLM-5.3 Flash ₹13.5/₹45, DeepSeek V4.1 Flash ₹14/₹55 — per pricing page [V]); any frontier API for the *demo only* with synthetic data. For tool-calling reliability prefer a frontier/instruction-hierarchy-strong model behind a deterministic policy layer [OpenAI/OWASP guidance — S].
- **Embeddings/retrieval**: **BGE-M3** (multilingual dense+sparse) with **Qdrant** hybrid search (payload filters for effective-date/version/language) or **pgvector** for simplicity [S]. Caution: measure rerankers — one Indic pipeline found a reranker worse than random [S]. Use a golden Q&A set per language.
- **Doc parsing (S2/S1)**: pdfplumber/Camelot/Docling for tables, OCR fallback (Sarvam Document AI exists [V pricing page sections]; Tesseract/PaddleOCR free). 
- **Guardrails**: policy engine (OPA/Cedar or plain typed code), schema-validated tool calls (Pydantic/Zod), PII redaction (Microsoft Presidio + Indic regex for Aadhaar/PAN/mobile — Aadhaar Verhoeff checksum), prompt-injection tests (garak, promptfoo) [U on versions].
- **Observability/eval**: Langfuse/OpenTelemetry (self-host), promptfoo/Ragas for eval; hash-chained audit log (Postgres append-only + periodic Merkle anchor).
- **Stack fit for Vedant**: TypeScript/Node + Kotlin (device-binding/step-up demo app) + Java; Python only for ML pieces.
- **Cost for a hackathon prototype**: essentially ₹0–₹2,000 using free credits + OSS + a free-tier cloud/VM; a single GPU only if self-hosting ASR/TTS/LLM [U].

## C. EASM / vulnerability / supply-chain (Statement 4) — all free/OSS
| Need | Tool | Notes |
|---|---|---|
| Subdomain discovery (passive) | **subfinder** (MIT) | passive sources: CT logs, passive DNS; API keys optional [V https://projectdiscovery.io/open-source] |
| DNS resolve / permutations | dnsx, alterx | same suite |
| Port probing | naabu | active scanning — only on authorised assets |
| HTTP fingerprint | **httpx** (`-tech-detect -json`) | MIT |
| TLS/cert hygiene | tlsx | expired/self-signed/mismatch |
| Vuln detection | **nuclei** + nuclei-templates | **plain MIT** (re-checked: LICENSE.md, templates v10.4.7 / nuclei v3.11.1) [S hivebook; V LICENSE.md https://github.com/projectdiscovery/nuclei-templates/blob/main/LICENSE.md]; passive/safe templates only against consented targets |
| Cert transparency | crt.sh, Censys free tier [U limits] | |
| Known-exploited | **CISA KEV JSON**, no key: https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json [S] | match on CVE ID |
| Exploit probability | **FIRST EPSS API** https://api.first.org/data/v1/epss?cve=… (free, BETA) [V https://api.first.org/epss/] | probability of exploitation in next 30 days |
| Package vulns | **OSV.dev** `https://api.osv.dev/v1/query` free [S]; Grype DB | |
| SBOM | **Syft** → CycloneDX/SPDX; **Grype** scan (`grype sbom:…`) [V https://oss.anchore.com/docs/guides/vulnerability/scan-targets/] | note: SBOM alone has no vulns; scan then intersect with KEV |
| CVE metadata | NVD API (free key for higher rate) [U], CVE.org | |
| SaaS/OAuth posture | read-only Admin/Audit APIs of the SaaS (e.g., Salesforce Connected Apps/OAuth usage, Google Workspace OAuth token audit, M365 app consents) — build a **synthetic tenant/mock** for demo | no real AU data/tenants |
| Threat intel (optional) | AlienVault OTX, abuse.ch, HIBP (paid API), GreyNoise community [U] | |
| Graph/store | Neo4j Community or Postgres + recursive CTE for dependency/blast-radius graph | |
**Legal:** unauthenticated passive recon is generally fine; active scanning of third parties without permission can violate IT Act §43/§66 [U — confirm]. Use own lab domain / OWASP Juice Shop / consented asset for demo; document scoping & rate limits.

## D. IPO / investment data sources (Statement 2) — public & mostly free
| Source | What | Link |
|---|---|---|
| **SEBI Public Issues** | DRHPs/RHPs/prospectuses for mainboard issues (SME on BSE SME / NSE Emerge) | https://www.sebi.gov.in/filings/public-issues.html [V] |
| NSE / BSE offer-document pages & corporate-announcement endpoints | DRHP/RHP URLs/dates; announcements | NSE public-issues pages [S]; unofficial scrapers exist (Apify) — **respect ToS; prefer official downloads** |
| BSE/NSE **XBRL** financial results | machine-readable P&L/BS/CF for listed peers (comparables) | e.g. BSE XBRL file links seen in AU filings; third-party API DalalOS [S] |
| SEBI ICDR & LODR regulations | disclosure checklist = rule-based "completeness" checks | sebi.gov.in |
| MCA21/ROC filings | promoter/company filings (some paid) [U] | |
| Chittorgarh etc. | IPO calendar, GMP (retail-oriented; not authoritative) [S] | |
| RBI/FBIL/CCIL | rates, yield curves for treasury-side investment notes [U] | |
Extraction tip: DRHP = hundreds of pages; sections to target: Risk Factors, Objects of the Issue, Capital Structure, Financial Information (restated), Management Discussion, Legal & Other Information (litigation tables), Related Party Transactions. Build page-level provenance (page+bbox) from day one.

## E. Prototype infra & compliance posture to claim
- India-region hosting (AWS ap-south-1/2 mirrors AU's AWS use [V AR]); Docker Compose for local demo; secrets via SOPS/Vault; SBOM of our own app generated with Syft in CI (self-consistency with Statement 4 story).
- Mock AU core APIs (OpenAPI) for actions — **never real customer data**; synthetic personas in 5+ languages.

## F. Time/effort feasibility (rough, U)
Prototype phase window ≈ 3 weeks (9 Dec idea deadline → 28 Dec finale); team ≤4. A believable scope: 1 vertical slice demo + eval harness + security/compliance dashboard. Hosted APIs cut effort; OSS self-host adds ops burden.
