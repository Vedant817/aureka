# AUreka explainer animation

A 12-scene concept animation with narration and matching captions, built as a
deterministic HTML stage rendered frame by frame and encoded with ffmpeg.

## Build

Requirements: Node.js, Google Chrome, ffmpeg/ffprobe on `PATH`, and
`playwright-core` installed (it is not part of this folder's manifests).

```
npm install --no-save playwright-core
node build.mjs                 # render all frames, mix narration, encode MP4 + SRT
node build.mjs --preview 10 55 # render still previews at the given seconds
node build.mjs --audio-only    # rebuild the narration mix only
```

Outputs land in `build/` (git-ignored): `AUreka-explainer.mp4`,
`AUreka-explainer.srt`, `mix.wav`, and the frame sequence.

## Sources

- `narration.json`: narration text per beat, scene mapping, minimum durations.
  The captions drawn in the video and exported to SRT are the same text.
- `audio/`: narration WAVs, one per beat, synthesized locally with Windows SAPI
  (`synth.ps1`). Not a production voice.
- `stage.html`: the 1280x720 stage, scene markup, styles, and the
  `window.render(t)` animation driver. Scenes are deterministic functions of time.
- `timeline.js`: generated from the narration durations by `build.mjs`.
- `icons.js` / `assets/icons/`: Lucide icons fetched from Iconify and inlined.
- `build.mjs`: timeline math, preview and frame rendering (Chrome via
  `playwright-core`), audio mix, MP4 encode, and SRT export.

## Honesty notes

The video is a concept animation. Bank data, caller-ID, OTP delivery and the
keypad flow are simulated or mocked, and the animation says so on the receipt
and closing cards. The 2.0 s latency figure is a target, not a measurement. The
held-out v2 figures (2 executed, 2 unmet, 0 leaks) are the as-run result.
