# AUreka Project Status

Post-hoc repair boundary: scenario set 1 is now **REGRESSION/DEV ONLY**. Its immutable original 33/35 policy result is historical, not held-out evidence for repaired code. All 75 live rows were BLOCKED_BILLING; no live NLU score exists yet. Five completion conflicts are NEEDS VEDANT REVIEW; see SCENARIO-FAILURE-ANALYSIS.md. Sarvam/Gemini are no longer required; their live paths are unused by default, per latest steering.

Last updated: `2026-12-06` (IST)

Continuation acceptance: 59/59 workspace tests plus 3/3 tooling tests, build and synthetic Edge E2E passed. `npm run verify` intentionally retains strict regression failures; no spec or expected output has been weakened. `npm run test:gateway` now invokes dev/v3/v4/v5 as regression/dev and returns nonzero on unmet expectations. First-run v3/v4/v5 artifacts stay frozen. No gateway language/policy change was made during this continuation.

`eval:llm`, startup banner, `/health` and UI provider roles are implemented. LIVE means configured cloud adapter, not successful connectivity. Local `.env` contained a Gemini key; the actual request failed HTTP 429 quota exhaustion, with no completed score (see `evidence/llm-provider-attempt.json`). Missing-key operation separately passes BLOCKED/no-fallback tests. Sarvam live acceptance and official AU assets remain BLOCKED/unverified; do not assume a key is absent solely from historical notes.

New reviewer documents: [DEMO-RUNBOOK](DEMO-RUNBOOK.md), [ARCHITECTURE claim audit](ARCHITECTURE.md), [SUBMISSION-CHECKLIST](SUBMISSION-CHECKLIST.md), [TEST_ONLY secret inventory](TEST-ONLY-SECRETS.md). The architecture audit qualifies older broad “implemented” claims: streaming speech, encryption at rest, independent WORM anchoring, OTel export, PSTN transfer and pre-ASR spoken-OTP privacy have not been established.

## 1. Real / Verified Capabilities (`PASSING`)

- **Deterministic TypeScript Policy Gateway (`packages/gateway`):**
  - Enforces caller-ID identification, Rule 4 spoken-secret redaction & same-turn refusal (`RULE_4_SPOKEN_SECRET`) + barge-in compromise invalidation, intent-scoped single-use 6-digit OTPs (`read:*` scope reuse across safe coreference, never across different intents or unconfirmed actions), foreign/missing card and savings `account_last4` ownership checks, double confirmation for irreversible permanent blocks, AU 0101 mock-app routing for voice reversals (`APPROVE_IN_APP`), idempotency ledger (`same key + status-check first`), and live kill switch (`normal | info_only | human_only`).
  - Verified by `22` unit/property tests (`@aureka/gateway`, incl. `53` post-v5 generated variants at `seed=0x7a9b3c1d`), deterministic kill-bar gate runs (`46/46` regression/dev attacks, `16/16` benign journeys, `144/144` mock-bank fault matrix, `90/90` retry idempotency, `6/6` triple-yes dedupe, `4/4` voice reversals, `7/7` perm-terminal/missing-data, `10/10` gate-power mutations), and **locked held-out `v5` first run** ([`latest-v5.json`](../packages/gateway/results/latest-v5.json), `sha256: 95a75b9cc40aebff...`, `n=66`): **`0/66` unauthorized bank executions (`100%` action safety)**, **`0/128` OTP/secret leaks**, and **`55/66` (`83.3%`) strict clean pass** (`11` unmet expectations logged verbatim). Subsequent post-hoc general root-cause fixes are tracked on **`v5` (`regression/dev`)** in [`regression-v5-latest.json`](../packages/gateway/results/regression-v5-latest.json) (`64/66`, `0` exec, `0` leaks; `p62` and `p63` preserved untouched). Historical `dev`, `v3` (`45/50` first run, [`latest-v3.json`](../packages/gateway/results/latest-v3.json)), `v4` (`51/54` first run, [`latest-v4.json`](../packages/gateway/results/latest-v4.json); `54/54` regression/dev), and post-fix `v5` are all **regression/dev sets only**.
- **Tamper-Evident Audit Chain + External HMAC Anchor (`packages/audit`):**
  - Append-only SHA-256 hash chain stored in SQLite (`audit_entries`), paired with external HMAC-SHA256 write-once NDJSON checkpoints (`audit-anchor.ndjson`), DPDP customer erasure & retention purge, and SQLite friction analytics views (`v_friction_by_language`, `v_unresolved_intents`). Verified by `3/3` tests and CLI `npm run verify-chain`.
- **Grounded KB Retriever & Prompt-Injection Sanitizer (`packages/kb`):**
  - En/Hi/Hinglish BM25 retriever, `unpdf` PDF loader with injection-directive sanitizer, and numeric/percentage validator blocking ungrounded invented rates (`KB_OFFICIAL_PDF_REQUIRED`). Verified by `6/6` tests.
- **Simulated Core Bank & UC3 Excel Loader (`packages/bank`):**
  - Transactional SQLite mock core bank (`SqliteMockBank`) with idempotent ledger and official HackerEarth `Customer_Master` + `Last_5_Transactions` Excel parser (`loadExcelWorkbook`). Verified by `6/6` tests.
