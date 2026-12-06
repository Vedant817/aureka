# Timing correction, 6 December 2026 IST

The earlier orchestration code assigned 70% of the non-audit gateway duration to `bankMs`; that was an estimate, not a measured bank stage. It also assigned complete buffered TTS request duration to `ttsFirstByteMs`. Historical JSON files remain unchanged, but those two fields must not be cited as measured per-stage bank time or TTS first-byte evidence. Earlier local-text timings are not voice acceptance results.

Bank time now measures actual client read/card/status intervals in a per-turn asynchronous context, taking the union of overlapping intervals rather than summing concurrent wall time. An in-flight operation at a timeout boundary contributes only elapsed time. Policy, authorization and bank outcomes are unchanged.

ElevenLabs TTS records the first nonempty HTTP body chunk separately from full response completion. Disk-cache timing is explicitly labelled `DISK_CACHE`; it is not network synthesis. A provider without a first-byte observation yields an explicit unmeasured timing-evidence tag, rather than treating full synthesis as first-byte latency. The orchestrator includes observed ASR, model, gateway and pre-TTS work in the server-observed first-byte total. Missing VAD timing is zero with `NOT_OBSERVED`, not an invented hangover.

These adapters still buffer complete audio before the browser receives it. Server-observed first provider bytes exclude downstream transport/playback and do not establish streaming delivery, user-perceived latency or a VAD-end-to-playback p95. Client-supplied VAD duration is labelled `CLIENT_REPORTED`. AU human recordings and true browser microphone/VAD acceptance remain separate work; published latency targets remain targets.

Validation uses two controlled asynchronous bank-call tests and 64 generated interval/gap cases, seed `0x3c827a19`, plus a barrier-controlled HTTP-body fixture that distinguishes first chunk from completion and disk cache. Three null-body HTTP status controls cover the review finding. These are unit/transport fixtures, not performance observations. No frozen input or expected policy outcome changed.
