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
| `SARVAM_API_KEY` | Credential for STT, TTS and LLM (sent as `api-subscription-key`; LLM also sends Bearer) | _empty: required for live calls_ |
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
# .env (gitignored: never commit)
SARVAM_API_KEY=<your key>
SARVAM_CALL_BUDGET=50
SARVAM_UNIT_BUDGET=50
AUREKA_VERIFIED_FREE_SERVICES=sarvam
```

## Live journey (Part 2 status)

Completed 2026-12-18: one Hindi/Hinglish journey ran live end-to-end
(Bulbul caller audio → Saaras v4 codemix STT → sarvam-105b proposal →
gateway scoped OTP → keypad → committed SIMULATED balance read → Bulbul
replies), 5 calls in the clean final run. Session-cumulative ledger:
14 calls / 7.28 units including earlier blocked/degraded attempts and one
diagnostic: full accounting in [evidence/sarvam-live.md](evidence/sarvam-live.md).
No WER or quality claim is made (synthetic TTS loopback, n=1, not human
speech); latency figures there are single-run observations, not p95.

## Contract notes & troubleshooting

- **Screenshot:** `docs/evidence/sarvam-ui.png` (recaptured 2026-12-18 with
  the key present locally) shows `Speech: sarvam [CLOUD_SARVAM]`,
  `LLM: sarvam [CLOUD_SARVAM]`, `Providers: ASR LIVE · TTS LIVE · LLM LIVE`.
  An earlier capture without a key showed the `(Missing SARVAM_API_KEY)`
  pills; the current one post-dates the completed live journey above.
- **TTS rate:** `bulbul:v4-flash` as called here has no rate parameter;
  simple-mode slowing (`rate: 0.85`) is not sent and no echoed rate is claimed.
- **Missing key:** pills append `(Missing SARVAM_API_KEY)`; calls throw
  `ProviderMissingKeyError` before any network request.
- **`BLOCKED_BILLING`:** add `sarvam` to `AUREKA_VERIFIED_FREE_SERVICES`.
- **`BLOCKED_TRANSPORT`:** live calls must be https to the pinned host
  `api.sarvam.ai`; loopback http is test-fixture only.
- **401s:** check key precedence: the Sarvam proposer uses `SARVAM_API_KEY`
  before generic `LLM_API_KEY` (fixed in Part 1).
- **Timeouts:** quota guard applies a 20s deadline per Sarvam call and a
  circuit breaker after repeated 5xx/transport failures.
- **`TTS_PROVIDER` override trap:** if the local `.env` sets
  `TTS_PROVIDER=elevenlabs`, the orchestrator uses ElevenLabs TTS regardless
  of `SPEECH_PROVIDER=sarvam` (replies then fail on the ElevenLabs budget).
  For a Sarvam session set `TTS_PROVIDER=sarvam` (and `STT_PROVIDER=sarvam`)
  in the process env: the live journey does exactly this.
- **Budget ceiling:** `SARVAM_CALL_BUDGET`/`SARVAM_UNIT_BUDGET` cannot exceed
  the code hard ceiling in `serviceLimits` (Sarvam: 50/50 since Part 2);
  larger env values fail closed with `BLOCKED_CONFIG` before any spend.
- **Pacing:** back-to-back Sarvam legs faster than the 1s minimum interval
  now wait in `quotaFetch` instead of failing the turn as `BLOCKED_RATE`
  (minute-unit quotas still fail closed).

## 3-minute Loom outline

1. **0:00-0:30: The problem in one breath.** AUreka's invariant: the LLM
   proposes, the deterministic gateway decides, the simulated bank confirms.
   Sarvam is shown as a swappable voice front-end behind that gateway, not as
   the decision-maker.
2. **0:30-1:15: Configuration.** Open this runbook's env table; show
   `.env.example` Sarvam lines; set `SPEECH_PROVIDER=sarvam` /
   `LLM_PROVIDER=sarvam` for the run only. Point at the header pills in the
   screenshot: `Speech: sarvam [CLOUD_SARVAM]`, `LLM: sarvam [CLOUD_SARVAM]`
  : and say out loud that the capture also shows `(Missing SARVAM_API_KEY)`,
   i.e. routing evidence, not a live-success claim.
3. **1:15-2:15: Contract proof.** Run/show the offline provider-contract
   tests (loopback fixtures): STT multipart + header, TTS JSON in → WAV out,
   LLM Bearer + `api-subscription-key`, array-content parsing, key
   precedence. Name the three Part-1 bug fixes briefly.
4. **2:15-2:45: Honest status.** Live journey is BLOCKED on the key (evidence
   file: 0 calls, budget prepped at 50 locally); mock bank/OTP/handoffs stay
   SIMULATED; TTS rate is not claimed for bulbul:v4-flash. No WER/latency
   numbers are claimed anywhere.
5. **2:45-3:00: Close.** What happens the moment a key is added locally:
   one Hindi/Hinglish journey end-to-end within budget, evidence file updated
   with transcript excerpt + gateway decision. Invite questions on the
   gateway/audit invariants, which Sarvam does not touch.

## Stage updates (20 Dec 2026)

- Realtime streaming STT credential gotcha: on Node >= 22 start the process
  with `node --no-experimental-websocket` (or NODE_OPTIONS). Without it the
  built-in WebSocket drops the subscription-key header and Sarvam closes
  with 401 invalid_subscription_key. The provider throws
  SARVAM_REALTIME_NODE_FLAG_REQUIRED instead of looping on doomed sessions.
- Pronunciation dictionary: set SARVAM_PRONUNCIATION_DICT_ID=p_6c413031
  locally to get banking-term pronunciation on REST + streaming TTS.
- Scripts (all --confirm-live guarded): sarvam-stream-live.mjs (realtime
  partials), sarvam-dict-live.mjs (dictionary create + stream proof),
  kb-localize-sarvam.mjs (EN->HI with numeric gate; evidence in
  docs/evidence/kb-localized-hi-sample.json), recordings-asr-measure.mjs
  (Batch STT on organizer recordings).
- Streaming TTS goes through quotaFetchStream (pass-through body); plain
  quotaFetch buffers and must not be used for /text-to-speech/stream.
- Streaming STT over the call WebSocket: client sends audio_stream_start,
  audio_chunk (PCM16 16kHz base64), audio_stream_end; server replies
  asr_partial frames then turn_result. S01 gate applies before audio
  reaches ASR; 60s safety timeout ends abandoned streams. Web mic streams
  only when the provider summary shows Sarvam ASR LIVE, else the buffered
  whole-utterance path. Live proof:
  scripts/sarvam-server-stt-live.mjs (15 partials + turn_result, 20 Dec
  2026; run with --no-experimental-websocket).
- Browser mic E2E (20 Dec 2026): scripts/e2e-mic-stream-live.mjs drives
  real Chrome (fake-audio-capture WAV of organizer speech) against the
  Sarvam-backed server: 94 PCM chunks streamed, 10 asr_partial frames
  surfaced, final turn landed at OTP stage (screenshot
  docs/evidence/mic-stream-e2e.png). Gotchas found: fake capture plays
  from browser start (pad leading silence past greeting playback);
  headless RAF throttling starves the VAD tick (needs
  --disable-frame-rate-limit and friends); controller now ends an active
  stream on reset (listen disarm after barge-in previously orphaned it
  until the 60s server safety timeout).
- Web streaming replay: POST /api/call/:id/tts-stream (NDJSON chunks,
  same approved-text guard as /tts). Requires the Sarvam TTS provider
  actually selected: TTS_PROVIDER=elevenlabs in .env overrides the TTS
  provider and yields STREAMING_TTS_UNSUPPORTED (client falls back to
  whole-clip). Live proof: scripts/sarvam-server-stream-live.mjs with
  TTS_PROVIDER=sarvam SPEECH_PROVIDER=sarvam (30 chunks, first byte
  185 ms of 998 ms total, 20 Dec 2026).
- KB localization gate: numeric tables fail token preservation live;
  do not serve machine-localized rate tables without the gate plus human
  review.
