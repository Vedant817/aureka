# Sarvam research and the AUreka wedge (19 Dec 2026)

Researched against Sarvam's live docs (sarvam.ai, docs.sarvam.ai, Dec 2026).
This note maps Sarvam's current surface to AUreka, then states the one
improvement that is both unique and demoable today.

## What Sarvam ships now

| Surface | Highlights relevant to AUreka |
|---|---|
| Saaras v4 STT | REST (30 s), Batch API (up to 2 h, diarization), Realtime Streaming (WebSocket, partials). Modes: transcribe, translate, verbatim, translit, codemix. 23 languages. |
| Bulbul v4 Flash TTS | REST, HTTP stream, WebSocket. Controls: pace 0.5-2.0, pitch, loudness, temperature, pronunciation dictionaries (`dict_id`), 200+ persona voices, 11 languages. |
| Sarvam-105B / Conversations | Chat completions, 128K context (105B) / 32K (conversations), function calling and structured output via the official MCP and LangChain package. |
| Mayura translation | 11 languages, formal/colloquial/code-mixed; plus whole-document translation with layout preserved (PDF/Office/HTML, up to 12 languages). |
| Sarvam Vision Document AI | Parse (OCR with layout), extract by schema, classify, split. 23 languages. |
| Voice Agents platform (Samvaad) | Build/test/deploy calling agents, BYO telephony (Exotel/Twilio/Plivo) or rented numbers, AI-judge simulated tests, campaigns, monitoring. From about Rs 3/minute. |
| Official MCP server | `sarvam-mcp` exposes every public API as tools (`sarvam_tools_*` runtime, `sarvam_code_*` builder tools) for Claude, Cursor, Windsurf, Zed. Includes a `sarvam_tools_voice` loop (transcribe, reply, speak) and batch STT submission/poll/download. Docs are also served over MCP at docs.sarvam.ai/_mcp/server. |
| Agent Skills | Official skills for speech-to-text, text-to-speech, and more, installable into coding assistants. |
| Integrations | LiveKit, Pipecat, Vapi, Twilio, Exotel, LangChain (`langchain-sarvam`), Vercel AI SDK, n8n. |

## AUreka today vs that surface

Already aligned: Saaras codemix STT and Bulbul TTS behind provider adapters,
105B Conversations as an OpenAI-compatible proposer, quota-guarded live
journey proven 18 Dec (see `docs/evidence/sarvam-live.md`).

Gaps the research exposes, ranked by leverage:

1. **No consent layer in the MCP/tool ecosystem.** Sarvam's MCP exposes raw
   model APIs; any MCP client can call them freely. For regulated banking
   actions that is exactly backwards: the model-facing surface must not be
   able to read balances or block cards by itself.
2. **Streaming is unused.** We run batch-style turn STT and whole-text TTS.
   Saaras realtime partials plus Bulbul HTTP streaming would cut perceived
   latency and enable true barge-in, which our turn-based path only simulates.
3. **Long audio needs Batch.** Organizer recordings are 128-198 s; sync STT
   caps at 30 s. The Batch API (or 25 s segmented sync) is the path.
4. **Pronunciation control is unused.** Banking terms (BSBDA, RuPay, EMI, TDS)
   mispronounced by a generic voice erode trust; Bulbul pronunciation
   dictionaries exist precisely for this.
5. **Localization is manual.** KB answers stay in the caller's language only
   where our seed exists. Mayura plus Document Translation could localize
   the full approved KB into 11 languages with terminology intact.
6. **Telephony is still simulated.** Sarvam Voice Agents rents numbers or
   brings Exotel/Twilio/Plivo; that is the fastest honest PSTN path,
   ahead of bespoke SIP work.

## The wedge: AUreka as a consent-governed MCP server

Sarvam's MCP gives agents senses (speech, translation, documents). AUreka
adds the missing organ for regulated work: hands that cannot act without
consent evidence. `scripts/aureka-mcp-server.mjs` (demo-guarded) exposes:

- `aureka_start_session`: simulated voice session
- `aureka_read_balance` / `aureka_block_card_temp`: propose an action, the
  gateway stages a purpose-scoped OTP and returns no sensitive data
- `aureka_complete_with_code`: the only path that executes, after keypad
  verification, through the same gateway the voice UI uses
- `aureka_kb_answer`: public grounded answers, no auth surface
- `aureka_audit_verify`: hash-chain integrity check

