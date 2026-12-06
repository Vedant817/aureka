# Model card — AUreka voice proposer and speech adapters

This is an engineering note for the hackathon build, not a bank-approved model-risk certification and not a claim that a hosted India-region deployment exists.

## What is a model here

The deterministic TypeScript gateway is not a statistical model. It authorises, refuses, executes or transfers. The models it can call are:

| Role | Selected build | Fallback in this repo | Data sent |
|---|---|---|---|
| Dialogue proposer | Groq `openai/gpt-oss-120b`, typed JSON only | Explicit Ollama `qwen3:4b`, or `offline_deterministic` rules | Scrubbed caller text, language, last referent, recent scrubbed history. No keypad digits, PIN, CVV or OTP. |
| Speech recognition | ElevenLabs Scribe v2 when selected | Browser speech recognition, labelled OFFLINE_DEV | Raw microphone audio for that turn. A spoken secret can reach ASR before text scrubbing. |
| Speech synthesis | ElevenLabs Flash v2.5 when selected | Browser speech synthesis | Gateway-approved text only. Card endings are spaced for speech. |

Sarvam and Gemini adapters exist and are unused. No key for either is required to run the offline demo.

## Limits that are measured, not assumed

- The proposer cannot call the bank. A draft that says an action is done is dropped before speech.
- Live Groq text benchmarks already recorded in `docs/GROQ.md` are regression evidence, not held-out accuracy.
- One live speech turn was measured and did not meet a 2.0 s p95 bar. That single turn is not a p95.
- Streaming token or audio delivery to the browser is not implemented. Turns are buffered.
- Official AU recordings and knowledge bases are not loaded. Call 1 refuses a rate when only the synthetic KB is present.

## Kill switch and exit

Operators can set `normal`, `info_only`, or `human_only`. Provider selection is configuration, not a prompt. Replacing Groq or ElevenLabs does not grant the new model a path around the gateway.

## Retention

Scrubbed transcripts and masked friction rows are stored locally in SQLite with a retention TTL and an authenticated erasure endpoint. This laptop is not a India-region log store. No voiceprint is stored.
