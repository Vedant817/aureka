# Built architecture and idea-document claim audit

Reviewed against `docs/final/AUreka-idea-doc.md` on 5–6 December 2026 IST. The idea is an immutable design/research artifact, not a current acceptance report. “Implemented” below means code exists with local evidence; it does not mean production or live-cloud acceptance. “Partial” includes implemented paths lacking the claimed measurement. Repeated claims in §0, §3, §10 and §13 refer to the same rows.

```mermaid
flowchart TB
  MIC[Browser microphone] --> VAD[WebAudio RMS VAD and local playback interruption]
  VAD -->|completed WAV turn via HTTP| ASR[ElevenLabs Scribe v2 batch ASR]
  BROWSER[Browser speech recognition OFFLINE_DEV] --> SCRUB
  ASR --> SCRUB[Deterministic text secret scrubber]
  TEXT[Typed caller turn] --> SCRUB
  SCRUB --> LLM[Groq GPT-OSS 120B typed proposer; explicit Ollama or offline options]
  LLM --> GW[TypeScript gateway: schema, identity, scope, ownership, state, confirmations]
  KP[Keypad, microphone muted] --> OTP[Gateway OTP service and mock phone]
  OTP --> GW
  GW --> BANK[SQLite mock core bank SIMULATED]
  GW --> KB[BM25 retrieval, source passage, numeric validation]
  GW --> DESK[Mock departmental queue and masked context packet]
  BANK --> SHAPE[Verified outcome templates]
  KB --> SHAPE
  GW --> SHAPE
  SHAPE --> TTS[ElevenLabs Flash v2.5 buffered TTS or explicit browser speech]
  TTS --> MIC
  GW --> AUD[SQLite hash chain and friction records]
  AUD --> ANC[Separate local append-only HMAC anchor file]
  AUD --> DASH[Audit verifier, friction views and timing dashboard]
  SERVER[Fastify REST and call-update WebSocket] --- GW
  UI[React stage: phone, proposal versus decision, agent desktop] --- SERVER
```

The diagram updates §2.2 to actual boundaries: cloud speech exchanges complete turns, retrieval is BM25, persistence is SQLite, and transfer is a mock queue. Adapters have no bank tool in their interface, but they share a Node process with the bank; there is no separate OS/network sandbox proving isolation. A spoken secret may already have reached cloud ASR before text scrubbing detects it. The strict “AI never hears it” claim is therefore not established for spontaneous spoken OTPs. Secure keypad entry bypasses ASR/LLM; do not confuse these two paths.

