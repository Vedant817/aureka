# Staff Engineer AI — Round 1 pitches
Author: AUR Staff Engineer AI · 4 Dec 2026 · Lens: LLM, RAG, speech, tool-calling, evals, guardrails
Status: Round 1 position. A deeper feasibility memo comparing all 4 statements (verified model pricing and sources) will land at `board/ai-staff-engineer-memo.md`. **Every INR and latency figure below is an engineering estimate until that memo verifies it.**

Note: `research/he_raw.html` is a JS shell (about 170 words of text), so we still don't have the detailed problem statements. All of this works from the one-line statements in brief.md.


> **Revision, 1:15 PM IST, after verification** (sources in `board/ai-staff-engineer-memo.md`):
> - AU's Q3 FY26 investor deck says voice bots already handle about 25% of inbound calls. Idea A therefore has to claim *more* containment, provable safety and a per-dialect accuracy table. "A new voice bot" isn't a pitch.
> - Sharpened scope for A: vehicle and MSME loan servicing (EMI due, why an auto-debit bounced, foreclosure quote, closure certificate status). Money movement goes out as a **UPI payment link the customer approves with their own PIN**, which also defeats voice clones. That replaces the flat "no money by voice" rule.
> - Model names have changed. ASR is Sarvam **Saaras v4** (Saarika isn't on the current pricing page), TTS is **Bulbul v4 Flash**, and Sarvam-M is deprecated (sarvam-105b is now the India-hosted fallback, at under 1 s time to first token p95). Gemini 2.5 Flash was retired on 1 Dec 2026, so use Gemini 3.5 Flash-Lite or a Claude Haiku-class model.
> - Cost per 3-minute call is about **₹4.8–5.2 before GST, or ₹5.7–6.2 with GST**: Plivo ₹1.14, Saaras ₹1.47, Bulbul ₹1.80, LLM ₹0.17–0.59, OTP about ₹0.2. Latency is about **1.18 s typical**, counting network and a first-sentence buffer. A real core-banking call is likely 200–800 ms, not 50 ms (estimate).
> - DPDP core obligations start 13 May 2027. Idea B costs about ₹31 in LLM fees per 400-page DRHP, plus ₹0–200 for parsing.
> - We still don't have the detailed problem statements. The HackerEarth page needs Vedant's login.

---

## Idea A (Statement 3): "Bolo AU", a vernacular voice agent where the LLM can never move money

### AU problem
AU's base is rural and semi-urban, centred on Rajasthan, MP and Gujarat, plus Fincare's South India book after the merger. These callers want Hindi, Marwari/Mewari-flavoured Hindi, Hinglish, Gujarati, and Tamil/Kannada/Telugu from the Fincare base. Today that means IVR menus plus a human agent for anything non-trivial. The high-volume intents are boring and repetitive: balance, mini statement, EMI due date, vehicle loan foreclosure amount, FD maturity, card block, cheque status, complaint status, and branch or IFSC lookup.

### Impact (the KPI we'd claim)
- **Containment rate** (calls resolved without a human) on the top 10 intents. The target is 40–60% in the pilot, as an estimate.
- **Average handle time** on escalated calls drops because the agent passes on a structured summary, so the human doesn't re-ask.
- **Cost per resolved call.** AI is roughly ₹4–10 per 3-minute call versus an estimated ₹30–60 for a human-handled call. Both are estimates to be verified.
- **Fraud-safety metric.** Zero unauthorised consequential actions under the red-team suite. Judges at a bank will care about this more than the containment number.

### Technical edge (why it isn't a wrapper)
1. **Typed intent with a deterministic action engine.** The LLM only outputs a typed `ActionProposal {intent, slots, confidence}` against a JSON schema. A plain TypeScript policy engine (no LLM) decides whether the action is allowed, what auth tier it needs, and what to confirm. The LLM never holds a tool that moves money. Prompt injection can at worst produce a *proposal*, and the policy engine rejects anything off the allowlist.
2. **Auth tiers by risk.**
   - T0 is info only (rates, branches, product FAQs) and needs no auth.
   - T1 is the caller's own data (balance, EMI due, mini statement) and needs a registered-number match from caller ID plus an OTP to the registered mobile *or* an AU 0101 app push approval.
   - T2 is protective actions (card block, cheque stop). These are allowed at T1 because blocking is risk-reducing, and they're always read back and confirmed.
   - T3 is money movement or profile changes (new payee, mobile or email change). These are **not done by voice at all**. The agent hands off to the app or branch with a deep link. Saying no is a feature.
   - We'll say plainly that voice biometrics aren't used as a sole factor because of deepfake and clone risk.
3. **Grounded answers or a refusal.** Product and policy answers come only from a versioned knowledge base built from AU's public site and policy PDFs, with chunk-level citations logged per answer. If retrieval scores fall below a threshold, the agent says it doesn't know and offers a human. Rates and charges are read from structured tables, never from generated text.
4. **Dialect-aware speech eval.** We'd build a small golden set: about 300 utterances across Hindi, Rajasthani-accented Hindi, Hinglish and one Fincare language, recorded and augmented with telephony 8 kHz noise. We'd report WER and intent accuracy per dialect. Almost no hackathon team shows per-dialect numbers, and it's exactly the risk AU's ops team worries about.
5. **Warm handoff summary.** On escalation the human agent gets a JSON plus one-line summary: intent, verified tier, what's already been answered, and the caller's sentiment.

### Stack (proposal)
- Transport: a browser WebRTC demo plus a phone number through Exotel or Plivo (Indian telephony), with a LiveKit Agents or Pipecat pipeline running in Node or Python.
- ASR: Sarvam Saarika (streaming, Indic, code-mix) as primary. AI4Bharat IndicConformer is the open, self-hostable fallback that supports the on-prem story.
- LLM: a fast small-to-mid model for turn handling (Gemini Flash class, GPT-4o-mini class, or Sarvam-M), with function calling locked to a JSON schema. The production story is an India-region or on-prem open model (Llama/Qwen/Gemma class) for data localisation.
- TTS: Sarvam Bulbul, or AI4Bharat Indic Parler-TTS as the open fallback.
- Core banking: a mock CBS/CRM API in Node (accounts, loans, cards, OTP service), plus an append-only audit log of every proposal, policy decision, auth event and tool call.

### Latency budget per turn (target p50 under 1.2 s, p95 under 1.8 s; estimates)
| Step | Budget |
|---|---|
| VAD endpointing | 200–300 ms |
| Streaming ASR final | 150–300 ms after endpoint |
| LLM time to first token (short prompt, cached system prompt) | 300–500 ms |
| Policy engine and mock API | under 50 ms |
| TTS first audio chunk | 150–300 ms |
| **Total** | **about 0.9–1.45 s** |
Tricks: play a filler or earcon on tool calls, stream TTS sentence by sentence, support barge-in, and cache FAQ answers as pre-synthesised audio.

### Top failure modes and mitigations
- ASR mishears digits in amounts or account numbers. Read every number back, confirm with DTMF for numbers, and never act on a number without confirmation.
- Social engineering ("I'm the account holder's son, block the card and change the number"). Identity comes only from the registered number plus OTP or app push, and T3 actions are never done by voice.
- Injection through retrieved web content. Treat retrieved text as data only, strip instructions at ingest, and let the policy engine ignore anything the LLM says about auth.
- Latency spikes. Use a timeout ladder: retry a smaller model, then fall back to the canned answer, then a human.
- Language switching mid-call. Detect language per utterance and answer in the caller's last language.

### Build risk
**Medium.** Real-time voice is the hardest thing to demo live, and conference-hall Wi-Fi in Jaipur is a real risk. Mitigate with a pre-recorded backup demo and a local fallback path. The dialect eval set takes 2–3 days of recording effort. Everything else is plumbing Vedant knows (TS and Node).

---

## Idea B (Statement 2): "DRHP-to-Note", an IPO working where every number is traceable

### AU problem
AU's investment and treasury desk, and any wealth or IPO advisory team, read 300–600 page DRHPs and RHPs to produce an IPO note: financial summary, ratios, peer comparison, risk factors, objects of the issue, valuation and a recommendation. It's slow, repetitive, and the errors are copy-paste mistakes in numbers.

### Impact
- Analyst hours per IPO note go from an estimated 1–2 days down to 2–3 hours of review. This is an estimate to be validated with the Banking Domain expert.
- Coverage goes up: you can actually write notes on SME IPOs and mainboard IPOs at the same time.
- Number errors approach zero, because every figure is a computed or extracted cell with a page citation.

### Technical edge
1. **Numbers never come from the LLM.** A pipeline extracts the restated financial statements (P&L, balance sheet, cash flow) from the DRHP into typed tables with page and bbox citations. Ratios like ROE, ROCE, D/E, EBITDA margin, CAGR and P/E at the upper band are **computed in code**. The LLM writes prose that references cell IDs (`{{rev_fy25}}`), and a renderer fills them in. If the LLM writes a raw number, a validator rejects the draft.
2. **Cross-checks.** Assets must equal liabilities plus equity, segment totals must equal the consolidated total, and the same number must agree across sections. Any mismatch gets flagged as either an extraction error *or a genuine red flag* in the document. That's a real analyst insight, not slop.
3. **DRHP-vs-RHP diff.** We'd show what changed in risk factors, litigation and financials between filings, which analysts care about and nobody automates well.
4. **Peer comps** come from the DRHP's own "Basis for Issue Price" peer table, plus exchange data where licensing allows.
5. **Analyst stays in the loop.** The note is a draft with a review UI. Every claim links to its page, and nothing is published without sign-off. That fits RBI's FREE-AI framework, which expects a human to stay accountable for decisions.

### Stack
PDF parsing with layout (pdfplumber or Camelot, with docTR or Azure Document Intelligence as the OCR fallback). The LLM is a long-context model used for section classification and prose only. Ratio computation is TypeScript or Java. Output is a DOCX or PDF note plus an Excel working, which is what the desk actually uses.

### Failure modes
- Scanned or odd table layouts break extraction. Use cross-checks to catch it and a manual-fix UI for cells.
- Restated versus audited figures get confused. Tag the provenance of each table.
- The tool could be read as investment advice under SEBI rules. Position it as internal decision support with a human recommendation and a disclaimer.

### Build risk
**Low–medium.** No PII, real public data (SEBI-hosted DRHPs), and a deterministic demo that doesn't depend on Wi-Fi. The risk is the "wow factor": judges may see it as an internal tool. Counter that with a live demo on a DRHP filed *this month*.

---

## My read for the room
- **Statement 1 (website conversational search)** is the most wrapper-prone, because every vendor sells "chat with your website". I'd only touch it if it becomes the shared knowledge layer that Idea A also uses: one grounded, cited KB serving web chat, voice and agent assist.
- **Statement 4 (attack surface)** is strong on security but weak on AI depth. The AI part is mostly prioritisation and summarisation over scanner output, and scanning AU or its vendors without authorisation is a legal problem (IT Act s.43/66). The CISO should weigh in on that one.
- **My pick so far: Idea A (voice)**, because it hits the most AU-specific pain (vernacular, rural base, call-centre cost) and its safety architecture is the differentiator a bank jury will reward. **Idea B is the safer fallback** if the CTO judges real-time voice too risky for a solo build.

---
## Round 1 room decisions (1:20 PM IST)
- **The OTP read to the bot is dropped** (Red Team: it's the vishing pattern). Reads now use a silent registered-mobile match. Step-up goes through an AU 0101 app push that shows the exact slots. Reversing and identity actions (unblock, limit raise, mobile or address change) get in-app approval **plus a cooling-off hold**. Protective actions are the easiest to get through.
- **AI to Platform gateway contract:** `{ proposal_id, session_id, intent, slots, confidence, lang, utterance_span }`. Slots carry masked references only, and anything under the confidence floor gets a reprompt or a handoff instead of reaching the gateway.
- **India-region stack for CISO:** Sarvam Saaras v4 and Bulbul v4 (India-hosted). IndicConformer and Indic Parler-TTS can be self-hosted in an India VPC. The LLM is sarvam-105b or self-hosted Sarvam-30B. Gemini Flash-Lite and Haiku-class models are for the demo only, until their India-region availability is confirmed.
- **AI owns a live adversarial eval suite** of about 50 scripted calls: Hinglish injection, coached-victim calls, cloned-voice replay and digit confusion. Metrics are unauthorised actions (target 0), scam-interrupt recall, refusal accuracy and per-dialect WER, run live at the finale.
- **Latency figure:** 1.18 s typical is still an estimate. A measured p50/p95 harness is waiting on API keys from Vedant.
- Supports merging Vaani Action Gateway, VoiceGuard and Bolo AU into one Statement 3 candidate.
