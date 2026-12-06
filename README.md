<img src="assets/icon.svg" width="64" height="64" alt="">

# AUreka — multilingual inbound voice banking

AU Small Finance Bank × HackerEarth, Use Case 3. **The LLM proposes; a deterministic TypeScript gateway decides; the simulated bank confirms.** Current acceptance is incomplete: local browser workflows work, but strict regression gates remain red. Never treat a green unit suite as a passed security gate.

Current providers are **Groq GPT-OSS 120B** for proposals and **ElevenLabs Scribe v2 / Flash v2.5** for speech. Real provider requests have completed on Free accounts with persistent caps. NVIDIA's supplied key remains an optional, unused backup; no measured “best NVIDIA model” claim is made. Sarvam/Gemini adapters are optional, off by default and unused. Ollama qwen3:4b is an explicit local option, never an automatic fallback.

## Run locally

Requires Node >=22.18, npm and a browser. Windows PowerShell: `Copy-Item .env.example .env`; Linux/macOS: `cp .env.example .env`. **Preserve an existing .env** and keep credentials local. Install with `npm ci`. For live configuration follow [Groq setup](docs/GROQ.md) and [ElevenLabs onboarding](docs/ELEVENLABS.md), including actual Free/no-overage verification. Never supply keys in chat.

```sh
# Only after the account owner confirms Free/no paid billing:
npm run groq:confirm-free -- --free-no-paid-billing
npm run demo -- --check
npm run demo
# Strict server secrets instead of local generated dev secrets:
npm run demo -- --strict
```

`npm run demo:replay` re-executes the locked journeys through the gateway with the network model off and writes a labelled recording to `docs/evidence/recorded-replay/latest.json`. The model card is [docs/MODEL-CARD.md](docs/MODEL-CARD.md). The prototype privacy note is [docs/DPIA-NOTE.md](docs/DPIA-NOTE.md). Neither document is a certification.

Open http://127.0.0.1:3001. Record the judge video from this page. The caller pane is the phone; the AU 0101 queue on the same page is the mock app. Do not install a second mobile app. The visual reference is the Paper file [AUreka video stage](https://app.paper.design/file/01M95QVJQMF7C31QMFCGNC7GXP). The launcher builds the UI and fails clearly on missing selected-provider configuration. Free proof expires; caps and quota circuits persist across restarts and must not be reset to squeeze in another run. For an explicit rule/browser demo choose `LLM_PROVIDER=offline_deterministic` and `SPEECH_PROVIDER=browser_local` locally. Browser speech may use its vendor's cloud; OFFLINE_DEV is not an air-gap guarantee. See the [five-minute runbook](docs/DEMO-RUNBOOK.md).

## Architecture and boundaries

Browser mic → VAD-completed WAV → Scribe → deterministic secret scrubber → untrusted typed Groq proposal → gateway → simulated bank / BM25 KB / mock human queue → approved, scrubbed speech → ElevenLabs TTS. The secure keypad goes directly to the gateway, bypassing ASR and LLM; pending OTP state mutes the microphone and rejects server audio.

The gateway enforces caller-ID plus intent-scoped keypad OTP, strict holder/customer binding for personal reads, owned account/card resolution, permanent-block terminal state, explicit readback and two confirmations, and app/branch-only reversals. New proposals and interruptions revoke unfinished authority. A model misclassifying a referent remains a semantic risk; structured declarations are not perfect language understanding. A spoken secret before mute can already have reached ASR. [Privacy limits](docs/KNOWN-LIMITATIONS.md) are explicit.

Speech currently exchanges full turns and buffers audio before browser delivery; this is **not streaming speech acceptance**. Audit is SQLite SHA-256 plus a separate local HMAC anchor, not independent WORM storage. Human transfers, core bank, caller-ID, SMS delivery and app/branch approvals are **SIMULATED/MOCK**. Default data and KB are labelled synthetic; official AU assets have not been loaded. See the [architecture diagram and complete idea-claim table](docs/ARCHITECTURE.md).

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

A real Scribe → Groq → approved TTS plumbing run on an **8 kHz synthesized notice** completed, with schema refusal, zero bank calls and a valid audit chain. Server first-TTS-body-byte total was 4048.32 ms for this single turn; VAD was not observed. This is not a customer journey, human accuracy, streaming delivery or a p95 result. [Raw record](docs/evidence/live-pipeline-first.json). Historical bank-time fractions and full-TTS-as-first-byte fields are explicitly invalid as measured stage evidence: [timing correction](docs/TIMING-EVIDENCE.md).

UI evidence: committed before/after captures at 360, 768, 1280 and 1920 px; before had one serious issue at 360, after has zero serious/critical issues at all four widths. Keyboard focus and no entered OTP digits in DOM text/attributes are checked in local Edge. Cloud Browserbase is **BLOCKED(auth)**, zero cloud sessions/minutes; Kernel is skipped. [UI verification](docs/UI-VERIFICATION.md).

## Verify and load official assets

```sh
npm run verify              # all local stages; intentionally nonzero while gates fail
npm run scan:secrets
npm run check:leakage       # 4-gram + token Jaccard; all six input locks
npm run bank:load -- "/absolute/path/Customer_Master.xlsx"
npm run kb:load -- "/absolute/path/au-kb-folder"
npm run eval:llm -- --provider=groq --require-live --output-dir=data/new-groq-regression
npm run benchmark:eval
npm run benchmark:latency -- --live-vad
```

Recordings and gold `transcripts.json` belong in ignored `eval/benchmark/clips/provided/`; see its README. E2E uses installed Edge/Chrome or `PLAYWRIGHT_EXECUTABLE_PATH`. Live scenario comparisons use `npm run scenarios:live -- --regression --provider=groq`; current remaining request cap is insufficient, so preflight refuses with zero calls. First-execution files refuse overwrite. No budget was increased for a score.

The latest [status](docs/STATUS.md) gives exact checks and remaining failures. Dependency audit is seven moderate production-transitive findings, zero high/critical, with scoped reachability analysis—not a clean-audit claim. Leakage allow-list: three justified entries, zero unexplained hits. [Audit](docs/DEPENDENCY-AUDIT.md), [allow-list](docs/LEAKAGE-ALLOWLIST.md), [submission checklist for 9 December](docs/SUBMISSION-CHECKLIST.md).

AU's Customer_Master/transactions workbook, approved KBs, recordings and gold transcripts remain **BLOCKED**. Human mic/barge-in acceptance, native-speaker review, official-data speech accuracy/latency and a fully passed strict security gate remain unfinished. The adapters and live smoke do not establish them.
