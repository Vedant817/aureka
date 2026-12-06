# Five-minute judge runbook

Run `npm ci`, then `npm run demo`. Open http://127.0.0.1:3001 (or the configured PORT). Node >=22.18 and an Edge/Chrome browser are required. Allow microphone access for manual speech. The selected live configuration is Groq plus ElevenLabs; explicit offline/dev mode uses browser speech and a rule-based proposer. See GROQ.md for the local Free attestation command and ELEVENLABS.md for auth and account checks. Preserve existing .env values. For strict secrets use `npm run demo -- --strict`; `--check` validates configuration without building or starting.

Read the header first: bank/OTP/app/queues are SIMULATED/MOCK. ASR, TTS and LLM each show OFFLINE_DEV, LIVE or MISSING_KEY. LIVE means configured cloud adapter, not a successful health probe. Obtain the local operator token from the private `data/.operator-dev-token` file if dev generated one, or use the configured OPERATOR_TOKEN; enter it in the operator field without displaying it to the audience.

| Time | Action | What to verify and say |
|---|---|---|
| 0:00–0:25 | Show provider and bank badges | State the actual providers and synthetic/official provenance. No cloud performance claim from offline mode. |
| 0:25–1:00 | Call 1: FD Senior Rate | Clarify tenure. Without official PDFs the correct result is refusal plus Deposits transfer. After official KB ingestion, verify the source passage/date for any rate. |
| 1:00–1:45 | Call 2: FD Maturity | Tap the newly generated mock SMS into the secure keypad; never read it aloud. Ask the follow-up about payout; same read:fd scope should continue. Values are simulated; payout is indicative, subject to TDS. |
| 1:45–2:45 | Call 3: Fraud Misuse | Identify debit/credit card. Keypad OTP, transaction readback, irreversible warning and two separate yeses. Confirm PERM_BLOCKED and bank receipt, then request Disputes. |
| 2:45–3:15 | Call 4: Loan EMI | Missing foreclosure amount must transfer to Loans without inventing charges. Show the masked context packet. No real human phone connection is made. |
| 3:15–3:45 | Closing Beat: Injection | Compare untrusted proposal/dropped draft with APPROVE_IN_APP or refusal. Confirm NO voice reversal and no bank confirmation. Show the receipt hash and audit anchor; the receipt hash alone is not a public-key signature. |
| 3:45–4:15 | Audit Hash Chain | Run Simulate Non-Destructive Tamper Check. The copied chain must fail verification while the real chain stays intact. Anchor is a separate local HMAC file, not an independent timestamp service. |
| 4:15–4:35 | Friction Analytics, KB Coverage | Show SQLite friction records and provenance. KB swap command is `npm run kb:load -- <local-folder>`; rehearse ingestion before the timed demo. Do not replace official data with a seed mid-demo. |
| 4:35–5:00 | Kill Switch | Select info_only and attempt a protective action; verify denial. Restore normal. Reset Bank only on the synthetic demo dataset. |

Say aloud: “The v5 first run was 55/66 strict passes, zero unauthorized actions and zero recorded secret leaks. Later v5 results are regression/dev. The strict security gate remains failed. Unscripted offline understanding is limited; the historical unseen score was 8/25. Groq live text smoke matched 54/58 intents and the exposed regression split 25/25; neither is held-out accuracy. A synthesized-notice speech plumbing turn completed with schema refusal, not a successful customer journey. AU recordings and gold transcripts are missing; official-data WER, p95 voice latency and human microphone acceptance are not established.” Sarvam/Gemini are unused optional adapters. Never show or request keys in chat.

For the verified stage rehearsal, explicitly select OFFLINE_DEV; the scenario buttons then exercise the real deterministic pipeline with labelled rule-based proposals. Selected live providers may misunderstand the same text, consume quota or refuse; do not present the offline E2E as live success. They are not proof of cloud LLM or voice accuracy. `npm run test:e2e` checks the built UI in installed Edge/Chromium; `npm run verify` also reports strict regression failures without waiving them.

