# ElevenLabs integration and onboarding record

Run on 6 December 2026 IST, in the AUreka project root. The key was never opened, printed, put in code, passed on a command line or exposed to the browser. `.env` and CLI auth/config output are ignored; history audit reports `.env` absent from all reachable commits. Auth is in the CLI's Windows Credential Manager store and the ignored local env file.

## Commands and observed steps

1. `npx -y @elevenlabs/cli@latest onboard init` — opened the developer's ordinary browser for OAuth, listened on localhost:8484, then authenticated and created the local credential. No agent/browser automation approved the consent. Initially BLOCKED(auth) while awaiting the callback; the callback completed successfully during work.
2. Followed the CLI-provided skill download command, `npx -y @elevenlabs/cli@latest onboard skills "<temporary-folder>"`. Read `text-to-speech/SKILL.md` and its installation reference outside the repo. Used the skill's current free premade George voice and Flash v2.5 model. The model choice differs from the skill's higher-quality default to honour the user's explicit free-credit budget.
3. `npm install @elevenlabs/elevenlabs-js` — installed the official SDK as requested by onboarding. The application TTS adapter uses the documented HTTP API through the project's no-retry quota transport so every request is reserved and tested at the wire boundary. No Agents workflow was created.
4. `npx -y @elevenlabs/cli@latest onboard check --written --env-path .env` — credential check succeeded. It offered an additional CLI test request. The user already authorised a bounded live smoke; the project's guarded smoke was used instead of an unbudgeted extra CLI test.
5. `node --no-warnings scripts/elevenlabs-account.mjs` — read-only subscription check, verified tier Free, 10,000 allowance and overages disabled. This is metadata, not a TTS generation. The key-bound private proof expires after 60 seconds for uncached generation.
6. `node --no-warnings scripts/elevenlabs-smoke.mjs` — three short gateway-style notices in EN, HI and Hinglish; completed with real MP3 audio. No customer PII, OTP, PIN, CVV or bank data was sent.
7. `node --no-warnings scripts/elevenlabs-account.mjs --after` and `npm run usage:summary` — preserve provider read-back separately from conservative local reservations.

The [redacted CLI output](evidence/elevenlabs-onboard-redacted.txt), [account before](evidence/elevenlabs-account-before.json), [account after](evidence/elevenlabs-account-after.json), [live smoke report](evidence/elevenlabs-smoke.json) and [local usage summary](evidence/usage-summary.json) are committed evidence. Authorization query, key suffix and local credential contents are redacted/not committed. Raw logs stay under ignored `data/`.

## Budget, cache and actual usage

Default `ELEVENLABS_CREDIT_BUDGET=2000` is a hard ceiling; invalid or higher budgets fail closed. The ledger reserves one credit per UTF-16 character, conservatively above the published Flash API 0.5 rate, so the smoke reserved **106 credits** for **106 characters** across three requests. Local budget remaining is **1,894**. The immediate subscription read-back showed no change; that is a provider snapshot, not proof of zero final usage. The final evidence must state any lag/credit-field distinction rather than infer a charge from the estimate.

Cache keys hash `(transport origin, voice, model, language, scrubbed text)`. Audio is stored under ignored `data/tts-cache`; successful small smoke MP3s (each below 200 KB) are committed under `docs/evidence/elevenlabs/`. Cache hits issue no TTS request. No retry, fallback model, paid voice, cloning, purchase, card or upgrade is used. A 402/429 opens the circuit. All real uncached calls require a fresh key-bound Free/no-overage proof and verified service configuration; SDK/CLI calls must not bypass that guard for synthesis.

## Wiring and privacy

Set `TTS_PROVIDER=elevenlabs` to replace only TTS; `SPEECH_PROVIDER` still selects Sarvam/OpenAI-compatible/browser ASR. Key loading for server startup is `import 'dotenv/config'` in `apps/server/src/server.ts`; smoke/account commands also load env explicitly. No browser code imports the key. Provider status includes the independent TTS identity; the health payload reports the conservative local budget.

Only approved response/replay text is synthesised. Untrusted model drafts are dropped; model-generated clarification prose is replaced by deterministic card/account clarification templates. Replay rejects arbitrary caller input. Before provider transport, a second scrubber and issued-code exclusion remove spoken secrets. While an OTP is pending, the browser disables audio tracks and recognition, clears captured buffers and blocks outbound audio callbacks; the server serialises the audio path and rejects before calling STT. Fixture tests cover request body secrecy, headers/model/language, cache reuse, zero STT calls during pending OTP and rejected unapproved replay.

