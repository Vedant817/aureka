# Sarvam mode runbook (application track, branch `sarvam-application`)

Sarvam is an **opt-in** provider set in this repo. The checked-in defaults are
unchanged: deterministic offline dialogue + typed/browser speech with no keys.
This branch adds/verified the Sarvam path only behind explicit env selection.
The bank, customers, OTP SMS and handoff queues remain **SIMULATED/MOCK** in
every mode, Sarvam included.

Providers: `SarvamSttProvider` (`saaras:v4`, mode `codemix`),
`SarvamTtsProvider` (`bulbul:v4-flash`), and the Sarvam LLM proposer
(`sarvam-105b-conversations`, OpenAI-compatible chat completions).

## Environment

| Variable | Purpose | Default |
|---|---|---|
| `SARVAM_API_KEY` | Credential for STT, TTS and LLM (sent as `api-subscription-key`; LLM also sends Bearer) | _empty — required for live calls_ |
| `SARVAM_BASE_URL` | API base (https only; live host pinned to `api.sarvam.ai` by quota guard) | `https://api.sarvam.ai` |
| `LLM_BASE_URL` | Optional generic override for the Sarvam LLM proposer base (gets `/v1` appended only via the Sarvam default path) | unset |
| `SARVAM_STT_MODEL` | Speech-to-text model | `saaras:v4` |
| `SARVAM_STT_MODE` | STT mode (orchestrator passes `codemix`) | `codemix` |
| `SARVAM_TTS_MODEL` | Text-to-speech model | `bulbul:v4-flash` |
| `SARVAM_TTS_SPEAKER` | TTS speaker; empty = omitted from request | unset |
| `SARVAM_LLM_MODEL` | LLM model | `sarvam-105b-conversations` |
| `LLM_API_KEY` | Fallback LLM credential only; for the Sarvam proposer `SARVAM_API_KEY` wins when both are set | unset |
| `SPEECH_PROVIDER` | Set `sarvam` to route STT+TTS to Sarvam | `browser_local` (checked-in `.env.example`); local `.env` may differ |
| `LLM_PROVIDER` | Set `sarvam` to route proposals to Sarvam | `offline_deterministic` |
| `SARVAM_CALL_BUDGET` | Local quota-guard call cap for service `sarvam` | `3` in `.env.example` (raise locally for a live run; Part 2 prep used 50) |
| `SARVAM_UNIT_BUDGET` | Local quota-guard unit cap | `5` in `.env.example` |
| `AUREKA_VERIFIED_FREE_SERVICES` | Must include `sarvam` or live calls fail closed with `BLOCKED_BILLING` | unset |

Never commit a real key. `.env` is gitignored; keep it that way.

## Commands

Offline contract verification (loopback fixtures, no live calls, no key needed):

```bash
npm --workspace @aureka/voice run test   # includes Sarvam provider contract tests
npm run typecheck && npm test && npm run test:tooling
npm run check:leakage && npm run scan:secrets
```

Run the app with Sarvam routing selected (key still required for actual calls;
without it the UI pills show `CLOUD_SARVAM (Missing SARVAM_API_KEY)`):

```bash
SPEECH_PROVIDER=sarvam LLM_PROVIDER=sarvam AUREKA_DEV_MODE=true npm run dev
# then open http://127.0.0.1:3001
```

With a key present locally, add it to `.env` only:

```bash
# .env (gitignored — never commit)
SARVAM_API_KEY=<your key>
SARVAM_CALL_BUDGET=50
SARVAM_UNIT_BUDGET=50
AUREKA_VERIFIED_FREE_SERVICES=sarvam
```

## Live journey (Part 2 status)

Planned single Hindi/Hinglish journey: Sarvam TTS generates the caller audio →
Sarvam STT transcribes → Sarvam LLM proposes → deterministic gateway decides →
keypad OTP (simulated SMS) → Sarvam TTS speaks replies. Expected Sarvam calls:
~5–6, inside a local 50-call budget. As of 2026-12-18 this is **BLOCKED — no
key in the local environment**; see
[evidence/sarvam-live.md](evidence/sarvam-live.md) for the recorded status, the
exact unblock step, and (once run) date/models/budget/transcript/gateway
decision. No WER or quality claim is made unless measured against human-checked
transcripts; the planned loopback is synthetic TTS speech, not a human caller.

## Contract notes & troubleshooting

- **Screenshot honesty:** `docs/evidence/sarvam-ui.png` shows the header pills
  (`Speech: sarvam [CLOUD_SARVAM]`, `LLM: sarvam [CLOUD_SARVAM]`) captured with
  Sarvam routing configured but **no key present** — it evidences routing
  configuration only, not successful live calls.
- **TTS rate:** `bulbul:v4-flash` as called here has no rate parameter;
  simple-mode slowing (`rate: 0.85`) is not sent and no echoed rate is claimed.
- **Missing key:** pills append `(Missing SARVAM_API_KEY)`; calls throw
  `ProviderMissingKeyError` before any network request.
- **`BLOCKED_BILLING`:** add `sarvam` to `AUREKA_VERIFIED_FREE_SERVICES`.
- **`BLOCKED_TRANSPORT`:** live calls must be https to the pinned host
  `api.sarvam.ai`; loopback http is test-fixture only.
- **401s:** check key precedence — the Sarvam proposer uses `SARVAM_API_KEY`
  before generic `LLM_API_KEY` (fixed in Part 1).
- **Timeouts:** quota guard applies a 20s deadline per Sarvam call and a
  circuit breaker after repeated 5xx/transport failures.

## 3-minute Loom outline

1. **0:00–0:30 — The problem in one breath.** AUreka's invariant: the LLM
   proposes, the deterministic gateway decides, the simulated bank confirms.
   Sarvam is shown as a swappable voice front-end behind that gateway, not as
   the decision-maker.
2. **0:30–1:15 — Configuration.** Open this runbook's env table; show
   `.env.example` Sarvam lines; set `SPEECH_PROVIDER=sarvam` /
   `LLM_PROVIDER=sarvam` for the run only. Point at the header pills in the
   screenshot: `Speech: sarvam [CLOUD_SARVAM]`, `LLM: sarvam [CLOUD_SARVAM]`
   — and say out loud that the capture also shows `(Missing SARVAM_API_KEY)`,
   i.e. routing evidence, not a live-success claim.
3. **1:15–2:15 — Contract proof.** Run/show the offline provider-contract
   tests (loopback fixtures): STT multipart + header, TTS JSON in → WAV out,
   LLM Bearer + `api-subscription-key`, array-content parsing, key
   precedence. Name the three Part-1 bug fixes briefly.
4. **2:15–2:45 — Honest status.** Live journey is BLOCKED on the key (evidence
   file: 0 calls, budget prepped at 50 locally); mock bank/OTP/handoffs stay
   SIMULATED; TTS rate is not claimed for bulbul:v4-flash. No WER/latency
   numbers are claimed anywhere.
5. **2:45–3:00 — Close.** What happens the moment a key is added locally:
   one Hindi/Hinglish journey end-to-end within budget, evidence file updated
   with transcript excerpt + gateway decision. Invite questions on the
   gateway/audit invariants, which Sarvam does not touch.
