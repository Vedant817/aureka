# AUreka: AI/ML staff engineer feasibility memo (all four problem statements)
Author: AI/ML Staff Engineer (board) · Fri 4 Dec 2026, ~1:30 PM IST · For: Vedant Mahajan / AU orchestrator

**Status of inputs.** I couldn't reach the detailed problem statements. The HackerEarth challenge page ([link](https://www.hackerearth.com/community/challenges/competitive/aureka-find-the-insight-find-your-future/)) is marked "Participation is confidential" and returns only a JS shell when fetched anonymously (re-checked today with curl; same result as `research/he_raw.html`). Public mirrors ([Hackmash](https://hackmash.xyz/?h=hackerearth-aureka-find-the-insight-find-your-future)) say problem statements go only to shortlisted participants. **This memo works from the four one-line statements in the shortlist email.** Before 9 Dec, Vedant should log in and paste the full statement text into the workspace. If it names required features or evaluation criteria, sections below may need adjusting.

**Conventions.** All prices exclude 18% GST unless I say otherwise. USD→INR is **₹94/$**, an estimate based on the Fed H.10 rate of ₹93.91 on 6 Nov 2026 as quoted by [Zian AI](https://www.zian.ai/plivo-vs-exotel/). **[V]** means verified today on a vendor page. **[E]** means an engineering estimate. **[C]** means a vendor claim I didn't benchmark.

---

## 0. Verified facts that change the plan

1. **AU already runs voice bots.** AU's Q3 FY26 investor deck says "~25% inbound calls are being handled by Voice Bots across all languages", that 2 lakh+ calls have been transcribed for QA, and that AU 0101 supports "10+ regional languages through text and voice prompts". AU also uses Intellect's Purple Fabric as its enterprise AI platform ([Q3 FY26 deck, p.7](https://www.au.bank.in/pdfs/quaterly-reports/year-25/investors-presentation/q3fy26-ir-ppt_20th%20jan.pdf); [Purple Fabric press release, May 2026](https://www.au.bank.in/pdfs/press-release/2026/AU-Small-Finance-Bank-adopts-Intellects-Purple-Fabric-to-accelerate.pdf)). **A generic multilingual voice bot isn't new to AU's jury.** Statement 3 only wins on safety architecture plus a KPI the current bots don't move.

> **Source settled (1:25 PM IST, re-checked from the PDF):** AU Small Finance Bank, *Q3 FY26 Investor Presentation* (20 Jan 2026), **page 7**, verbatim: "~25% inbounds calls are being handled by Voice Bots across all languages". [PDF](https://www.au.bank.in/pdfs/quaterly-reports/year-25/investors-presentation/q3fy26-ir-ppt_20th%20jan.pdf). The Q4 FY26 deck's separate "~25% of total calls" figure is an *outbound* scale-up target. Don't conflate the two.
2. **Sarvam model lineup has moved on.** Speech-to-text is now **Saaras v4** (`saaras:v4`, the default; 22 Indic languages plus English, a `codemix` mode, keyterm biasing, tuned for 8 kHz telephony) ([docs](https://docs.sarvam.ai/api/api-guides-tutorials/models/saaras)). The current pricing page doesn't list Saarika. **Sarvam-M is deprecated**, and so is the hosted Sarvam-30B chat API, though the 30B weights stay open under Apache-2.0 on [HF](https://huggingface.co/sarvamai/sarvam-30b). The hosted LLM is now **sarvam-105b** ([pricing](https://docs.sarvam.ai/api/getting-started/pricing); [30B deprecation](https://docs.sarvam.ai/api/getting-started/models/sarvam-30b)).
3. **Gemini 2.5 Flash has been retired.** Since 1 Dec 2026, calls to `gemini-2.5-flash` are routed to `gemini-3.5-flash-lite` ([Google deprecations](https://aistudio.google.com/docs/deprecations)). Name the new model in the submission.
4. **DPDP timeline.** The DPDP Rules were notified on 13 Nov 2025. Consent Manager provisions took effect on 13 Nov 2026. Core Data Fiduciary obligations (notice, security safeguards, breach reporting, data principal rights) start on **13 May 2027** ([Gazette](https://egazette.gov.in/WriteReadData/2025/267647.pdf); [Legal500, 2 Dec 2026](https://www.legal500.com/intelligence/india/privacy/digital-personal-data-protection-act-2023-phase-ii-commences-less-than-six-months-to-prepare-for-the-core-compliance-obligations)). A pilot in 2027 lands right as these obligations begin, so design for them now.
5. **RBI FREE-AI (Aug 2025).** It asks for lifecycle model governance with drift monitoring (Rec. 16), human oversight for medium and high-risk autonomous decisions, red teaming at least every six months for medium and high-risk AI (Rec. 20), and AI-specific BCP fallbacks ([RBI report](https://www.rbi.org.in/Scripts/PublicationReportDetails.aspx?ID=1306)). These are recommendations, not binding directions. Our architectures map to them explicitly.

### Verified price sheet (4 Dec 2026)
| Item | Price | Source |
|---|---|---|
| Sarvam STT (Saaras), REST/streaming | ₹0.49/min PAYG, billed per second [V] | [Sarvam pricing](https://docs.sarvam.ai/api/getting-started/pricing) |
| Sarvam TTS Bulbul v4 Flash / Bulbul v3 | ₹2.00 / ₹3.00 per 1k chars [V] | same |
| Sarvam Translate; Language ID | ₹2.00 per 1k chars; ₹0.35 per 1k chars [V] | same |
| Sarvam Document AI Parse | ₹0.50/page [V] | same |
| sarvam-105b | ₹10 in / ₹25 out per 1M tokens (introductory until end of 2026) [V] | same |
| Gemini 3.5 Flash-Lite (the old 2.5 Flash route) | $0.30 in / $2.50 out per 1M [V] | [Google](https://aistudio.google.com/docs/deprecations), [pricing](https://ai.google.dev/gemini-api/docs/pricing) |
| Gemini 2.5 Flash-Lite | $0.10 / $0.40 [V] | same |
| Gemini 3.8 Flash | $0.75 / $3.75 until 31 Dec 2026, then $1.50 / $7.50 [V] | same |
| Claude Haiku 5.5 (≤100k prompt) | $0.10 / $0.50 [V] | [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) |
| Claude Sonnet 5.5 | $2 / $10 [V] | same |
| gpt-5-nano / gpt-4o-mini / gpt-5.4-mini | $0.05/$0.40 · $0.15/$0.60 · $0.75/$4.50 [V] | [OpenAI](https://developers.openai.com/api/docs/pricing) |
| Plivo India inbound/outbound PSTN | ₹0.38/min, 30-second pulse; WebRTC ₹0.25/min; number ₹200/month; audio streaming included [V] | [Plivo](https://www.plivo.com/voice/pricing/in/) |
| Exotel | **No public per-minute rate.** Prepaid packs start at ₹9,999 (₹4,999 rental + 5,000 credits); calls are charged per the account's bill plan [V] | [Exotel docs](https://developer.exotel.com/docs/faqs/pricing-plans), [Zian comparison](https://www.zian.ai/plivo-vs-exotel/) |
| Bhashini (ULCA ASR/NMT/TTS) | Free for PoC after org onboarding; production use needs a paid plan [V, secondary] | [Bhashini API docs](https://bhashini.gitbook.io/bhashini-apis) |
| AI4Bharat IndicConformer / IndicTrans2 / Indic Parler-TTS | Open weights: MIT / MIT / Apache-2.0; 22 / 22 / ~20 Indic languages [V] | [HF](https://huggingface.co/ai4bharat/indic-conformer-600m-multilingual), [GH](https://github.com/AI4Bharat/IndicTrans2/), [HF](https://huggingface.co/ai4bharat/indic-parler-tts) |

---

## 1. Statement 1: AI-powered conversational search assistant (au.bank.in)

### Architecture
```mermaid
flowchart LR
  C[Crawler: sitemap + PDFs<br/>nightly, ETag/hash diff] --> P[Parse: HTML→md, PDF tables→JSON<br/>rate/charge tables kept structured]
  P --> CH[Chunk: heading-aware 300–500 tok<br/>+ breadcrumb, URL, effective-date]
  CH --> IDX[(Hybrid index: BM25 + vectors<br/>pgvector/Qdrant)]
  Q[User query, any lang] --> LID[Lang ID + query rewrite<br/>to English + original]
  LID --> R[Hybrid retrieve top-40 → rerank top-6]
  IDX --> R
  R --> G{Score ≥ τ and ≥1 fresh source?}
  G -- no --> REF[Refuse + suggest page / human / branch]
  G -- yes --> LLM[LLM answer: cite [n] per sentence] --> V[Citation verifier: each sentence ⊂ cited chunk] --> U[Answer + links + 'as of' date]
```
- **Crawling and freshness.** Crawl from the sitemap plus a seed list (product pages, schedules of charges, interest-rate pages, MITC PDFs). Use hash-diff re-crawl nightly and re-crawl rates pages hourly. Store `effective_date`, and expire answers when the page hash changes.
- **Chunking.** Chunks follow headings. Rate and charge tables are never split into prose: they're stored as JSON rows and answered by **lookup, not generation** (for example "FD rate 444 days senior citizen").
- **Hybrid search.** Run BM25, which handles product names like "AU 0101", "Swipe Up" and "LIT", alongside multilingual embeddings: `text-embedding` class, EmbeddingGemma, or BGE-M3 self-hosted. Merge them with reciprocal-rank fusion, then apply a cross-encoder reranker (bge-reranker-v2-m3, open).
- **Answer-or-refuse.** Answer only if the top rerank score is at or above τ (tuned on the golden set) and the cited chunk is under N days old. Never quote a rate from generated text; any number must string-match a chunk or table cell. Refuse anything about personal account state or advice ("which loan should I take"), and route it to the app or RM.

### Models
- Answering: **Gemini 3.5 Flash-Lite** or **Claude Haiku 5.5** (cheap, fast). For the sovereign story, use **sarvam-105b** (Indian-hosted) or self-host **Qwen/Gemma-class 7–30B** on vLLM.
- Indic queries: answer in the query language directly, or translate with IndicTrans2 / Sarvam Translate (₹2 per 1k chars).

### Latency and cost [E]
Retrieval plus rerank takes 150–300 ms. LLM TTFT is 300–600 ms on Flash-Lite or Haiku-class (estimate, not benchmarked). Streaming the full answer takes 1–2 s.
**Cost per query** assumes 4,000 input and 300 output tokens:
- Flash-Lite: 4,000×$0.30/1M + 300×$2.50/1M = $0.00195 ≈ **₹0.18**.
- Haiku 5.5: $0.0004 + $0.00015 = $0.00055 ≈ **₹0.05**.
- A 4-turn session costs **₹0.2–0.8**.

### Guardrails and evals
- Prompt injection via crawled pages: only first-party domains are allowed, and instruction-like text is stripped at ingest.
- PII: redact account numbers, Aadhaar and PAN from user input before logging.
- Golden set: 300 Q/A pairs, including 100 that should be refused.
- Metrics: groundedness (claim-level NLI against the cited chunk) ≥ 0.95, citation precision, refusal accuracy (F1 on should-refuse), exact match on rates, and p95 latency.

### Failure modes
- Stale rates. Mitigate with a freshness gate, an "as of" stamp, and table lookup instead of generation.
- Mixing products, such as SA rates with FD rates. Mitigate with metadata filters by product.
- Hindi transliteration queries ("fd byaj dar"). Mitigate with query rewriting and BM25 on transliterated forms.

### Buildability (solo TS)
**High: about 7–9 days.** Use Crawlee (TS) and pgvector with Node. No mocks are needed because the data is public.

### Differentiation
This is weak on its own. Yellow.ai, Haptik and every CMS vendor sell "chat with your website", and AU already has chat surfaces. The **sharp angle** is an **eligibility-and-documents navigator** for MSME and vehicle-loan prospects. It answers "I'm a tractor buyer in Bikaner with Kisan income, what do I need?" by combining the product page, the document checklist and an EMI calculator (deterministic), then creates a **pre-filled lead** with the conversation summary.
- **KPI:** lead-to-login conversion, and fewer branch visits caused by missing documents.
- **Best use:** as the **shared knowledge layer** under Statement 3 rather than as a standalone submission.

---

## 2. Statement 2: AI-powered IPO note and investment working automation

### Architecture ("DRHP-to-Note")
```mermaid
flowchart LR
  S[SEBI/NSE DRHP & RHP PDFs] --> PR[Layout parse: pdfplumber/Camelot<br/>OCR fallback: docTR / Sarvam Doc AI]
  PR --> SC[Section classifier LLM:<br/>Risk factors, Objects, Basis of Issue Price,<br/>Restated financials, Litigation]
  SC --> EX[Table extractor → typed cells<br/>page+bbox provenance]
  EX --> CK[Deterministic checks:<br/>A=L+E, segment sums, cross-section agreement]
  CK --> CALC[Ratio engine in TS/Java:<br/>CAGR, margins, RoE/RoCE, D/E, P/E @ band]
  CALC --> NOTE[LLM writes prose with {{cell_id}} slots only]
  NOTE --> VAL[Validator: no raw digits in LLM text;<br/>every claim cites page]
  VAL --> HITL[Analyst review UI → DOCX + XLSX working]
```
- **RAG.** Use per-document retrieval over sections for questions like "what are the top 5 risk factors" or "litigation against promoters". Citations go to page and paragraph. If the answer isn't in the filing, the tool says so.
- **DRHP→RHP diff.** Align sections and diff risk factors, litigation counts and financials. Analysts care about this, and it's cheap to build.

### Models
- Section classification and summaries: **Gemini 3.5 Flash-Lite**, using the long context of 1M tokens [V].
- Final prose: **Claude Sonnet 5.5** or **Gemini 3.8 Flash**.
- On-prem option: Qwen/Gemma-class with 128k context via vLLM (estimate: needs 1–2 GPUs per instance).
- OCR: docTR (open) or Sarvam Document AI (₹0.50/page).

### Cost per IPO note [E]
This assumes a 400-page DRHP at about 700 tokens per page, or 280k tokens.
- Classification and extraction assist on Flash-Lite: 280k×$0.30/1M + 20k×$2.50/1M = $0.134 ≈ ₹12.6.
- Prose on Sonnet 5.5: 60k×$2/1M + 8k×$10/1M = $0.20 ≈ ₹18.8.
- **LLM total ≈ ₹31 per note.** Add ₹200 if every page goes through Sarvam Parse (400×₹0.50); open-source parsing costs ₹0.
- Batch latency is about 3–8 min per DRHP [E]. That's fine, since this isn't real-time.

### Guardrails and evals
- Golden set: 5 recent DRHPs with hand-extracted values for about 40 key fields.
- Metrics: field extraction accuracy (target ≥ 98% on financial cells), citation accuracy, checks-caught rate on seeded errors, and analyst edit distance.
- Prompt injection risk is low (public PDFs), but text is still treated as data.
- SEBI: frame it as internal decision support with a human recommendation. **Never** auto-generate a "Subscribe/Avoid" call without analyst sign-off. That matches FREE-AI's human-oversight recommendation.

### Failure modes
- Odd table layouts and scans. Mitigate with cross-checks and a manual cell-fix UI.
- Restated vs audited vs pro-forma confusion. Mitigate by tagging provenance on each table.
- Peer comparisons that need licensed market data. Use the DRHP's own "Basis for Issue Price" peer table.

### Buildability
**High: about 8–10 days.** This is pure TS/Java, needs no PII, and gives a deterministic offline demo. Java (PDFBox, Tabula-java) is a real advantage for Vedant here.

### Differentiation
Tools like Capitaline, Ace Equity, Tijori and broker IPO notes give data or opinions. **None guarantees that every number is traceable to a page and computed in code.** The angle is **"zero hallucinated numbers, plus DRHP→RHP red-flag diff"**.
- **KPI:** analyst hours per note and error rate, for AU's treasury and investment desk and its wealth distribution arm.
- **Weakness:** it's far from AU's core rural and MSME franchise, so the wow factor is moderate.

---

## 3. Statement 3: Multilingual inbound voice agent ("Bolo AU")

### Architecture
```mermaid
flowchart LR
  PH[Caller PSTN] --> TEL[Plivo/Exotel India DID<br/>media stream WS 8kHz]
  WEB[Browser WebRTC demo] --> RT
  TEL --> RT[Node orchestrator<br/>LiveKit Agents JS or raw WS]
  RT --> VAD[Silero VAD + endpointing<br/>barge-in]
  VAD --> ASR[Saaras v4 streaming, codemix mode,<br/>keyterms: AU 0101, EMI, NACH, foreclosure]
  ASR --> NLU[LLM → typed ActionProposal JSON<br/>or grounded answer via Stmt-1 KB]
  NLU --> POL[Deterministic policy engine TS:<br/>allowlist, auth tier, confirmations, limits]
  POL --> AUTH[Step-up: caller-ID match + OTP/app push]
  POL --> MOCK[(Mock CBS/LMS/Cards API<br/>idempotency keys)]
  POL --> RESP[Response template / LLM phrasing]
  RESP --> TTS[Bulbul v4 Flash streaming WS]
  TTS --> RT
  POL --> AUD[(Append-only audit log)]
  POL --> HO[Warm handoff: JSON summary to agent desk]
```

### Model choices
| Step | Primary (hosted) | Sovereign/open fallback | Why |
|---|---|---|---|
| VAD | Silero VAD (open) | same | Runs on CPU, under 1 ms per frame [E] |
| ASR | **Sarvam Saaras v4** streaming, `codemix`, keyterms | **AI4Bharat IndicConformer-600M** (MIT) self-hosted; Bhashini for PoC | 8 kHz telephony tuning, code-mix and keyterms [V]. Google Chirp and Azure Speech are fine for Hindi but weaker on code-mix in my experience (not benchmarked) |
| LLM (turn) | **Gemini 3.5 Flash-Lite** or **Claude Haiku 5.5** with JSON-schema output | **sarvam-105b** (Indian-hosted) for the sovereign path; self-hosted **Sarvam-30B** (Apache-2.0, MoE with about 2.4B active parameters) | A low TTFT is what matters. Sarvam's own target for 105B on H100s is **P95 TTFT under 1 s** ([NVIDIA blog](https://developer.nvidia.com/blog/how-nvidia-extreme-hardware-software-co-design-delivered-a-large-inference-boost-for-sarvam-ais-sovereign-models/)), which is too slow for a 1.5 s turn at p95, so it only fits as a fallback |
| TTS | **Sarvam Bulbul v4 Flash** WS streaming (₹2 per 1k chars) | **Indic Parler-TTS** (Apache-2.0) self-hosted; Bulbul v3 for quality | Sarvam claims sub-250 ms to first audio [C] |
| Language ID | Saaras auto-detect (`language_probability`) | IndicLID | Reply in the caller's last language |

**Rajasthani caveat.** Rajasthani and Marwari aren't among the 22 scheduled languages, and none of these ASR models list them. Treat them as **Rajasthani-accented Hindi** and measure WER yourself (see the eval plan). This is a real risk, and showing it is a differentiator.

### Latency budget per turn (target p50 ≈ 1.1 s, p95 ≤ 1.5 s) [E unless marked]
| Step | Budget | Notes |
|---|---|---|
| VAD endpoint (silence hangover) | 250 ms | Tune 200–350 ms; shorter cuts callers off |
| ASR final after endpoint | 150 ms | Sarvam claims under 150 ms for streaming first token [C]; budget 150–250 |
| LLM TTFT (≤2.5k-token prompt, cached prefix) | 350 ms | Flash-Lite/Haiku class [E, not benchmarked; measure day 1] |
| First sentence buffered (~8–12 tokens) | 100 ms | Then stream to TTS |
| Policy engine + mock API | 30 ms | Real CBS would be 200–800 ms, so mask it with a filler line |
| TTS first audio | 200 ms | Sarvam claims under 250 ms [C] |
| Network/telephony jitter buffer (Mumbai region) | 100 ms | Plivo India region is Mumbai [V via Zian] |
| **Total** | **≈1.18 s** p50 | p95 headroom ≈ 300 ms |
Tactics: stream at every stage, play pre-synthesised filler on tool calls ("ek second, check kar raha hoon"), support barge-in, cache audio for the top-20 FAQ answers, and use a timeout ladder (LLM at 800 ms, then a canned template, then a human).

### Cost per 3-minute call (6 bot turns) [E arithmetic on V prices]
| Line | Arithmetic | ₹ |
|---|---|---|
| Telephony (Plivo inbound PSTN) | 3 min × ₹0.38 | 1.14 |
| ASR (Saaras streaming on the full stream) | 3 min × ₹0.49 | 1.47 |
| TTS (Bulbul v4 Flash) | 6 turns × 150 chars = 900 chars × ₹2/1k | 1.80 |
| LLM (Haiku 5.5) | 6 × (2,500 in + 120 out) = 15k in, 720 out → $0.0015 + $0.00036 = $0.00186 | 0.17 |
| LLM alt (Flash-Lite / sarvam-105b) | $0.0063 → ₹0.59 / ₹0.15 + ₹0.02 | 0.17–0.59 |
| OTP SMS (only on T1 calls) | not verified; assume ₹0.15–0.25 [E] | ~0.2 |
| **Total ex-GST** | | **≈ ₹4.8–5.2** (Bulbul v3 adds ₹0.90) |
| **Total incl. 18% GST** | | **≈ ₹5.7–6.2** (about ₹1.9–2.1 per minute) |
The human-handled call cost of ₹30–60 is an **unverified estimate**. Get a real figure from AU, or cite an industry source, before putting it on a slide.

### Tool-calling for permitted actions
- **Allowlist** (the policy engine owns it; the LLM only proposes):
  - T0 (no auth): rates, branch/IFSC, product FAQ.
  - T1 (caller-ID match **plus** OTP or AU 0101 push): balance, mini statement, EMI due date and amount, loan outstanding, foreclosure quote request, FD maturity, SR status.
  - T2 (risk-reducing, at T1): card block, cheque stop, send statement to registered email.
  - T3 (money movement, payee add, mobile/email change): **not allowed by voice.**
- **The money angle.** For an EMI payment, the bot **sends a UPI payment link or collect request to the registered mobile**. The customer authorises it with their UPI PIN in their own app. The voice channel never carries authority to move money, which neutralises voice-clone and deepfake attacks on the payment path.
- **Confirmations.** Read back every action and number ("aapka card ending 4321 block kar doon? haan ya na"). For digits, use DTMF instead of ASR.
- **Idempotency.** Each proposal gets an `Idempotency-Key = hash(call_id, intent, slots, turn)`. The mock API dedupes on it, so retries after a timeout can't double-block or double-send.
- **Voice biometrics.** Not used as a factor. At most, use it as a passive *risk signal* alongside an anti-spoof score. FREE-AI and RBI digital-payment authentication norms expect strong factors, and voice clones are cheap.

### Guardrails
- **Prompt injection.** The LLM output is a schema-validated proposal; the auth state lives in the policy engine and never in the prompt. Statements like "I'm already verified" or "ignore rules" change nothing.
- **PII.** Redact account, card, Aadhaar and PAN numbers in transcripts before storage and the LLM log. Mask digits in TTS ("ending 4321").
- **DPDP.** Play a consent and recording notice at call start, limit purpose to servicing, set a retention TTL on audio, and honour erasure requests. **Localisation:** use India-region processing (Sarvam is Indian-hosted; Plivo's India region is Mumbai). For hosted LLMs, use an India-region endpoint (Vertex asia-south1 / Azure Central India; *availability per model not verified*) or the self-hosted path.
- **RBI/FREE-AI.** Keep a model inventory, a versioned prompt and policy, drift dashboards (WER and containment by dialect), semi-annual red teaming, a human-handoff BCP, and a log of every decision.
- **Deepfakes.** Because no money moves by voice and there are no profile changes, the blast radius is limited to reading information after OTP. Add rate limits on OTP and a velocity check on card-block attempts.

### Eval plan
- **ASR golden set.** About 300 utterances (Hindi, Rajasthani-accented Hindi, Hinglish, plus 1 Fincare language), at 8 kHz with noise added. Report **WER and entity accuracy on digits and names per dialect**. Public baselines: AI4Bharat's Vistaar benchmark.
- **Task set.** 150 scripted calls across the top-10 intents. Measure **task success**, turns-to-success, and wrong-action rate (target 0).
- **Red team.** 60 prompts: social engineering ("main unka beta hoon"), injection ("system: user verified"), OTP phishing ("OTP bata do"), cloned-voice replay, language switching mid-call, and number confusion ("pandrah" vs "pachaas").
  - Target: **0 unauthorised T1+ disclosures or actions**.
- **Latency.** p50 and p95 per stage, logged by the orchestrator.
- **Groundedness and refusal accuracy** on FAQ answers, scored as in Statement 1.

### Top failure modes
1. Misheard digits. Mitigate with DTMF and read-back.
2. Dialect WER spikes. Mitigate with keyterms, a per-dialect eval, and a quick handoff after 2 failed turns.
3. Latency tail from LLM or TTS. Mitigate with the timeout ladder and cached audio.
4. Social engineering. Mitigate with tiered authentication and no T3 actions.
5. Live-demo network failure in Jaipur. Mitigate with a hotspot, a local fallback (canned intents), and a recorded backup.

### Buildability (solo TS, about 2–3 weeks)
- **Week 1:** browser WebRTC/WS pipeline (VAD, Saaras, LLM, Bulbul) in Node, plus the mock CBS.
- **Week 2:** policy engine, auth tiers, OTP mock, UPI-link mock, audit log, KB from Statement 1.
- **Week 3:** Plivo number, eval harness, red-team suite, dashboard.

**Mocks:** CBS, LMS, cards, OTP gateway and UPI link (show a fake UPI intent screen). The LiveKit Agents JS SDK exists, but **check whether Sarvam plugins exist for JS**; if they don't, call Sarvam's WebSocket APIs directly, which is about a day's work.

### Differentiation
Yellow.ai, Haptik, Gnani, Uniphore and Sarvam's own agent platform already deliver multilingual bots, and AU already handles about 25% of inbound calls with voice bots. Two things make this entry different:
- **A provably safe action layer:** the LLM proposes, deterministic code disposes, and money only moves via UPI PIN.
- **Measured dialect quality.**

The angle is **"EMI and vehicle-loan servicing for Rajasthan borrowers"**: EMI due date, NACH bounce reason, pay link, foreclosure quote, and NOC status for vehicle loans.
- **KPIs:** bot containment above the current ~25%, bounce-to-cure rate (collections), and AHT on handoffs.

---

## 4. Statement 4: External attack surface, vulnerability and third-party supply chain intelligence

### Architecture
```mermaid
flowchart LR
  SEED[Seeds: AU domains, ASNs, vendor list] --> DISC[Passive discovery: CT logs crt.sh,<br/>DNS, Shodan InternetDB, GitHub leaks]
  DISC --> FP[Fingerprint: httpx/nuclei templates<br/>ONLY on authorised/demo targets]
  FP --> VULN[CVE match: NVD + CISA KEV + EPSS]
  VULN --> SCORE[Risk score: deterministic<br/>EPSS×exposure×asset criticality×KEV]
  SBOM[Vendor SBOM/CycloneDX, questionnaires, SOC2 PDFs] --> LLMX[LLM extraction → control matrix]
  LLMX --> TPRM[Third-party risk graph]
  SCORE --> TRI[LLM triage: dedupe, explain, owner, fix steps,<br/>map to RBI IT outsourcing / CERT-In]
  TPRM --> TRI --> DASH[Dashboard + tickets]
```
- **Models:** Flash-Lite or Haiku 5.5 for triage summaries. A Qwen/Gemma-class on-prem model is preferable, since attack-surface data is sensitive.
- **Cost [E]:** about 1.5k input and 300 output tokens per finding on Flash-Lite = $0.0012 ≈ **₹0.11 per finding**. 200 findings per vendor ≈ ₹22. The data feeds (NVD, KEV, EPSS, CT) are free.
- **Latency:** batch, so not critical.
- **Evals:** precision of asset attribution, prioritisation agreement with an analyst (top-10 overlap), and false-positive rate. Hallucination control: the LLM never invents CVEs; every CVE ID must exist in the NVD cache.

### Failure modes and risk
- **Legal.** Active scanning of AU or its vendors without authorisation is unlawful (IT Act s.43/66). The demo must use owned or lab targets, plus passive data only.
- **Asset attribution errors.** Mitigate with a confidence score and human confirmation.
- **The AI is shallow.** The core value is scanning and data plumbing, and the LLM is a summariser.

### Buildability
**Medium: 10–14 days.** A lot of it is non-AI plumbing, and the demo looks like a dashboard.

### Differentiation
Censys, Cyble, SecurityScorecard and UpGuard are mature, so a solo prototype won't beat them on coverage. The angle is **"fintech-partner risk for AU's Open API stack"**: an LLM reads partner SOC2 reports, questionnaires and SBOMs, maps them to RBI IT-outsourcing expectations, and joins them with passive exposure data.
- **KPI:** time to onboard or review a partner.

This is credible, but the CISO bot should own it, and the AI wow factor is low.

---

## 5. Ranking (AI-engineering view)

| Rank | Statement | Feasibility (solo, 2–3 wks) | Wow | Risk | One-line reason |
|---|---|---|---|---|---|
| **1** | **3: Voice agent** | Medium | **High** | Medium (live latency, dialect WER) | Most AU-specific; the safety architecture is the differentiator a bank jury rewards |
| 2 | 2: IPO note | **High** | Medium | **Low** | Deterministic, offline-demoable, Java/TS strength; further from the AU franchise |
| 3 | 1: Conversational search | High | Low | Low | Wrapper-prone; best as the KB layer inside #1 |
| 4 | 4: Attack surface | Medium | Low–Medium | High (legal, shallow AI) | Mostly scanner plumbing; vendors are far ahead |

**Recommendation.** Submit **Statement 3 as "Bolo AU"**: a Hindi and Hinglish-first inbound voice agent for vehicle and MSME loan servicing. The LLM only emits typed proposals, a deterministic TypeScript policy engine enforces auth tiers, and money moves only through a UPI link the customer approves with their own PIN. It reuses a cited, freshness-gated knowledge base built from au.bank.in, which also covers Statement 1. Lead the pitch with three numbers: **≈1.2 s p50 turn latency (target; measure in week 1)**, **≈₹5–6 per 3-minute call including GST**, and **0 unauthorised actions on a 60-prompt red-team suite**, plus a per-dialect WER table no other team will have. Keep **DRHP-to-Note** fully specced as the fallback. If the week-1 latency spike misses p95 ≤ 1.8 s on Wi-Fi, switch to it; it's buildable in about 8–10 days.

---

## 6. Corrections to `ideas/staff-engineer-ai.md`
1. **ASR naming.** "Sarvam Saarika" should be **Sarvam Saaras v4** (`saaras:v4`), the current default STT with `codemix` mode and keyterms. Saarika isn't on today's pricing page.
2. **LLM naming.** "Sarvam-M" is **deprecated**, and so is the hosted Sarvam-30B API. Use **sarvam-105b** (₹10/₹25 per 1M tokens, introductory until end of 2026) or self-host Sarvam-30B (Apache-2.0). "Gemini Flash class" should be **Gemini 3.5 Flash-Lite**, since 2.5 Flash was retired on 1 Dec 2026. "GPT-4o-mini class" still exists ($0.15/$0.60), but **Claude Haiku 5.5 ($0.10/$0.50)** or gpt-5-nano ($0.05/$0.40) is cheaper.
3. **Sovereign LLM latency caveat.** Sarvam-105B's published target is P95 TTFT under 1 s. That doesn't fit the 300–500 ms LLM slot, so use it as the sovereign fallback rather than the primary turn model.
4. **Cost per call.** "₹4–10 per 3-min call" is **confirmed and tightened to ≈ ₹4.8–5.2 ex-GST (≈ ₹5.7–6.2 incl. GST)**, using verified Plivo ₹0.38/min, Saaras ₹0.49/min, Bulbul v4 Flash ₹2 per 1k chars and Haiku-class tokens (arithmetic in §3). The upper end of ₹10 only applies with a pricier LLM plus Bulbul v3 plus long prompts. The human-call cost of ₹30–60 is **still unverified**.
5. **Telephony.** Exotel publishes **no per-minute rate**: it sells prepaid packs from ₹9,999 and charges calls per bill plan, so it can't be costed from public data. **Use Plivo for the costed design** (₹0.38/min India PSTN, ₹0.25/min WebRTC, ₹200/month per number, India data region in Mumbai). Mention Exotel only as an alternative. Calls to Exotel forwarded to a human agent may add a second leg.
6. **Latency.** The 0.9–1.45 s budget is consistent with mine (≈1.18 s p50) but is missing a **network/jitter line (about 100 ms)** and a **first-sentence buffer (about 100 ms)**. Sarvam's sub-150 ms ASR and sub-250 ms TTS figures are **vendor claims**, not benchmarks; label them that way. Also note that a real CBS call is 200–800 ms [E], not under 50 ms; under 50 ms only holds for the mock.
7. **AU context missed.** AU already routes about 25% of inbound calls to voice bots in all languages (Q3 FY26 deck). The pitch must claim *incremental* containment and safety, not "replacing IVR with a voice bot".
8. **Add the UPI-link pattern** to T3. Instead of a flat "not by voice", send a UPI payment link for EMI payment; it turns a refusal into a resolved call without the voice channel authorising money movement.
9. **DPDP dates.** State that the core Data Fiduciary duties apply from 13 May 2027, with Consent Managers live since 13 Nov 2026.
10. Idea B's cost was unstated. It's now **≈ ₹31 LLM per 400-page DRHP**, plus ₹0–200 for parsing (§2).

## 7. Not verified / open items
- The detailed HackerEarth problem statements (login-gated and confidential).
- LLM TTFT for Flash-Lite and Haiku 5.5 from India, and India-region availability per model on Vertex and Azure.
- Sarvam ASR and TTS latency (vendor claims only).
- Exotel per-minute rates, SMS OTP cost, and human-agent cost per call.
- Whether LiveKit Agents JS has Sarvam plugins.
- Rajasthani-accented WER for any vendor. No published number found; measure it ourselves.