Any MCP client (Claude Code, Cursor, Indus Cowork, or a Sarvam voice agent
holding the speech side) can drive a full banking journey, yet a prompt
injection, a confused model, or a rogue client still cannot read a balance
without the OTP step, cannot reuse a balance code for a block, and cannot
forge a confirmation. Denials and executions land in the same audit chain
as voice calls. Wrong-code and pre-verification reads are covered by tests
in `scripts/test/aureka-mcp.test.mjs`.

Why this is the impressive differentiator, in one line for leadership:
**Sarvam gives agents ears, a voice, and a brain in 22 languages; AUreka adds
the consent layer that lets those agents touch a bank safely.** That is the
piece a BFSI customer needs before any voice agent goes near real accounts,
and it composes with Sarvam's stack instead of competing with it: Sarvam MCP
tools for speech in and speech out, AUreka MCP tools for guarded action.

## Next steps in priority order

1. Streaming Saaras partials into the proposer (speculative clarification
   while the caller is still speaking; real barge-in stop latency).
2. Bulbul HTTP-stream playback in the web player (first-byte playback, not
   whole-clip), plus pronunciation dictionaries for banking terms.
3. Batch STT job in the recordings measure script for whole-file organizer
   recordings, with diarization where useful.
4. KB localization: Document Translation of the approved KB set, chunked by
   the existing loader, with numeric-token preservation checks.
5. Sarvam Voice Agents telephony pilot (rented number) to close the PSTN
   gap behind the same gateway, with the AI-judge test harness as an extra
   regression gate.

## Verification status (updated 20 Dec 2026)

Built and verified stage by stage (now consolidated on `main`):

- MCP server: end-to-end JSON-RPC test (init, list, OTP-staged read, wrong
  code refused, correct code executes, KB answer, audit verify) in tooling.
- Bulbul pace: `rate` maps to documented `pace` (0.5 to 2.0 clamp) with
  echoed-rate contract test.
- Batch STT (official SDK job flow): live on all three organizer recordings
  (128-198s each, codemix); transcripts match the known conversational
  content. `scripts/recordings-asr-measure.mjs`.
- Realtime streaming STT: live-proven, 25 partials + codemix final on the
  first 12s of Rec1 (`scripts/sarvam-stream-live.mjs`). Wired over the call
  WebSocket 20 Dec: audio_stream_start/chunk/end feed `handleAudioStream`,
  partials return as `asr_partial` frames, web mic streams PCM16 chunks
  when Sarvam ASR is LIVE (buffered path otherwise); live server proof
  15 partials + turn_result. Two bugs found and
  fixed live: SDK `connect()` resolves before socket open (must await
  `open`), and on Node >= 22 the built-in WebSocket drops auth headers so
  the server closes 401 `invalid_subscription_key` — Sarvam's documented
  fix is `node --no-experimental-websocket`; the provider now fails fast
  with a clear error when the flag is absent.
- Streaming TTS: `POST /text-to-speech/stream` through a new pass-through
  `quotaFetchStream` (same gates/ledger; the buffered `quotaFetch` made
  first-byte == total). Live: 18 chunks, first byte 428 ms of 890 ms total.
  Wired end to end 20 Dec: server route `POST /api/call/:id/tts-stream`
  (NDJSON, approved-text guard reused), web client streaming reader, and
  SpeechPlayer incremental playback (MediaSource append-as-they-arrive,
  blob fallback; whole-clip replay fallback when the provider has no
  streaming). Live server proof: 30 chunks, first byte 185 ms of 998 ms.
- Pronunciation dictionary: banking dict created live (`p_6c413031`,
  hi-IN + en-IN: BSBDA, RuPay, EMI, NEFT, RTGS, KYC, IFSC, TDS, CIBIL,
  UPI, OTP); `dict_id` wired into REST and streaming TTS via
  `SARVAM_PRONUNCIATION_DICT_ID`. Created via fetch multipart because the
  Node SDK upload is rejected by Sarvam's own docs (octet-stream part).
- KB localization: EN->HI via Sarvam Translate with a numeric-token
  multiset gate. Live result: dense rate tables FAIL preservation
  (savings chunk drops/shreds 2.50, 2.75, 3.50, 750, 4.00; senior-FD splits
  7.60). The gate therefore bars auto-localization of numeric tables;
  prose chunks with passing tokens still need human review before serving.
  Evidence: `docs/evidence/kb-localized-hi-sample.json`.
- Telephony pilot (Sarvam Voice Agents rented/BYO number): not started —
  needs account provisioning and a number decision from the owner; the
  gateway behind it is unchanged by design.
- Live Sarvam journey, budget accounting, and limits: see
  `docs/evidence/sarvam-live.md`. Ledger at stage end: 32 calls / 76.7
  units against the local 100-unit hard ceiling. No accuracy or latency
  claim beyond measured runs above.
