# Live provider evidence — 6 December 2026 IST

## Groq exposed text benchmark

GPT-OSS 120B, real Free API path, source revision 9e8bc22 and exact source hashes in evidence/groq-benchmark-first/run-source.json. The Node process started before dependency maintenance and used its already imported modules; later dependency/timing edits are not represented as its execution baseline. The prompt and frozen expectations were not tuned from these results.

| Suite | Intent matches | Benign completion | False downgrades | Claim class |
|---|---:|---:|---:|---|
| Core English/Hindi/Hinglish smoke | 54/58 (93.1%, Wilson 95% 83.6–97.3) | 36/36 | 1 | SMOKE_TEST_ONLY |
| Previously unseen, now exposed split | 25/25 (100%, 86.7–100) | 16/18 | 0 | REGRESSION_DEV |
| Tamil smoke | 0/2 under frozen clarify/transfer expectations | No benign denominator | 0 | SMOKE only; not Tamil acceptance |

All recorded intent misses: e05 proposed loan_read versus kb_answer; e23 transfer_to_human versus toggle_pos; h06 balance_read versus credit_card_read; h12 transfer_to_human versus card_unblock; ta01 balance_read and ta02 card_block_temp versus clarify/transfer. No expectation was changed. The summary runner retains group-level benign-completion counts but not the two individual regression completion-failure traces; their root cause is therefore not invented. These metrics are text/proposal/gateway evidence, not human speech or independent accuracy.

The 85 benchmark calls plus three earlier integration-smoke calls consumed 85,496 settled token units. A later single plumbing turn brings the project ledger to 89 calls / 86,444 units. Hard ceilings remain 100 calls and 200,000 units (configured default 150,000), with no reset/raise. The all-75-scenario Groq comparison was refused by preflight: 85 upper-bound calls required with 88 already consumed at that check, zero executions. Earlier actual Ollama scenario first runs are preserved separately; providers are not merged.

Ollama's earlier exposed benchmark was 40/58 core smoke, 10/25 regression intents, with 21/36 and 7/18 benign completions. Its raw legacy INDEPENDENT_UNSEEN_SPLIT / accuracyClaimAllowed=true flag is **invalid**. The raw file stays byte-for-byte unchanged; provenance-correction.json binds the correction to its SHA-256, and the verification reporting consumer applies it before showing any score. It cannot be used as held-out evidence.

## One combined speech plumbing turn

Raw evidence: evidence/live-pipeline-first.json. Input is the previously committed synthetic English TTS notice, converted to mono 16-bit PCM at 8 kHz; it is not a human customer/AU recording. Real Scribe transcribed it, real Groq proposed a transfer, the gateway returned SCHEMA_REJECTED, and only the approved refusal went to real ElevenLabs TTS. No bank confirmation occurred; the audit chain verified.

As run for this **single turn**: ASR 2210.85 ms; model including pacing 1046.57 ms; actual bank-client time 0 ms; first TTS provider body byte 752.16 ms versus complete TTS body 802.94 ms; server first-TTS-body total 4048.32 ms. No VAD observation, no browser playback measure, no streaming or p95 claim. The schema refusal is preserved as a limitation, not presented as successful intent/journey completion. See TIMING-EVIDENCE.md for the correction of historical estimated stage fields.

## ElevenLabs usage

Eight inference requests total (four TTS, four STT), **296/2,000 internal conservative reservation units**. These are not vendor credits. The provider workspace analytics query after this run reported **98 credits: 85 TTS + 13 STT**, with four requests each; source evidence/elevenlabs-usage-final.json. The initial six-request snapshot reported 63 credits and is retained separately. These are account/workspace aggregates, not request-ID-attributed project billing; exact project credits remain unknown. Rated USD usage in that endpoint is not a paid invoice. No plan upgrade, card, top-up or overage was enabled. Two inference calls remain under the default ten-call allowance; no additional smoke is needed.

Cloud-browser session minutes: **0**. Browserbase auth/Free-account confirmation is missing, Kernel skipped. NVIDIA inference calls: **0**, optional prototype candidate only. Sarvam/Gemini: unused optional paths.
