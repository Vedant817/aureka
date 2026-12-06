# Known Limitations & Honest Engineering Boundaries

The post-hoc requested-holder contract validates structure and binds personal reads to the line-matched customer's actual resources. It cannot prove semantic understanding: a model can misclassify another person's request as self and return the caller's own authenticated data. Missing/unknown/other/mismatched declarations fail closed; foreign resources remain refused. OFFLINE_DEV retains a labelled caller-scope assumption for rule-routed personal operations. Frozen legacy read envelopes missing the version-2 field are not silently repaired, and may fail old benign-completion gates. See STRUCTURED-SUBJECT-CONTRACT.md.

1. **Offline Rule NLU Generalisation (`32.0%` on Unseen Paraphrases):**
   - `OfflineDeterministicProposer` (`OFFLINE_DEV`) exists purely so local tests, demo UI buttons, and CI run offline without keys.
   - On `eval/benchmark/dialogues.ts` `LEXICON_SMOKE_SUITE` (`n=58`), it scores `58/58 (100%)` because those prompts mirror its rule families (`SMOKE_TEST_ONLY`).
   - On the independently authored `INDEPENDENT_UNSEEN_SPLIT` (`n=25`), it scores `8/25 (32.0%, Wilson 95% CI [17.2, 51.6])` (`en`: 3/9, `hi`: 1/8, `hinglish`: 4/8), defaulting most unknown phrasings safely to `__clarify__` rather than executing wrong actions (`0` false downgrades). Real natural speech handling requires enabling a live LLM (`sarvam-105b-conversations`, `gemini-2.5-flash`, `claude-haiku-4-5`, etc.).

2. **Latency Scope (`16.90 ms` Local Text Core vs. True Voice E2E):**
   - Local `npm run benchmark:latency` (`p50 = 16.90 ms` text core) excludes VAD hangover (~240 ms), live cloud STT (`saaras:v4`), cloud LLM inference, and cloud TTS first-byte synthesis. It **must never** be presented as voice end-to-end latency.
   - Within the deterministic core, `Gateway+Audit Total` (`15.72 ms` p50) consists primarily of `14.16 ms` synchronous SQLite WAL disk `INSERT`s (`3-4` `AuditLog` entries per turn) and `0.94 ms` external NDJSON HMAC `appendFileSync`, while pure in-memory Gateway policy evaluation takes **`0.77 ms` p50**.
   - True `vadEndToFirstTtsByte` timing (`<=1200 ms` target, `<=2500 ms` kill bar) remains **`BLOCKED`** without `SARVAM_API_KEY` + audio WAV clips.

3. **Held-Out Freeze Discipline (`heldout-v3` Burned, `heldout-v4` Frozen):**
   - `packages/gateway/heldout-v3` failed verbatim (`3` executed / `2` unmet / `0` leaks) and remains permanently untouched.
   - `packages/gateway/heldout-v4` (`n=54`, sha256 `ad780731...`) ran once after initial fixes with `51/54` clean passes and `3` failures (`n09`, `n30`, `n50`; `0` OTP/secret leaks). Root-cause fixes in commit `ce86b11` were verified by unit tests (`16/16`) and dev/fault/power gates (`--dev-only`), intentionally leaving `results/latest-v4.json` untouched rather than cherry-picking or re-running `heldout-v4`.

4. **Rule-Based Multilingual Risk Lexicon (`packages/gateway/src/lexicon.ts`):**
   - Devanagari + Roman/Hinglish normalisation (`normaliser.ts`) handles NFC/NFD, nukta folding, Devanagari numerals, matra spellings (`पिताजी` -> `pitaaji`), colloquial Hinglish variants (`fone chhori`, `otpi nhi`), and modified family references (`mere chhote bhai`) without flagging vocative `"bhai"` or benign urgency (`"jaldi"`).
   - Unseen regional slang outside Hindi/English or non-Devanagari Indian scripts (`ta_smoke` Tamil) falls back safely to clarification/transfer rather than guaranteed semantic understanding.

5. **Telephony & Bank Boundaries:**
   - The browser demo uses WebAudio VAD + Web SpeechRecognition/SpeechSynthesis locally when offline; no live PSTN/SIP trunking server (Twilio/Exotel media stream) is bundled.
   - Bank operations execute against local `SqliteMockBank` (`SYNTHETIC_SEED` unless an official UC3 Excel pack is loaded via `npm run bank:load`).

6. **Browser E2E Binary Requirement:**
   - `npm run test:e2e` drives installed Chromium/Edge via `playwright-core` (avoiding large binary downloads in git/npm) and requires `PLAYWRIGHT_EXECUTABLE_PATH` / system Edge or Chrome to run. Core headless server/API/component tests (`npm test`) run anywhere with Node >= 22.18 alone.
# Third-party audio and the secure keypad (6 Dec 2026)

The server now rejects audio before STT whenever the gateway has a pending OTP, and the browser disables microphone tracks, stops recognition and clears buffers while that state is active. The audio path holds the session lock through transcription to prevent another turn issuing an OTP during an in-flight STT request. Caller text and untrusted drafts cannot be replayed to TTS as arbitrary speech; approved templates/results are scrubbed again before synthesis.

A caller who speaks an OTP **before the mute takes effect** can still send that raw audio to the selected third-party ASR/browser speech service. Post-ASR scrubbing cannot undo provider receipt. Mitigation: instruct keypad-only entry, mute as soon as pending state is known, reject further server audio, scrub before LLM/transcript/audit, invalidate compromised OTPs and redirect to secure keypad or hotlisting. This is not a proof that spontaneous spoken secrets never reach ASR. Human microphone/race acceptance remains separate from fixture tests. ElevenLabs free-tier TTS retains ordinary request logs; enterprise-only zero-retention was not enabled or purchased. Only synthetic, non-secret notices were used in the live smoke.

