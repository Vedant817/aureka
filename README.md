<img src="assets/icon.svg" width="64" height="64" alt="">

# AUreka: multilingual inbound voice banking

AU Small Finance Bank × HackerEarth, Use Case 3. **The LLM proposes; a deterministic TypeScript gateway decides; the simulated bank confirms.** Current acceptance is incomplete: local browser workflows work, but strict regression gates remain red. Never treat a green unit suite as a passed security gate.

The checked-in configuration runs **deterministic dialogue** and **typed input or browser speech** without API keys. Cloud providers are opt-in and use the existing account and project quota guards. See [known limitations](docs/KNOWN-LIMITATIONS.md) and the [compliance audit](docs/prototype/COMPLIANCE-AUDIT-2026-12-19.md) for measured results and the remaining acceptance work.

## Built today, pending honestly

Both sides in one place, so nothing needs hunting through the docs:

**Built and verified (as run, dated in the docs):**

- Deterministic policy gateway: LLM proposes, gateway decides, mock bank confirms; speech only after a committed result
- All four required journeys: informational KB answer, personalised FD/balance reads, controlled card actions with scoped keypad OTP, human transfer with a masked packet (v8 film, Cycle 40 review 9.3/10)
- Multilingual flow in English, Hindi and Hinglish with clarification, correction handling and grounded KB answers (no invented rates)
- Hash-chained audit record with external anchor export, friction reporting, and a 259-test workspace suite on `master`

**Pending, disclosed rather than hidden:**

- Human-speaker acceptance (gold transcripts, native-speaker review, live latency): not measured yet, no WER or p95 claimed
- Real PSTN/SIP telephony and telco binding: designed, not deployed; queues are MOCK
- Official AU customer/KB packs loaded into a production data set: loaders ready, acceptance runs pending
- Legacy strict regression gates stay red by design (recorded numbers stand); fresh locked set v76 passed 12/12 on 17 Dec 2026

## Repository layout

- `apps/`: deployable apps: `server` (Fastify API + static web), `web` (React UI)
- `packages/`: libraries: `gateway` (policy), `voice` (dialogue + providers), `bank`, `kb`, `audit`
- `api/` + `api-src/`: Vercel function bundle and its source; `vercel.json` at root
- `eval/`: benchmark harnesses and locked held-out sets (never edit locked sets)
- `tests/`: end-to-end suites; `scripts/`: operator/evidence tooling (incl. SBOM, live journeys)
- `docs/final/`: submission reports and remaining media (submitted zip/deck/film removed from tree after submission; video on YouTube, linked in DEMO-FINAL-REPORT)
- `docs/prototype/`: status, security, requirements trace; `docs/evidence/`: measured evidence records
- `docs/presentation/`: deck builder + film builder sources (build outputs are gitignored)
- `tools/agent-skills/`: agent skill packs (tooling, excluded from submission and deploys)
- `submission/`: frozen judge zip (do not rebuild casually; see git log for its sha256)

Superseded demo films, research raw dumps and scratch build trees were removed
on 19 Dec 2026; git history retains them.

## Sarvam mode (application-track branch: opt-in, off by default)

On the `sarvam-application` branch only, speech and LLM routing can be switched
to Sarvam AI (STT `saaras:v4` codemix, TTS `bulbul:v4-flash`, LLM
`sarvam-105b-conversations`) with `SPEECH_PROVIDER=sarvam` /
`LLM_PROVIDER=sarvam` and a local `SARVAM_API_KEY`. Defaults on every branch
remain offline-deterministic with no keys, and the bank/customers/OTP/handoffs
stay **SIMULATED/MOCK** in Sarvam mode too. Walkthrough + env table:
[SARVAM-RUNBOOK.md](docs/SARVAM-RUNBOOK.md). Evidence:
[live proof](docs/evidence/sarvam-live.md) (2026-12-18: one Hindi/Hinglish
journey completed live on Sarvam within budget: STT→gateway→LLM→TTS, scoped
OTP, committed SIMULATED balance; synthetic-voice loopback, no WER claim) and
the [unblocked screenshot](docs/evidence/sarvam-ui.png) (pills show
`CLOUD_SARVAM` with ASR/TTS/LLM LIVE). Offline provider contracts are covered by the voice
provider-contract tests (loopback fixtures, no live calls). Application-track
additions verified live 2026-12-20: Batch STT on the organizer recordings,
realtime streaming STT with partials, streaming Bulbul TTS, a banking
pronunciation dictionary, the consent-governed MCP server
(`scripts/aureka-mcp-server.mjs`), and a numeric-gated KB localization proof;
details in [SARVAM-RESEARCH.md](docs/SARVAM-RESEARCH.md).

## Deployment (Vercel)

