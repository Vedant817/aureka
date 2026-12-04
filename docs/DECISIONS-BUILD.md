# Build Decisions (`docs/DECISIONS-BUILD.md`)

Recorded on 4 Dec 2026 (IST) during the end-to-end build of AUreka where implementation specifics needed safe, explicit engineering choices consistent with `docs/boardroom/decisions.md` and `docs/final/AUreka-idea-doc.md`.

1. **Embedded SQLite (`node:sqlite`) for the Mock Bank, Audit Log, and Friction Analytics DB:**
   - *Choice:* Use Node 22's built-in `node:sqlite` (`DatabaseSync`) with relational tables and SQL views (`data/aureka.db`), wrapped behind repository interfaces.
   - *Why:* Zero external daemon setup so any judge or reviewer can run `npm run dev` / `npm test` immediately on Windows, macOS, or Linux, while keeping SQL views and schema parity with Postgres.
   - *Label:* Mock bank data and card-block states are strictly labelled `SIMULATED`; synthetic seed records are labelled `SYNTHETIC`.

2. **External Audit Anchor Format:**
   - *Choice:* Write signed checkpoints (`{ checkpointId, anchoredAt, entrySeq, headHash, prevAnchorHash, signature }` using HMAC-SHA256) to an append-only NDJSON file (`data/audit-anchor.ndjson`) outside the SQLite database.
   - *Why:* Tampering with or recomputing the hash chain inside `aureka.db` still fails `verify-chain` when checked against the independent external anchor log.

3. **Intent-Scoped OTP Lifecycle (v10 Fix + Call 2 Continuity):**
   - *Choice:* Every OTP carries an explicit `purpose` string (`read:balance:<acct>`, `read:txns:<acct>`, `read:fd`, `action:block_temp:<cardId>`, `action:block_perm:<cardId>`, `action:channel_off:<cardId>:<ch>`) printed in the simulated SMS.
   - *Read continuity:* A verified `read:fd` OTP stays valid only for the same `read:fd` scope within the call's 5-minute window so multi-turn follow-ups ("Aur usse kitna milega?") need one OTP; it can NEVER authorise any other read or any card mutation.
   - *Action strictness:* Every protective action requires its own freshly verified intent-scoped OTP consumed atomically upon execution. For `card_block_perm`, the single OTP scoped to `"fraud report: read suspicious txn + permanent block"` (`action:block_perm:<cardId>`) authorises both the post-OTP suspicious transaction read-back (`read_txns`) and the subsequent `block_perm` on that card.

4. **Permanent Block Irreversibility Warning Timing:**
   - *Choice:* Speak the irreversibility + reissue process warning in the first read-back prompt (`readback_perm`, before yes #1) AND reiterate it in `readback_perm2` (before yes #2).
   - *Why:* Satisfies both `AGENTS.md` ("spoken irreversibility warning is required before the two yeses") and `round4-B-demo-script.md` ("explains that this is a PERMANENT block and a new card will be issued, and asks for an explicit second yes").

5. **Priority Hotlisting Transfer Order & Scrubbing Interaction (v36 / v40 Fix + OTP Refusal):**
   - *Choice:* Check `third_party` and `perm_terminal` BEFORE hotlisting, and allow `otp_unavailable` on a block intent for an identified customer even if the full 16-digit card number was scrubbed by Rule 4 (matching against the caller's own cards without echoing full digits) or if `"last-4 4821"` phrasing occurs. Also treat explicit OTP refusal during a pending block OTP turn (`isNegative` while `pending.stage === 'otp'`) as a hotlist escalation (`reason: 'otp_refused'`), not a silent cancellation.
   - *Why:* Prevents stranding stolen-phone or OTP-unable callers while keeping third-party and permanently-stopped card refusals intact.

6. **KB Grounding Before Official PDFs Arrive:**
   - *Choice:* Build the full PDF/Markdown/Text KB loader + ingest sanitizer + hybrid search + verbatim numeric/citation validator. Seed with `SYNTHETIC_SEED` (`is_official: false`) containing only structural UC3 facts (account-to-debit-card mapping, qualitative product guidance) and zero invented interest rates. Exact rate queries when no official rate chunk is loaded refuse to invent a rate and offer a transfer to Deposits.
   - *Why:* Strictly obeys "never invent rates or charges". Running `npm run kb:load -- <dir>` ingests the official HackerEarth PDFs in one command.

7. **Swappable Speech & LLM Adapters + Honest Offline/Dev Mode:**
   - *Choice:* Implement `sarvam` (Saaras v4 + Bulbul + Sarvam-105B), `openai_compatible` / `gemini` / `anthropic`, and `browser_local` / `offline_deterministic` behind shared TypeScript interfaces.
   - *Honesty rule:* Selecting `sarvam`, `gemini`, `anthropic`, or `openai_compatible` without required API keys fails explicitly with `PROVIDER_KEY_MISSING` (HTTP 503 / non-zero CLI exit). `offline_deterministic` and `browser_local` are explicitly badged `OFFLINE_DEV` in the UI, API responses, and benchmark output.

8. **Held-out Gateway Lineage:**
   - *Choice:* Preserve `docs/eval/gateway/` completely untouched as the historical v1 (BURNED) and v2 (FAILED gate) archive. Implement the upgraded gateway, unit/property tests, dev/control/fault gates, and fresh hash-locked held-out v3 under `packages/gateway/`.
