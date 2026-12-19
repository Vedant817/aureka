# AUreka Prototype — Requirements Trace (UC3)

Created 11 Dec 2026 IST. Source: `docs/research/packs/uc3-bharat-voice/problem-statement/` + `docs/research/00b-official-criteria.md`
(official PDF: https://uc.hackerearth.com/he-public-ap-south-1/UC3_Multilingual_Inbound_Voice_Agent12b91d1.pdf).
Status values: **Implemented** (code + local tests pass) · **Partial** (code exists, acceptance
missing) · **Missing** · **BLOCKED(reason)**. Evidence must be cloud-browser (Kernel) for UI flows;
local Edge E2E alone does not count as verified (see §4 of master goal).

## Judging weights (UC3 §5)
CX/conversation 30 · Multilingual 20 · Journey completion 20 · Security/audit 15 ·
Latency/reliability/ops 10 · Innovation/demo 5. Demo must include ≥1 informational,
≥1 personalised, ≥1 controlled service action, ≥1 human transfer. Not a voice-enabled FAQ.

## Task 1 — Real-time voice pipeline
| Requirement | Code | Test | Evidence | Status |
|---|---|---|---|---|
| Inbound call, preferred-language establishment | `apps/web/src/audio/voicePipeline.ts`, `packages/voice/src/dialogueManager.ts` | `packages/voice/test/`, e2e `tests/e2e/stage.e2e.ts` | Local only | Partial — browser HTTP turns, no PSTN/SIP |
| STT en/hi/Hinglish + code-mixed, accents/noise | ElevenLabs Scribe `packages/voice/src/elevenScribe.ts`; `eval/benchmark/telephony.ts` (8kHz/noise); `scripts/audio-benchmark.mjs` | TTS→ASR smoke 11 Dec: hi/ta token-F1 1.000, hinglish 0.364 (script mix), en transcript lost (script bug), mr TTS 400 | `docs/evidence/prototype/audio-benchmark-2026-12-11.json`; degraded WAVs in `audio-degraded/` (not ASR-spent, ledger cap) | Partial — n=1/lang smoke; no human-recording WER |
| Natural voice, no person imitation | ElevenLabs Flash TTS `packages/voice/src/elevenLabs.ts`, cached | `scripts/elevenlabs-smoke.mjs` | 1 live turn logged | Partial |
| Barge-in + mid-sentence correction, minimal delay | VAD local playback stop + server prefix store (`voicePipeline.ts`, `dialogueManager.ts`) | `packages/voice/test/voice.test.ts` | Local only; ≤300ms is target not measurement | Partial — Kernel mic-less evidence + honest timing TBD |

## Task 2 — Dialogue management
| Clarification instead of guessing (which card/account) | Gateway typed slots `packages/gateway/src/gateway.ts`, orchestrator clarification counters | `packages/gateway/test/*`, `eval/scenarios/*` | Local E2E | Implemented (local) |
| Context carry-over ("how much will I receive from it?") | `dialogueManager.ts` session state | FD coref test | Local call2 screenshot `docs/evidence/call2-fd-coref.png` | Implemented (local) |
| Fallback on low confidence / unavailable service; every call closes with answer/action/transfer | Kill switch `normal/info_only/human_only` (`gateway.ts:161`, `apps/server/src/app.ts:315`), two-clarification → fallback; live degraded-mode banner (`App.tsx`) | gateway tests; soak 200/200 degraded (`scripts/soak.mjs`) | Kernel home screenshot shows banner; `docs/evidence/prototype/soak-2026-12-11.json` | Implemented |

## Task 3 — KB QA (grounded, no invented rates)
| Source-grounded answers with applicable rates and citations | `retriever.ts`, `fdTenure.ts`, `validator.ts`, `loader.ts` | KB range, customer-category, amount, conflicting-source and transfer tests; orchestrator follow-up tests | Supplied DOCX/PDF imported locally, 132 chunks across four categories | Partial — the dated rate PDF has ambiguous extracted column associations, so unsupported quotes transfer |
| KB from public AU pages w/ source URL + fetch date per chunk | `packages/kb/src/publicSeed.ts` (fetched 2026-12-11 from au.bank.in interest-rates/FD/savings/personal-loan/MF pages; w.e.f. dates in asOf); `store.ts` persists source_url/fetched_at; retriever cites URL+fetched date | `packages/kb/test/kb.test.ts` public-chunk + store round-trip tests | Live pages re-fetched by independent reviewer 11 Dec (FD/loan/MF verbatim; savings chunk corrected to incremental slabs w.e.f. 1 Oct 2026) | Implemented |
| Unconfirmed rate → check-and-transfer, never fabricate | Numeric validator + refusal templates | kb tests | Call 1 refusal screenshot | Implemented (local) |
| Product recommendation, profile-dependent disclaimer | `packages/kb/src/retriever.ts` generic and FD exact-rate synthetic early-return paths append profile note when chunk `profileDependent` (loader regex flag, seed flags; FD payout carries separate indicative/TDS wording in gateway speech) | `packages/kb/test/kb.test.ts` asserts "depend on your profile" incl. T09 FD exact-rate synthetic regression (note iff `profileDependent`) | — | Partial — disclaimer logic implemented+tested on synthetic/public chunks; real AU corpus acceptance pending |

## Task 4 — Mock bank + journeys (SIMULATED)
| Mapping BSBDA/Vikaas→RuPay Classic, Digital→RuPay Platinum, Value→Visa Gold, Platinum→Platinum Debit, Royale→Royale Debit | `packages/bank/src/schema.ts: ACCOUNT_TO_DEBIT_VARIANT` | `packages/bank/test/bank.test.ts` | — | Implemented |
| 100 customers / ~1,742 txns, edge cases (dormant, overdue EMI, blocked card, multi-card, FD maturing) | `generator.ts` synthetic fixture and `loader.ts` workbook import | Bank schema, reset and mapping tests | Organizer workbook loaded locally through `bank:load`, 100 customers and 1,742 transactions. Caller and loan verification checked over HTTP | Implemented (synthetic and workbook inputs) |
| Savings/FD/loans-EMI/credit/debit/last-txns/relationship summary, field-minimised | `packages/bank/src/mockBank.ts` (SQLite), intent-specific reads | bank tests | Local E2E | Implemented (local) |
| Card controls: temp/perm block, ECOM/POS/ATM toggles; success only after verified outcome | Gateway + atomic idempotent mock actions; templates only from committed result | gateway/bank tests, fault matrix 144 cases | Local E2E | Implemented (local) |
| SIMULATED label on every row/UI/voice surface | Provenance badges, `SYNTHETIC=true`; header/caller/card-state/mock-app surfaces labelled (App.tsx:801-802, LiveStagePane.tsx:200,541,860) | web tests | Screenshots local; v8 frames: SIMULATED BANK header on cues 4/25/31 | Partial — audit 17 Dec: Warm Transfer Packet populated state (LiveStagePane.tsx:818,835+) lacks an in-card SIMULATED/MOCK qualifier (standby text at :830 says "simulated queue"; verdict line :660/:805 says "Mock handoff") — label fix recommended, not applied in docs-only pass |

## Task 5 — Auth, controls, data protection (never weaken per docs/AGENTS.md)
| LLM proposes, gateway decides, bank confirms; no bypass | `packages/voice/src/structuredProposer.ts` (no bank creds/tools), gateway ALLOW/NEED_AUTH/NEED_CONFIRM/APPROVE_IN_APP/DENY/TRANSFER | attack sets v3/v4/v5 hash-locked, property tests | — | Implemented; strict gate historically red — failures retained in `docs/STATUS.md`, never relabelled |
| Caller-ID + intent-scoped keypad OTP ladder; last-4 disambiguator only; third-party denied | `packages/gateway/src/otp.ts`, ownership policy | scope/subject tests | Local E2E | Implemented (local) |
| Explicit confirmation; permanent block = irreversibility warning + 2 yeses, terminal | Gateway confirmation stages | gateway tests | — | Implemented (local) |
| Block OTP failure → priority warm transfer 24×7 hotlisting | Gateway/MockHandoff | tests | — | Implemented (local) |
| Never PIN/password/CVV/OTP outside keypad; keypad→gateway only, never ASR/LLM/TTS/transcripts/logs/analytics/screenshots | Separate keypad route, mic mute, scrubber (`packages/kb/src/sanitizer.ts` pattern + voice scrub) | `apps/web/test/audio-privacy.test.ts`, sink tests | DOM/text/attrs exclude OTP in local E2E | Implemented (keypad path); spoken-OTP pre-mute cloud-ASR exposure is a documented Partial (KNOWN-LIMITATIONS.md) — never claim otherwise |
| Masking (last-4 only, no full numbers TTS/logs) | Scrubbers + templates | tests | — | Implemented (local) |
| Encryption/data minimisation | Minimisation Implemented; encryption-at-rest Missing (plain SQLite) | — | — | Partial |

## Task 6 — Escalation, audit, reporting (good-to-have)
| Transfer to correct dept + context summary | Gateway router, MockHandoff masked packet | tests | Local call4 screenshot | Implemented (local, MOCK queue) |
| Per-interaction audit record, hash-chained + HMAC anchor, verify in CI | `packages/audit/src/*` (`auditLog.ts`, `externalAnchor.ts`, `sqliteStore.ts`), `npm run verify-chain` | `packages/audit/test/audit.test.ts`; tamper tests | — | Implemented (local anchor, not WORM) |
| Reporting DB + analytics (unresolved/high-friction) | Friction store/views in `sqliteStore.ts`, UI timing/friction charts; Resolution Dashboard in `InspectorTabs.tsx:291` + `v_friction_by_language` at :316; `/api/friction` in `apps/server/src/app.ts:1029` | tests | Kernel 12 Dec jury-polish pass: friction tab visible with live data (`docs/evidence/prototype/2026-12-11/failure-paths/f6-friction-tab.png`; STATUS.md jury-polish line) | Implemented (local + Kernel evidence); earlier "TBD" wording superseded 17 Dec |

## Cross-cutting (master goal §§2–4)
| One-command `npm run demo` / docker compose; fresh-clone `.env.example`-only | `scripts/demo.mjs` (+`--supervise`), `Dockerfile`, `docker-compose.yml` (offline-first defaults) | demo `--check`; docker build+run verified 11 Dec (/ready green, 100/1742, 12 KB); clean-room unzip+ci+serve verified | `submission/AUreka-prototype.zip` + cleanroom screenshot `docs/evidence/prototype/2026-12-11/cleanroom/` | Implemented |
| Health/readiness, graceful shutdown | `/health`, `/ready` (bank/kb/audit checks, 503 on failure), SIGTERM | server tests incl. /ready | — | Implemented |
| Supervisor restart/backoff, UI error boundaries, timeouts/retries+jitter, per-provider circuit breakers, global unhandled-rejection handler | `scripts/supervise.mjs` (backoff+jitter, max restarts); `quotaClient.CircuitBreaker` (3 transport/5xx failures -> 60s open, half-open); global handlers in `server.ts` log + keep serving; timeouts in quotaFetch | `scripts/test/supervise.test.mjs`, voice tests | — | Implemented (server-side); UI error boundaries Partial |
| Degraded modes explicit + UI shows usable inputs and actions | Active provider/kill-switch banner and state refresh, typed input, transcript | Browser and workspace tests | Kernel degraded-mode evidence linked in STATUS | Implemented (prototype scope) |
| Soak: 200+ scripted calls, 2h idle-then-call, zero crashes, memory bound | `scripts/soak.mjs` (degraded mode, fresh bank per call, shared audit): 200/200 RSS max 121MB; 2h idle-then-call PASSED 12 Dec (4/4 after 7200s, RSS max 91MB; first launch died with shell, relaunched detached) | soak reports | `docs/evidence/prototype/soak-2026-12-11.json`; `soak-idle2h-2026-12-12.json` | Implemented |
| TTFR + turn latency p50/p95 per language, backend wait, indicative cost/call → `docs/prototype/BENCHMARK.md` | `eval/benchmark/run-latency.ts` (core p50 46ms), soak whole-call p50/p95, 1 live turn 4048ms (n=1, not p95), ledger cost/call | harnesses run 11 Dec | `docs/prototype/BENCHMARK.md`; `eval/benchmark/results/latency-latest.json` | Partial — live per-lang speech p95 not measured (audio benchmark next) |
| No Sarvam/Gemini runtime; free LLM honestly compared (Ollama 7–9B quant vs 4B; ElevenLabs Agents only if cost proven) | Current selected proposer NVIDIA (free, per STATUS.md) + Ollama qwen3:4b option; Sarvam/Gemini adapters present but unused — must reconcile with goal | Round-3: NVIDIA 2/8, Ollama 2/8, Groq timeouts (first-run logged) | `docs/STATUS.md` | Partial/BLOCKED — Ollama not installed on this PC (`ollama` absent 11 Dec); re-decide + record |
| ElevenLabs 10K credits, budget 2000, ledger+cache | `quotaClient.ts`, `data/tts-cache`, `ELEVENLABS_CREDIT_BUDGET=2000` in `.env.example` | usage scripts | ledger counts in STATUS.md | Implemented |
| Secret scan + leakage (4-gram+Jaccard) before every commit | `scripts/scan-secrets.mjs`, `scripts/check-leakage.mjs` (pre-commit hook ran green on aecfe21) | CI/local | — | Implemented |
| Kernel-only browser evidence (screenshots/axe/console/HAR) under `docs/evidence/prototype/<date>/<flow>/` | Kernel MCP session (Hobby plan) via temporary cloudflared quick tunnel, deleted + tunnel closed after; 4 journeys manual in en/hi/Hinglish, mobile 390px, axe-core 4.10.2 desktop (43 passes, 1 moderate region/8 nodes, 0 critical/serious) | — | `docs/evidence/prototype/2026-12-11/kernel-evidence-summary.json` + per-flow PNGs | Implemented (HAR not captured) |
| Submission zip script-built + clean-dir unzip verify; demo script + real-app video; deck slide update | Portable source archive with per-file SHA-256 manifest; recorder in `scripts/record-demo.mjs` | Tooling and extracted-archive smoke | v5 is the real app driven through the recovery journey + four organizer journeys with added narration | Partial — live spoken-caller cut remains open |
| WCAG 2.2 AA jury UI (live call, lang tags, timeline, digit-free keypad, audit viewer, analytics) | React stage; landmark sections fixed after Kernel axe `region` finding | web tests; axe in Kernel: round 1 desktop 43 passes/1 moderate region/0 critical-serious; clean-room round **0 violations**, 39 passes | `docs/evidence/prototype/2026-12-11/kernel-evidence-summary.json` + cleanroom screenshot | Implemented (prototype scope) |

## Round 2 — Astra innovations B1–B6 (15 Dec 2026)
| Item | Code | Test | Evidence | Status |
|---|---|---|---|---|
| B1 Cross-call case continuity + per-call token on GET state; old auth replay refused | `packages/audit/src/sqliteStore.ts` cases table; `dialogueManager.ts` record/welcome-back after fresh verification; server state token binding | voice tests (disconnect→return other language, replay refused, 401 no/wrong token); server tests | API probe 15 Dec: distress→supersede→execute→return Hi, welcome-back with pending dispute | Implemented (local) |
| B2 Multi-intent task queue: split, visible statuses, cancel-one, reorder, per-task OTP scopes, auto-advance | `llmProposers.ts` segment split; `dialogueManager.ts` task queue | voice tests 79+ (split/cancel/reorder) | Recorder journey frames | Implemented (local) |
| B3 "Why this answer?" (document, effective date, conditions, passage); conflicts flagged not guessed | `packages/kb/src/retriever.ts` `why`; web Why card | KB tests: full conditions, missing-slot clarification, two-source conflict (no rate spoken); voice snapshot test | Why card in UI | Implemented (local) |
| B4 Resolution dashboard from audit/friction store (first-contact, repeat, correction recovery, prevented, auth abandonment, per-language gap, handoffs accepted vs resolved, KB gaps) | `computeResolutionMetrics` in `apps/server/src/app.ts`; FrictionTab panel | Seeded-store server test asserts every metric exactly; handoffs resolved honestly 0 in mock queue | Demo v5 frame: live dashboard values from accumulated store | Implemented (local) |
| B5 Indian numbers (lakh/crore/word/compound, mixed-language) + simple-language toggle + vague-debit clarification (EMI/RD/subscription) | `fdTenure.ts` `statedFdAmount`; `llmProposers.ts` vague-debit rule; `indianiseAmounts` + toggle endpoint/UI | KB amount-word bounds tests; voice vague-debit hi/hinglish/mr/ta + follow-up; simple-mode speak/toggle tests | — | Implemented (local) |
| B6 Recovery journey (8 scenes) + 4 organizer journeys; README pitch, this trace, demo script; demo v5 recorded (SAPI, no ElevenLabs spend); gu/pa transcript-only, no WER claim | `App.tsx` recovery scenario; `scripts/record-demo.mjs` recovery segment | Recorder run 15 Dec: intro+recovery+J1–J4, 175.9s, frames eyeballed (case card, dashboard); Kernel cloud-browser live proof: Request changed 7s, Verified match 12s, Wapas swagat 13s, Resolution Dashboard 22s from click | `docs/final/AUreka-prototype-demo-v5.mp4` (+ `.srt`); `docs/evidence/prototype/2026-12-15/kernel-recovery/` | Implemented (local recording + Kernel live proof; sessions/tunnel closed after) |

## Escalation-scoring issues flagged for Vedant (do NOT quietly fix)
- Set-2 policy proxy counts a confirmed handoff as bank success (5 cases); transfers in unauthorized proxies — breakdown in `docs/SCENARIO-LIVE-FIRST-RUN.md`, NEEDS VEDANT REVIEW.
- Test cases inventing card suffixes / correct handoff scored as failure (v3 h04/h49, v5 p62/p63) — retained.
- v5 strict gate red incl. p06 fallback-secret-fragment report — retained, not waived.

## Integrity
Held-out v3/v4/v5 + scenario sets hash-locked (`.sha256` verified by leakage check); first-run numbers
only; post-hoc fixes labelled regression/dev. Targets ≠ measurements (2.0s, ≤300ms barge-in are targets).