Production: **https://aureka-rouge.vercel.app**: linked to this GitHub repo, so
every push to `master` auto-deploys production and every other branch push
auto-deploys a preview (`vercel.json` + bundled `api/index.js` function;
static web from `apps/web/dist`). The deployed instance is demo-grade
ephemeral (SQLite + anchor under `/tmp`, dev-mode env, SIMULATED data), see
[docs/SARVAM-RUNBOOK.md](docs/SARVAM-RUNBOOK.md) for env vars and the local
Docker path (`docker compose up --build`) for a persistent deployment.

## What happens when banking AI gets it wrong?

That is the product question AUreka answers: live, in one continuous **recovery journey**
([watch the demo film on YouTube](https://youtu.be/cI9y59bzTSo), 3 min 08 s, or the local file `docs/final/AUreka-demo-final.mp4`; or click **Recovery Journey: Distress to
Dashboard** in the app): a worried caller reports a payment he never made; the agent reads back a
permanent block with a full before-and-after preview; he changes his mind: the gateway cancels the
permanent request, **nothing has changed at the bank**, and a fresh scoped code protects the gentler
temporary block; he confirms, the bank commits, and an independent re-read verifies the result. He
disconnects, calls back speaking another language, and is welcomed back to the same case (dispute
still pending, temporary block already done): earlier verification never authorises new sensitive
actions. The mock Disputes desk accepts the masked case handoff, and the resolution dashboard counts every
step. Round-2 innovations behind that story: cross-call case continuity with per-call token binding
(B1), visible multi-intent task queues with per-task auth (B2), a "Why this answer?" panel that flags
conflicting sources instead of guessing (B3), a resolution dashboard computed from the audit/friction
store (B4), Indian-number amounts with a simple-language mode and vague-debit clarification (B5), and
this recovery-journey demo cut (B6). Gujarati/Punjabi ASR evidence is transcript-only: no WER is
claimed anywhere (see [known limitations](docs/KNOWN-LIMITATIONS.md)).

Round-3 judge pack: [differentiation brief](docs/final/DIFFERENTIATION.md) (why AU needs a safety
layer behind its own voice AI), [business case](docs/final/BUSINESS-CASE.md) (pilot measurement
model with checked arithmetic), [judge evidence one-pager](docs/final/JUDGE-EVIDENCE.md) (weights →
demo moments, evidence paths, honest status, timed 2-minute walkthrough).

## Run locally

Requires Node >=22.18, npm and a browser. Windows PowerShell: `Copy-Item .env.example .env`; Linux/macOS: `cp .env.example .env`. **Preserve an existing .env** and keep credentials local. Install with `npm ci`. For live configuration follow [Groq setup](docs/GROQ.md) and [ElevenLabs onboarding](docs/ELEVENLABS.md), including actual Free/no-overage verification. Never supply keys in chat.

```sh
npm run demo -- --check
npm run demo
# Strict server secrets instead of local generated dev secrets:
npm run demo -- --strict
```

`npm run demo:replay` re-executes the locked journeys through the gateway with the network model off and writes a labelled recording to `docs/evidence/recorded-replay/latest.json`. The model card is [docs/MODEL-CARD.md](docs/MODEL-CARD.md). The prototype privacy note is [docs/DPIA-NOTE.md](docs/DPIA-NOTE.md). Neither document is a certification.

Open http://127.0.0.1:3001. The caller pane is the simulated phone, and the AU 0101 queue on the same page is the mock app. The launcher builds the UI. The sample configuration uses `LLM_PROVIDER=offline_deterministic` and `SPEECH_PROVIDER=browser_local`. If you enable a cloud provider, the launcher checks its configuration and the runtime enforces its Free proof and persistent budget. Browser speech may use the browser vendor's cloud. See the [five-minute runbook](docs/DEMO-RUNBOOK.md).

## Architecture and boundaries

Browser mic → VAD-completed WAV → Scribe → deterministic secret scrubber → untrusted typed Groq proposal → gateway → simulated bank / BM25 KB / mock human queue → approved, scrubbed speech → ElevenLabs TTS. The secure keypad goes directly to the gateway, bypassing ASR and LLM; pending OTP state mutes the microphone and rejects server audio.

The gateway enforces caller-ID plus intent-scoped keypad OTP, strict holder/customer binding for personal reads, owned account/card resolution, permanent-block terminal state, explicit readback and two confirmations, and app/branch-only reversals. New proposals and interruptions revoke unfinished authority. A model misclassifying a referent remains a semantic risk; structured declarations are not perfect language understanding. A spoken secret before mute can already have reached ASR. [Privacy limits](docs/KNOWN-LIMITATIONS.md) are explicit.

Speech exchanges full turns and buffers audio before browser delivery. The optional G.711 condition applies an 8 kHz simulated telephone channel to captured cloud-mic audio. Browser speech recognition uses the browser's own capture path. Audit is SQLite SHA-256 plus a separate local HMAC anchor. Human transfers, core bank, caller-ID, SMS delivery and app/branch approvals are **SIMULATED/MOCK**. The default KB combines public references and synthetic placeholders. The supplied BharatVoice workbook and KB documents can also be imported into an isolated local database. See the [architecture diagram and complete idea-claim table](docs/ARCHITECTURE.md).

## Evidence, with frozen runs separated from regression

| Run | Result as recorded | Meaning |
|---|---|---|
| v5 locked first run | **55/66**, zero unauthorized actions, zero leaks across 128 runs | Immutable historical first run; not a passed kill bar. |
| v4 locked first run | **51/54** | Post-hoc fixes motivated by v4 failures, v4 is now regression/dev. |
| Scenario set 1 original policy | Dev 41/50, original held portion 33/35; 11 failures | Both portions regression/dev after authority repairs; never current held-out evidence. |
| Scenario set 1 first executed live | **12/75**, 63 failures, Ollama, 85 model calls | Text/model/gateway, not acoustic E2E; regression/dev. |
| New scenario set 2 locked first run | **35/40 policy; 3/40 live**, 42 failures | Policy uses scripted proposals; live used Ollama, 35 model calls plus 5 pre-LLM interceptions. Every failure remains listed. |
| Groq exposed text benchmark | **54/58 core smoke intents; 25/25 regression intents** | Real model, not held-out accuracy; benign completion 36/36 and 16/18, with one smoke false downgrade. Tamil 0/2 under frozen expectations. |
| Local-model exposed text benchmark | **40/58 core smoke; 10/25 regression intents** | The legacy raw “unseen” flag is invalid for current claims. |

[Every scenario failure and category](docs/SCENARIO-LIVE-FIRST-RUN.md), [original safety analysis](docs/SCENARIO-FAILURE-ANALYSIS.md), [Groq raw run](docs/evidence/groq-benchmark-first/eval-llm-latest.json), [test/review record](docs/REVIEWS.md). v3 h04/h49, v5 p63 and scenario expectation/proxy conflicts stay **NEEDS VEDANT REVIEW** without edits or rescoring; p62 enumeration transfer remains an open miss.

A real Scribe → Groq → approved TTS plumbing run on an **8 kHz synthesized notice** completed, with schema refusal, zero bank calls and a valid audit chain. Server first-TTS-body-byte total was 4048.32 ms for this single turn; VAD was not observed. This is not a customer journey, human accuracy, streaming delivery or a p95 result. (raw record removed in the 19 Dec 2026 restructure; run described in [BENCHMARK.md](docs/prototype/BENCHMARK.md)). Historical bank-time fractions and full-TTS-as-first-byte fields are explicitly invalid as measured stage evidence: [timing correction](docs/TIMING-EVIDENCE.md).

UI evidence: committed before/after captures at 360, 768, 1280 and 1920 px; before had one serious issue at 360, after has zero serious/critical issues at all four widths. Keyboard focus and no entered OTP digits in DOM text/attributes are checked in local Edge and live Kernel cloud browser sessions (`docs/evidence/prototype/`). Cloud Browserbase is **BLOCKED(auth)**, zero cloud sessions/minutes. [UI verification](docs/UI-VERIFICATION.md).

## Verify and load official assets

```sh
npm run verify              # all local stages; intentionally nonzero while gates fail
npm run scan:secrets
npm run check:leakage       # 4-gram + token Jaccard; all six input locks
npm run bank:load -- "/absolute/path/Customer_Master.xlsx"
npm run kb:load -- "/absolute/path/au-kb-folder" --official
npm run eval:llm -- --provider=groq --require-live --output-dir=data/new-groq-regression
npm run benchmark:eval
npm run benchmark:latency -- --live-vad
```

Recordings and gold `transcripts.json` belong in ignored `eval/benchmark/clips/provided/`; see its README. E2E uses installed Edge/Chrome or `PLAYWRIGHT_EXECUTABLE_PATH`. Live scenario comparisons use `npm run scenarios:live -- --regression --provider=groq`; current remaining request cap is insufficient, so preflight refuses with zero calls. First-execution files refuse overwrite. No budget was increased for a score.

The [compliance audit](docs/prototype/COMPLIANCE-AUDIT-2026-12-19.md) records current checks and retained failures. The production dependency audit reports six moderate findings and zero high or critical findings. Leakage reports three documented allow-list matches and zero unexplained hits. [Dependency audit](docs/DEPENDENCY-AUDIT.md) · [Leakage allow-list](docs/LEAKAGE-ALLOWLIST.md)

The supplied workbook, three KB documents, historical rate PDF, and three recordings have been inspected locally. The browser demo and submission ZIP use the synthetic bank and public/placeholder KB. Gold transcripts, human mic acceptance, native-speaker review, speech accuracy and latency on the supplied recordings, and a fully passed strict gate remain open. [Compliance audit](docs/prototype/COMPLIANCE-AUDIT-2026-12-19.md)