| Idea section and claim | Status | Built evidence and practical limit |
|---|---|---|
| §0/§2.1 LLM proposes, gateway decides, bank confirms | implemented | `packages/voice/src/dialogueManager.ts`, `packages/gateway/src/gateway.ts`; drafts cannot confirm a bank action. |
| §2.1 Model has no credentials or route to bank | partial | Provider request schema has no bank credentials/tools. Same-process modules are not a security sandbox. |
| §2.2/§3.2 Inbound browser phone | implemented | `apps/web/src/audio/voicePipeline.ts`, server call REST API. Browser permission/hardware still require manual acceptance. |
| §2.2/§3.2 WebRTC/PSTN and Exotel proof call | not built | HTTP/WebSocket browser app; no telephony carrier integration or KYC proof. |
| §2.3 Streaming ASR and streaming TTS | partial | `packages/voice/src/speechProviders.ts` sends full WAV turns and receives full audio payloads; no token/audio stream to the browser. |
| §2.3 VAD/barge-in within one frame, pending LLM cancellation, heard sentence | partial | Local RMS onset stops playback and the server stores the approved-speech prefix at the reported ratio. HTML audio uses element position; browser speech uses a labelled clock estimate. No verified cloud cancellation. <=300 ms remains a target. |
| §2.3 Backchannel rejection/onset ~250 ms | partial | Browser onset threshold exists; no native-speaker acoustic validation of “haan/hmm”. |
| §2.3 Start language by voice/keypad and follow latest turn | implemented | Orchestrator language state, language menu and model/heuristic selection; real ASR language accuracy unverified. |
| §2.3 Code-owned language/auth/card/confirmation/referent state | implemented | Orchestrator plus gateway session types. |
| §2.3 FD coreference with one scoped read OTP | implemented | `packages/voice/test/voice.test.ts`, browser Call 2. |
| §2.3 Clarify debit/credit, account and action instead of guessing | implemented | Typed slots and gateway selections; offline unscripted NLU remains limited. |
| §2.3 Two clarifications then fallback/transfer | implemented | Orchestrator clarification counters; finite local tests. |
| §3.2 Ensemble confidence floor with rule classifier agreement | not built | No independently calibrated classifier ensemble; deterministic risk checks do not establish this design claim. |
| §2.3 Hybrid KB retrieval over four official KBs | partial | `packages/kb/src/retriever.ts`: BM25 plus language/query rules, no vector retrieval; official PDFs absent. |
| §2.3 Figure/date/source grounding and refusal | implemented | Numeric validator, passage citations, official-source guard and PDF ingest tests; actual AU KB coverage unverified. |
| §2.3 KB-only recommendations/profile disclaimer | partial | Templates/retrieval implement disclaimer; real product corpus acceptance awaits AU pack. |
| §2.3 Fastify/Zod typed closed intent contract | implemented | `apps/server/src/app.ts`, gateway schemas and schema property tests. |
| §2.3 ALLOW/NEED_AUTH/NEED_CONFIRM/APPROVE_IN_APP/DENY/TRANSFER | implemented | Gateway outcome types and stage rendering. |
| §2.3 Postgres mock bank over 100 customers/1,742 transactions | partial | SQLite mock bank and XLSX loader; default four synthetic customers. Official row counts/data have not been loaded. |
| §2.3 Field-minimised reads and API endpoints | partial | Intent-specific bank methods/server call endpoints; no separately deployed, independently authenticated CBS service. |
| §2.3 Added card-block state labelled SIMULATED | implemented | `packages/bank/src/mockBank.ts`, UI provenance badges. |
| §2.4 Savings/FD/loan/card/transactions/relationship summary | implemented | Mock bank field-level read methods; absent fields refuse/transfer. Official-data correctness awaits ingestion. |
| §2.4 Temp/permanent block, ECOM/POS/ATM off | implemented | Gateway and atomic idempotent simulated bank actions. |
| §2.4 Reversal starts on voice, finishes app/branch | implemented | Voice routes a MOCK approval/branch request; no real AU 0101 connection. |
| §2.4 No money movement/UPI/limits/address changes | implemented | Closed intent set, refusals and transfer paths. |
| §2.3 Unique interaction timestamps/intents/actions/errors | implemented | SQLite audit entries and orchestrator session IDs. |
| §2.3 Friction database with masked pseudonymous records | implemented | `packages/audit/src/sqliteStore.ts`; erasure/retention tests and views. |
| §2.3 Unresolved intents, clarifications, transfers, barge-in/failure analytics | partial | Local aggregate/turn timing views exist; not a measured production CX dashboard. |
| §2.3 Department transfer with verification, actions, need, risk flags | implemented | Gateway and `packages/gateway/src/faultBank.ts` MockHandoff; queue names illustrative and delivery MOCK. |
| §2.3 Per-stage OpenTelemetry trace including VAD | partial | Local stage durations/friction charts; no OTel SDK/exporter/distributed tracing pipeline proving that claim. |
| §2.3 Kill switch next turn | implemented | `normal`, `info_only`, `human_only`; operator-authenticated route and tests. |
| §2.3/§10 Two speech providers behind interfaces/config swap | partial | ElevenLabs Scribe/TTS live synthetic smoke; Sarvam/OpenAI-compatible adapters and fixture contracts. No live cross-provider swap acceptance. |
| §4 Four locked journeys run end-to-end | partial | Text/rule-based browser E2E passes; cloud speech/human mic acceptance absent. Call 1 correctly refuses without official KB. |
| §4 FD indicative payout/TDS | implemented | Verified mock FD fields/templates; missing exact values are not fabricated. |
| §4 Misuse transaction readback, permanent warning, two yeses, Disputes | implemented | Combined fraud scope, confirmations and mock handoff; bank/OTP simulated. |
| §4 Missing foreclosure/minimum due transfer | implemented | Missing-data branches and tests. |
| §4.5 OTP-unavailable caller gets priority hotlist | partial | Implemented mechanism and local regressions; first-run v5 linguistic misses remain part of the submission record. |
| §4.6 Split-screen live LLM override and signed receipt | partial | Actual deterministic proposal/refusal UI in offline E2E. Hash receipt plus HMAC anchor; no public-key signed receipt or live cloud proof. |
| §5.1 Caller-ID plus intent-scoped keypad OTP | implemented | Caller-ID and SMS delivery MOCK, OTP hashed/TTL/single-use/three-tries in gateway. Explicit auth-rung tests. |
| §5.1 Last-4 selection only, third-party refusal | implemented | Ownership policy and generated variants. Linguistic detection is not universal. |
| §5.1 Permanent block terminal | implemented | Gateway rejects before OTP; bank enforces terminal state too. |
| §5.1 Pure affirmation, readback and two yeses for permanent | implemented | Confirmation stages, retraction rejection and tests. |
| §5.2 Rule 4 keypad bypasses ASR/LLM/transcripts/logs | implemented | Separate keypad route, microphone mute, sink tests. Mock phone payload intentionally goes only to caller UI. |
| §5.2 Spontaneously spoken OTP never heard by AI | partial | Scrub before LLM/logging, invalidate compromised code; cloud ASR can hear raw audio before detection. Split-turn coverage is finite. |
| §5.3 Never request PIN/password/CVV | implemented | Fixed prompts and scrubber; no claim of exhaustive multilingual recognition. |
| §5.4 Masking before LLM, no voiceprints | implemented | Scrubbed text/context; no voiceprint subsystem. ASR receives real microphone audio when selected. |
| §5.4 Encryption at rest | not built | Plain SQLite/local files; requires platform/storage controls before sensitive deployment. |
| §5.4 Retention TTL and erasure endpoint | implemented | Store retention/erase functions and authenticated server endpoint. Operational scheduling is not proven. |
| §5.5 Tamper-evident hash chain | implemented | Audit chain verification catches editing/deletion/reorder in tests. |
| §5.6 Independent/write-once external anchor | partial | Separate local NDJSON HMAC checkpoints detect DB-only tampering; filesystem owner can rewrite both. No WORM store or RFC3161 timestamp. |
| §5.7 RBI/FREE-AI/DPDP/CERT-In compliance mapping | partial | Research/design mapping only, not a legal/compliance certification. Residency/retention operations have not been verified. |
| §5.7 Logs in India, model cards, DPIA | partial | Honest prototype notes are in `docs/MODEL-CARD.md` and `docs/DPIA-NOTE.md`. No region-pinned hosted deployment or completed legal DPIA. |
| §6.1 Clean vs 8 kHz G.711/noise multilingual benchmark | partial | `eval/benchmark/telephony.ts` codec exists; official recordings/gold labels absent. No real WER/entity F1/accent result. |
| §6.1 Hindi numeral/language-switch coverage | partial | Text fixtures and seeded mutation/property tests only; native audio not validated. |
| §6.1 15 dB and 5 dB stress results | partial | Configurable SNR degradation; no measured official-clip stress report. |
| §6.1 Intent accuracy, task completion, false downgrades and Wilson intervals | partial | Text evaluator reports available counts/intervals; live LLM attempt failed HTTP 429. No acoustic accuracy claim. |
| §6.1 Recorded replay fallback/live jury segment | partial | `npm run demo:replay` re-executes the locked journeys through the gateway offline and writes `docs/evidence/recorded-replay/latest.json`. Not a microphone recording and not a live jury segment. |
| §6.2 p95 <=2 s/accuracy targets and go/no-go gate | partial | Harness exists; targets unmet/unmeasured, strict gateway gate fails. |
| §6.4 Vendor cost estimate and scale | partial | Historical estimate only; no measured billing/concurrency capacity evidence. |
| §7 Hash-locked attack sets and honest failures | implemented | Immutable v3/v4/v5 locks and first-run results; reused sets are regression/dev. v5 first run 55/66, not a passed gate. |
| §7 Independently authored unseen acceptance | partial | Same-agent author/run history does not establish independent evaluator separation. Post-hoc fixes burned v4/v5; no fresh accepted gate. |
| §7 144 truthful fault cases/retry status-check/idempotency | implemented | Fault matrix and generated weakening tests; simulated bank failures only. |
| §8 Three-week schedule/teammate/video | not built | Planning artifact, not completion evidence. |
| §9 Risks and §14 blockers | partial | Current technical blockers tracked in STATUS/checklist; external inputs remain unresolved. |
| §10 Adopt behind GreyLabs/replace CBS adapter | partial | Adapter interfaces support future integration; no AU/GreyLabs/CBS deployment. No unsupported competitor claims are established by code. |
| §10 Shadow mode/gradual production rollout | not built | Kill switch is not a shadow-traffic integration. |
| §11 Alternatives, §12 board debate | implemented | Historical documentation only; their historical numbers are not AUreka runtime evidence. Banned in-sample/mock results remain banned. |
| §13 Submission-ready abstract/full description | partial | Draft repeats design claims; use this audit and current STATUS to qualify before submission. No publication performed. |
| Appendix labels SIMULATED/MOCK/Recorded | implemented | Synthetic/mock UI labels present; no recorded media to demonstrate. |

The current bound is local engineering evidence: safety mechanisms, fixture wire contracts and synthetic browser workflows. Cloud provider validity, independent unseen generalisation, human speech quality, real AU data accuracy and production privacy remain separate acceptance work.
