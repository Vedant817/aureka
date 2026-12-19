# Sarvam live proof (Part 2/3) — COMPLETED 2026-12-18

- **Date:** 2026-12-18, evening IST (final clean journey run)
- **Branch:** `sarvam-application` (master and frozen submission zip untouched)
- **Status:** **LIVE JOURNEY COMPLETED** — one Hindi/Hinglish banking journey
  end-to-end on Sarvam, gateway-committed result, Bulbul-spoken replies.
- **Key handling:** `SARVAM_API_KEY` read from local `.env` only (presence
  boolean verified; value never printed, logged, or committed). Session-only
  routing via process env (`SPEECH_PROVIDER=sarvam LLM_PROVIDER=sarvam
  STT_PROVIDER=sarvam TTS_PROVIDER=sarvam`); `.env` defaults unchanged.

## Models

| Leg | Provider | Model |
|---|---|---|
| Caller audio generation | Sarvam TTS | `bulbul:v4-flash` |
| STT | Sarvam | `saaras:v4`, mode `codemix` |
| LLM proposer | Sarvam | `sarvam-105b-conversations` |
| Bot replies (TTS) | Sarvam | `bulbul:v4-flash` |

## Journey (final clean run)

1. **Caller audio (Bulbul TTS, 1 call)** — intended utterance:
   “Namaste, kripya mere bachat khaate mein baaki rakam bata dijiye”
2. **STT (Saaras v4 codemix, 1 call)** — transcript:
   “नमस्ते, कृपया मेरे बचत खाते में बाकी रकम बता दीजिए।”
   `langDetected: hi-IN`, `modeLabel: CLOUD_SARVAM`, latency 488 ms (single
   run, not a p95). Recognized wording matches the intended sentence
   qualitatively (read side-by-side); **no WER or quality metric is claimed**.
3. **LLM proposal (1 call)** — `intent: balance_read`,
   `slots: {account: savings}`, `subject: {holder: self, customer_ref: C001}`,
   `modeLabel: CLOUD_SARVAM`.
4. **Gateway decision** — `AUTH_READ_SCOPED_OTP` (`needs_otp`,
   `read_needs_scoped_otp`, pendingStage `otp`); bot (Bulbul TTS):
   “Maine aapke registered mobile par ek code bheja hai (Read savings
   balance). Kripya use keypad par type kijiye. Bolkar mat bataiye.”
5. **Keypad OTP (simulated SMS) → execution** — `SCOPED_READ_BALANCE`,
   `kind: answered`, `bankConfirmed: true`; bot (Bulbul TTS):
   “Aapka savings balance rupaye 48,250 hai, account ending 0451.”
   (SIMULATED seed data; digits travelled the keypad path only.)

Final clean journey: **5 Sarvam calls, all successful, no TTS errors.**

## Budget accounting (honest)

- Local `.env`: `SARVAM_CALL_BUDGET=50`, `SARVAM_UNIT_BUDGET=50` (requested cap 50).
- Code hard ceiling for `sarvam` was 10 calls/10 units and rejected 50 as
  `BLOCKED_CONFIG` **before any spend**; raised to 50/50 in `quotaClient.ts`
  policy (env budget remains the operative cap).
- Session ledger (local `data/provider-usage.db`, cumulative): **14 calls,
  7.28 units** — includes the zero-call blocked attempt, two degraded runs
  (rate-limit pacing, see below), one direct LLM diagnostic, and the final
  clean 5-call journey. Nothing beyond this proof was run.

## Defects found and fixed on the way

- **Pacing:** back-to-back STT→LLM→TTS legs hit the 1s minimum interval as
  `BLOCKED_RATE`, silently degrading turns to the deterministic fallback.
  `quotaFetch` now waits out `intervalDelayMs` before reserving (ledger
  `reserve()` semantics and its `BLOCKED_RATE` tests unchanged).
- **Env override trap:** a local `TTS_PROVIDER=elevenlabs` in `.env` overrides
  Sarvam TTS selection in the orchestrator (replies failed on an exhausted
  ElevenLabs metadata budget). Session runs must set `TTS_PROVIDER=sarvam`
  (and `STT_PROVIDER=sarvam`) explicitly — now in the runbook.

## Honesty limits

Synthetic Bulbul voice loopback, n=1 — not human speech, not a latency or
accuracy measurement. Mock bank/customers/OTP/handoffs remain
SIMULATED/MOCK. Screenshot `docs/evidence/sarvam-ui.png` was recaptured with
the key present: pills read `Speech: sarvam [CLOUD_SARVAM]`,
`LLM: sarvam [CLOUD_SARVAM]`, `Providers: ASR LIVE · TTS LIVE · LLM LIVE`.

## Organizer recordings measurement attempt (19 Dec 2026)

Sarvam synchronous STT rejects the full recordings (128-198 s) with HTTP 400:
"Audio duration exceeds the maximum limit of 30 seconds. Please use the batch
API for longer audio files." Two whole-file attempts (3 files each) therefore
returned no transcripts and no latency measurements. `scripts/recordings-asr-measure.mjs`
now segments the first 25 s of each file, but the session unit budget was
consumed by the failed attempts (cumulative ledger after all live work:
20 calls / 48.04 units of the local 50/50 budget), so the segmented run was
not executed. No latency or transcript claim is made for the recordings;
existing ElevenLabs ASR outputs remain in `docs/evidence/prototype/`.
Remedy when budget allows: run the segmented script as-is (3 calls), or use
Sarvam's batch API for whole files.