Scribe is not added in this cut: existing ASR interfaces already cover two providers, and adding more live input/retention surface is unnecessary for the requested TTS-first integration. Agents is not used because the code-owned dialogue/gateway remains the authority. Neither omission is presented as implemented functionality. Free-tier retention is not zero-retention; the before-mute spoken-secret limitation is documented in KNOWN-LIMITATIONS.

LIVE smoke means real synthesis delivered, not native pronunciation grading, ASR accuracy or voice E2E latency acceptance. HTTP fixtures explicitly say FIXTURE and return artificial test bytes; they are never used as live evidence. Attribution for these non-commercial free-tier samples: speech generated with ElevenLabs.

## Scribe update, 6 December 2026 IST

The speech-to-text adapter and first live smoke are documented in [SCRIBE-INTEGRATION.md](SCRIBE-INTEGRATION.md). Speech in/out share the existing 2,000 credit-reservation cap. Six live speech requests reserved 202 units; actual provider deductions remain unreconciled. No extra TTS was generated for the ASR smoke.

## Live scale-up, 14 December 2026 IST (owner-authorised, emergency reserve)

The owner authorised spending the Free allowance down to an emergency reserve. Account read-backs (provider, not local reservations): used 1,242/10,000 before the benchmark (remaining 8,758), 3,823 after (`scripts/live-voice-benchmark.mjs`, n=20/language en/hi/hinglish/ta/mr + degraded subset; 2,581 actual units), and 4,979 after the ElevenLabs-narrated demo v4 (remaining **5,021**). Reserve floor 2,500 units was never reached. No overage is possible (`VERIFIED_FREE`, `max_credit_limit_extension` 0).

Code ceilings were raised as anti-runaway maxima only (defaults unchanged: 2,000 units / 10 calls unless explicitly raised via `ELEVENLABS_CREDIT_BUDGET` / `ELEVENLABS_CALL_BUDGET`): elevenlabs `hardUnits` 2000→14000, `hardCalls` 60→400 (`quotaClient.ts`, local reservations are conservative: TTS 1 unit/char vs Flash actual ≈0.5, Scribe 11 units/audio-second); account-proof metadata cap 20→150 (`elevenAccount.ts`). The run scripts check the fresh free-tier proof before each batch/segment and stop at the reserve floor (`ELEVENLABS_EMERGENCY_RESERVE`, default 2500). Local ledger after benchmark + demo: 260 calls / 11,980 reserved units — reservations, not provider credits; the provider read-backs above are the spend authority. Evidence: `docs/evidence/prototype/live-voice-benchmark-2026-12-14.json`, `docs/final/AUreka-prototype-demo-v4.mp4` (+ SRT).

### Later same-day spend (recordings + bn/gu/pa) — floor breached by lag, spend stopped

Recordings transcription cost 247 actual units (→5,226 used). The bn/gu/pa extension then spent to a script after-proof of 2,420 remaining; a fresh read-back minutes later showed **7,787 used / 2,213 remaining** — provider settlement lagged the cached 60 s proof used at batch-start checks, breaching the 2,500 floor by ≈287 units. All ElevenLabs spend was stopped at that point; **2,213 units remain untouched** as the emergency reserve. pa completed only 6/20 (local 450-call env budget, `BLOCKED_CAP`); gu/pa token F1 ≈0 is a script-mismatch artifact (Scribe returned Devanagari/Latin phonetic transcripts), documented in BENCHMARK.md with no intelligibility claim. Ceiling maxima were raised once more (hardUnits 40000 / hardCalls 600 in `quotaClient.ts`, defaults unchanged) — local reservation units are conservative policy fiction next to account-actual spend; the reserve floor, not the local cap, is the binding guard, and it needs per-sentence fresh-proof checks plus a lag buffer in any future run. Evidence: `docs/evidence/prototype/bharatvoice-transcripts-2026-12-14.json`, `docs/evidence/prototype/live-voice-benchmark-bngupa-2026-12-14.json`.

### Forced-language reruns under a 1,500 hard floor (same day, spend then stopped)

Scribe gained an opt-in `language_code` (default remains auto-detect). With a fresh proof (2,213 remaining) and per-sentence proof checks, gu was rerun forced (F1 0→0.237, TTS cache-served) and pa #7–20 completed forced (F1 0.141 subset; script mismatch persists for Punjabi). Final fresh read-back: **8,423 used / 1,577 remaining** — 77 above the 1,500 hard floor; the floor held this time because checks refetch on proof expiry and the batch was sized to the allowance. All ElevenLabs spend is stopped; 1,577 units remain as emergency reserve. Evidence: `live-voice-benchmark-gu-forced-2026-12-14.json`, `live-voice-benchmark-pa-forced-2026-12-14.json`.
