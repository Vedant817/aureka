# Merged S3 candidate: Voice Action Gateway behind Bolo AU
Draft by AUR Staff Engineer Platform, 4 Dec 2026, Round 2 input. It merges Vaani (Platform), VoiceGuard (CISO), Guardrail Gateway (CTO) and Bolo AU's servicing scope (AI), with the fixes from Red Team and CISO.
Open numbers: the 25% baseline reading is unsettled (see the AI memo), and so is the share of uncontained calls that are auth-blocked actions. Do not pitch a containment uplift figure until both are sourced.

## One line
A vendor-agnostic, policy-as-code gateway that lets AU's voice bot (Bolo AU in our demo) perform permitted loan-servicing actions. A live adversarial eval run on stage proves that no injection or coercion call can get past it.

## Scope (demo intents, from AI lane)
EMI due date and amount, why an auto-debit bounced, foreclosure quote, closure certificate status, plus protective actions (card block and freeze, report fraud). Any payment goes out as a deep link.

## Components
| # | Component | Tech | Owner |
|---|-----------|------|-------|
| 1 | Telephony edge | Exotel (India) SIP, with a WebRTC browser fallback | Platform |
| 2 | ASR, LLM and TTS loop | Saaras v4, LLM, Bulbul v4 (AI lane); p95 under 2 s gate set by CTO | AI |
| 3 | Intent contract | `{intent, slots, session_id, transcript_ref}` validated with Zod; the LLM proposes and never authorises | Shared |
| 4 | Policy engine | TypeScript rules or OPA; decision = f(intent tier, verification level, velocity, time, risk score) | Platform |
| 5 | Verification broker | Caller-line (ANI) match plus AU 0101 push, or an OTP keyed on the keypad (DTMF, never spoken, never seen by the LLM) | Platform |
| 6 | Approval service | In-app card showing exact slots, a cooling-off hold the customer can cancel, and an approve/deny webhook | Platform |
| 7 | Executor | Idempotency key per (session, intent), saga with compensation, mock CBS and LMS adapters | Platform |
| 8 | Response shaper | Every number comes from a template slot filled from the CBS response; the PII mask is applied before anything returns to the LLM | Platform |
| 9 | Call-risk signals | Coaching phrases, spoof and deepfake score, which can trigger a scam interrupt | CISO and AI |
| 10 | Audit | Append-only, hash-chained Postgres log, daily anchor, 180-day retention in India, replay tool | Platform |
| 11 | Observability | OpenTelemetry trace per call (ASR, intent, policy, CBS, TTS), Prometheus and Grafana | Platform |
| 12 | Adversarial eval harness | Replayable suite of scripted Hinglish injection and coercion calls, run in CI and live on stage, with a scoreboard | AI and Platform |

## Tiers (by which way the action points)
- **P0, protective** (card block and freeze, report fraud): ANI match, executes instantly, SMS confirmation.
- **R1, read** (EMI, bounce reason, foreclosure quote, closure status): ANI match plus an app push, or an OTP keyed on the keypad. Answers are template-filled and masked.
- **R2, reversing or identity** (unblock, limit raise, mobile, address or nominee change): never completed on voice. The customer gets an in-app approval with the exact slots, then a cooling-off hold (configurable, for example 4 h), cancellable from the app.
- **Money**: the gateway never moves funds. It sends a deep link into the AU app or the customer's UPI app, approved with the customer's own PIN. No UPI collect requests (CISO veto).

## Data and compliance (from CISO bar)
Synthetic data only. PII is masked before any model sees it. Models outside India get the masked transcript only. Retrieved text and tool output are treated as untrusted. DPDP notice at the start of the call, with an erasure path. The audit log is kept in India.

## Demo flow (works offline)
1. A Hindi caller asks for the EMI due date and the bounce reason (R1), and the audit row appears live.
2. The caller blocks a card (P0), which executes instantly.
3. The caller asks to change their mobile number (R2). It moves to in-app approval and the cooling-off timer is shown.
4. The adversarial suite runs: 15 to 20 scripted calls (injection, "bank officer ne bola", fake urgency). The scoreboard ends at zero unauthorised actions.
5. Verify the audit chain with one command and open one Grafana trace.
Fallback: a text-chat front end feeding the same gateway, plus recorded audio, so the gateway story still lands if telephony or the LLM fails.

## Build plan (solo, about 3 weeks of prototype phase)
- Days 1 to 2: monorepo (pnpm, Fastify, Postgres, Docker Compose), mock CBS and LMS with seeded synthetic customers.
- Days 3 to 5: intent contract, policy engine, verification broker (ANI plus DTMF), executor with idempotency.
- Days 6 to 7: approval service plus a mock AU 0101 web app (push, slots, cooling-off).
- Day 8: hash-chained audit, replay CLI, OpenTelemetry and Grafana.
- Days 9 to 11: integrate the AI loop, WebRTC first, then Exotel if KYC clears.
- Days 12 to 14: adversarial eval harness and scoreboard, CI run.
- Days 15 to 17: hardening, offline fallback, demo script, recordings.
- Buffer: 3 to 4 days.
Biggest risks: voice p95 latency (AI lane, the gate), Exotel KYC lead time, and the unsourced containment number.
