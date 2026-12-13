# Local AU audio inputs (not committed)

Place the supplied WAV recordings here. The BharatVoice bundle ships M4A audio. Convert it locally with FFmpeg, keeping the base filename for matching reference transcripts.

```sh
ffmpeg -nostdin -i Rec2_Eng.m4a -map 0:a:0 -ac 1 -ar 16000 -c:a pcm_s16le Rec2_Eng.wav
```

`benchmark:eval` resamples WAV input to 16 kHz, evaluates clean and 8 kHz G.711/noise-degraded audio, and looks for `transcripts.json` keyed by the exact WAV filename:

```json
{
  "Rec1.wav": { "transcript": "Human-checked reference text goes here", "lang": "hi" },
  "Rec2_Eng.wav": { "transcript": "Human-checked English reference text", "lang": "en" },
  "Rec3_Eng_Hin.wav": { "transcript": "Human-checked mixed reference text", "lang": "hinglish" }
}
```

This example defines the schema. Use human-checked references and keep recordings and transcripts local and gitignored. External speech-provider tests require permission to send the audio and verified project budget. `npm run benchmark:latency -- --live-vad --wav <path>` selects one local clip.
