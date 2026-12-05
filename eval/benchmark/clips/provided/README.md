# Local AU audio inputs (not committed)

Place the supplied WAV recordings here. `benchmark:eval` resamples each to 16 kHz, evaluates clean and 8 kHz G.711/noise-degraded audio, and looks for `transcripts.json` keyed by the exact WAV filename:

```json
{
  "Rec1.wav": { "transcript": "Human-checked reference text goes here", "lang": "hi" },
  "Rec2_Eng.wav": { "transcript": "Human-checked English reference text", "lang": "en" },
  "Rec3_Eng_Hin.wav": { "transcript": "Human-checked mixed reference text", "lang": "hinglish" }
}
```

This is a schema example, not gold data. Do not invent reference transcripts. These files may contain customer data; local recordings and transcripts are gitignored. Set SARVAM_API_KEY in the process environment for the current benchmark CLI. `npm run benchmark:latency -- --live-vad --wav <path>` selects one local clip. No missing-key or missing-gold run is an accuracy result.
