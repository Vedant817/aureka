# Streaming speech status (I01) — partial, additive

Date: 17 Dec 2026. No provider quota was spent for this note.

## What was added

- `splitSentences` and `synthesizeSentenceChunks` in `packages/voice/src/ttsChunking.ts`.
- Wired into the dialogue TTS path (19 Dec): when a whole-text synthesis fails on a WAV provider (Sarvam/OpenAI-compatible), replies are synthesized per sentence and concatenated (`concatWavBase64`). Playback still waits for the full merged audio; streaming playback remains future work.
- First-byte time is the first sentence chunk's `firstByteMs` when the provider reports it, otherwise the time until that chunk resolves.
- Optional `rate` on `TtsProvider.synthesize`. ElevenLabs sends `voice_settings.speed` only when `rate` is set (cache key unchanged when it is omitted). OpenAI-compatible TTS sends `speed` only when `rate` is set. The offline browser TTS echoes `rate`. Sarvam's existing request body has no verified pace field, so the client accepts `rate` and does **not** send it.
- `scripts/barge-in-latency.mjs` measures stop-latency percentiles from a local JSON fixture, or runs `--self-test` on synthetic numbers. It does not call a provider.

## What remains externally blocked

| Need | Why it is blocked |
|---|---|
| Streaming ASR | Current adapters are request/response (`transcribe(wav)`), not a streaming socket. No change was made that would open a live ASR stream. |
| Barge-in on real 8 kHz audio | No microphone path and no recording pack is attached to this harness. `node scripts/barge-in-latency.mjs` prints `BLOCKED` and exits 0 without a fixture. |
| Per-language p50/p95 first-byte on 8 kHz | Existing benchmark JSON has some TTS first-byte fields from earlier authorised runs. This change did not remeasure them. Those figures stay in the evidence files and are not repeated here as a new measurement. |
| Provider keys | Not used for this note. Do not treat `--self-test` as a latency result. Sarvam live ASR/TTS latency was measured separately on 18 Dec (see docs/evidence/sarvam-live.md); per-language provider p95 was measured 14 Dec (see BENCHMARK.md). |

The 300 ms barge-in figure in older docs is a **target**, not a measurement from this harness.