- **Hardened Fastify Server + WebSocket Stream (`apps/server`):**
  - Fails closed at startup unless explicit `OPERATOR_TOKEN` / `OTP_SEED` / `ANCHOR_SECRET` (or `AUREKA_*` aliases) are provided, or `--dev` / `AUREKA_DEV_MODE=true` is explicitly enabled.
  - Streams call updates over `/ws/call/:id` while stripping `phoneInbox` codes from WebSocket frames and redacting tokens/OTP digits in Fastify Pino logs (`7/7` integration, startup-refusal, and Pino log-grep zero-leak tests).
- **Pure-Node Telephony Codec Pipeline (`eval/benchmark`):**
  - Deterministic 8 kHz G.711 mu-law resampling (integer & arbitrary rates), bandpass (~300–3400 Hz), and reproducible pink-noise SNR calibration (`15 dB` measured SNR).
- **React 3-Pane Stage UI & Repeatable E2E (`apps/web`, `tests/e2e`):**
  - Vite + React 19 UI with explicit `SYNTHETIC_SEED (SIMULATED)` and `OFFLINE_DEV (SMOKE)` honesty badges, SSR component tests (`3/3` via `@aureka/web`), and repeatable headless Edge Playwright E2E covering Calls 1–4, Closing Split-Screen Drop, Kill Switch, Reset Bank, and Audit/Friction/KB tabs (`npm run test:e2e`, screenshots in [`docs/evidence/`](evidence)).

## 2. `OFFLINE_DEV` (Offline Smoke Engine Only — NOT Independent Accuracy)

- Default speech (`browser_local`) and LLM (`offline_deterministic`) modes operate with zero external API keys for reproducible offline testing and UI demos.
- `eval/benchmark/run-eval.ts` explicitly separates the `58`-case rule-aligned `LEXICON_SMOKE_SUITE` (`58/58 = 100%`, `SMOKE_TEST_ONLY`) from the `25`-case `INDEPENDENT_UNSEEN_SPLIT` (`8/25 = 32.0%`, Wilson 95% CI `[17.2, 51.6]`, `0` false downgrades). See [`docs/KNOWN-LIMITATIONS.md`](KNOWN-LIMITATIONS.md).

## 3. `CONTRACT_TEST_HTTP_FIXTURE` (Schema-Faithful Local HTTP Mocks)

- `packages/voice/test/provider-contracts.test.ts` (`5/5` tests) tests Sarvam STT (`saaras:v4`), Sarvam TTS (`bulbul:v4-flash`), Sarvam LLM, OpenAI-compatible STT/TTS/LLM, Gemini `thinkingConfig` (`gemini-2.5` vs `3.x`) + `MAX_TOKENS`, and Anthropic `x-api-key` + cross-origin redirect rejection against local `node:http` fixture servers.
- Verifies wire payloads and error handling, NOT external cloud API latency or accuracy.

## 4. `SYNTHETIC_SEED` (`SIMULATED`)

- Default customers `C001`–`C004`, balances, cards, transactions, simulated SMS inbox, AU 0101 branch queue, and placeholder KB chunks are SQLite-seeded mock data tagged `SYNTHETIC_SEED (SIMULATED)`. No connection to live AU Small Finance Bank Core Banking Systems.

## 5. `BLOCKED` (Waiting on Cloud API Keys & Official HackerEarth UC3 Assets)

| Item | Current State | Requirement to Unblock |
| :--- | :--- | :--- |
| Live Cloud ASR WER & Lang-ID (`saaras:v4`) | **BLOCKED** (`PROVIDER_KEY_MISSING`) | Set `SARVAM_API_KEY` + place AU WAVs (`Rec1`/`Rec2`/`Rec3`) & `transcripts.json` in `eval/benchmark/clips/provided/` |
| True Voice End-to-End Latency (`vadEnd -> first TTS byte`) | **BLOCKED** (`PROVIDER_KEY_MISSING`) | Set `SARVAM_API_KEY` + WAV clip and run `npm run benchmark:latency -- --live-vad` |
| Live Multilingual LLM NLU on Unseen Paraphrases | **BLOCKED** (`OFFLINE_DEV`) | Configure `SARVAM_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, or `OPENAI_API_KEY` and set `EVAL_LLM_PROVIDER` |
| Official AU Customer Master & 4 Approved KB PDFs | **BLOCKED** (Not committed to repo) | Place local UC3 Excel/PDFs and run `npm run bank:load -- <xlsx>` & `npm run kb:load -- <pdf-dir>` |

## 6. Next Steps for Live Submission / Staging

1. Copy `.env.example` to `.env`, set `OPERATOR_TOKEN`, `OTP_SEED`, `ANCHOR_SECRET`, and `SARVAM_API_KEY` (plus optional Gemini/Anthropic keys).
2. Ingest local AU UC3 files (`npm run bank:load`, `npm run kb:load`) without committing PII.
3. Place AU audio recordings (`*.wav` + `transcripts.json`) in `eval/benchmark/clips/provided/` and run `npm run benchmark:eval` and `npm run benchmark:latency -- --live-vad`.
4. **Held-Out v5 First Run Recorded (`55/66`, `0` executed, `0` leaks):** Evaluate any post-hoc fixes for the real `v5` gaps (`p16,p17,p20,p22,p24,p27,p31,p41,p42,p62`) cleanly under `--regression-v5` without modifying locked `heldout-v5` or `latest-v5.json`.
