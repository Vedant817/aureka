# Per-language accuracy (Wilson 95%)

Computed 17 Dec 2026 by `scripts/per-language-wilson.mjs` from files already in the repo. **No new live calls.**

## Labels — read before the table

- These are **not human-speaker** results and **not** official-recording WER.
- TTS→ASR rows are synthetic template audio scored as token F1. The Wilson interval is on a **derived binary**: a sentence counts as a success only when `tokenF1 === 1`. Mean F1 is reported beside it and is **not** a Wilson interval.
- `eval-latest.json` rows are offline lexicon / unseen-split intent smoke. The file itself says accuracy claims are not allowed (`SMOKE_TEST_ONLY` / `INDEPENDENT_UNSEEN_SPLIT`).
- Native-speaker review is still required before any language is called accepted.
- A 300 ms barge-in target and any vendor latency sheet are not in this table.

## Intervals

The first `eval-latest.json` block is the lexicon smoke suite (in-sample, accuracy claim not allowed). The `independentUnseenSplit` rows are a separate, lower result from the same file. Do not average them together.

| Language or group | What was counted | Successes / n | Point % | Wilson 95% | Mean token F1 (not a CI) | Source |
|---|---|---:|---:|---:|---:|---|
| en | lexiconSmokeSuite | 25/25 | 100 | 86.7–100 | — | `eval/benchmark/results/eval-latest.json` |
| hi | lexiconSmokeSuite | 15/15 | 100 | 79.6–100 | — | `eval/benchmark/results/eval-latest.json` |
| hinglish | lexiconSmokeSuite | 18/18 | 100 | 82.4–100 | — | `eval/benchmark/results/eval-latest.json` |
| ta_smoke | lexiconSmokeSuite | 2/2 | 100 | 34.2–100 | — | `eval/benchmark/results/eval-latest.json` |
| en | independentUnseenSplit | 3/9 | 33.3 | 12.1–64.6 | — | `eval/benchmark/results/eval-latest.json` |
| hi | independentUnseenSplit | 1/8 | 12.5 | 2.2–47.1 | — | `eval/benchmark/results/eval-latest.json` |
| hinglish | independentUnseenSplit | 4/8 | 50 | 21.5–78.5 | — | `eval/benchmark/results/eval-latest.json` |
| en | tokenF1===1 on TTS→ASR sentences | 7/20 | 35 | 18.1–56.7 | 0.9 | `docs/evidence/prototype/live-voice-benchmark-2026-12-14.json` |
| hi | tokenF1===1 on TTS→ASR sentences | 3/20 | 15 | 5.2–36 | 0.794 | `docs/evidence/prototype/live-voice-benchmark-2026-12-14.json` |
| hinglish | tokenF1===1 on TTS→ASR sentences | 3/20 | 15 | 5.2–36 | 0.771 | `docs/evidence/prototype/live-voice-benchmark-2026-12-14.json` |
| ta | tokenF1===1 on TTS→ASR sentences | 4/20 | 20 | 8.1–41.6 | 0.702 | `docs/evidence/prototype/live-voice-benchmark-2026-12-14.json` |
| mr | tokenF1===1 on TTS→ASR sentences | 8/20 | 40 | 21.9–61.3 | 0.814 | `docs/evidence/prototype/live-voice-benchmark-2026-12-14.json` |
| bn | tokenF1===1 on TTS→ASR sentences | 1/20 | 5 | 0.9–23.6 | 0.447 | `docs/evidence/prototype/live-voice-benchmark-bngupa-2026-12-14.json` |
| gu | tokenF1===1 on TTS→ASR sentences | 0/20 | 0 | 0–16.1 | 0 | `docs/evidence/prototype/live-voice-benchmark-bngupa-2026-12-14.json` |
| pa | tokenF1===1 on TTS→ASR sentences | 0/6 | 0 | 0–39 | 0.024 | `docs/evidence/prototype/live-voice-benchmark-bngupa-2026-12-14.json` |
| gu | tokenF1===1 on TTS→ASR sentences | 0/20 | 0 | 0–16.1 | 0.237 | `docs/evidence/prototype/live-voice-benchmark-gu-forced-2026-12-14.json` |
| pa | tokenF1===1 on TTS→ASR sentences | 0/14 | 0 | 0–21.5 | 0.141 | `docs/evidence/prototype/live-voice-benchmark-pa-forced-2026-12-14.json` |
| en | tokenF1===1 on n=1 smoke sentences | 1/1 | 100 | 20.7–100 | 1 | `docs/evidence/prototype/audio-benchmark-2026-12-11.json` |
| hi | tokenF1===1 on n=1 smoke sentences | 1/1 | 100 | 20.7–100 | 1 | `docs/evidence/prototype/audio-benchmark-2026-12-11.json` |
| hinglish | tokenF1===1 on n=1 smoke sentences | 0/1 | 0 | 0–79.3 | 0.364 | `docs/evidence/prototype/audio-benchmark-2026-12-11.json` |
| ta | tokenF1===1 on n=1 smoke sentences | 1/1 | 100 | 20.7–100 | 1 | `docs/evidence/prototype/audio-benchmark-2026-12-11.json` |
| en | f1===1 on degraded 8 kHz sample | 1/1 | 100 | 20.7–100 | 1 | `docs/evidence/prototype/asr-degraded-sample-2026-12-12.json` |
| hi | f1===1 on degraded 8 kHz sample | 1/1 | 100 | 20.7–100 | 1 | `docs/evidence/prototype/asr-degraded-sample-2026-12-12.json` |

## Missing from these files

- `te`: no scored rows in the files this script reads.
- `kn`: no scored rows in the files this script reads.
- `ml`: no scored rows in the files this script reads.
- `or`: no scored rows in the files this script reads.
- `as`: no scored rows in the files this script reads.
- `ur`: no scored rows in the files this script reads.

Languages with only a smoke n (especially n=1 or n=2) have intervals too wide to support a product claim. Do not quote a point estimate without n and the interval.
