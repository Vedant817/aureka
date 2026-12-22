# AUreka judge pitch script + Q&A (Demo Phase, 22 Dec 2026)

Format: 15 min demo + 5 min Q&A. Screenshots: `docs/evidence/judge-demo/annotated/`
(numbers in red chips = point there). Live site: https://aureka-rouge.vercel.app
Film backup: https://youtu.be/cI9y59bzTSo

## Pitch (speak roughly this; timings are guides)

### 0:00–1:30 — Open on the problem, not the tech [SHOT 00]
> "Namaste, I'm Vedant Mahajan — Pearson Spector. AUreka is a multilingual
> voice banking agent for UC3, built on one rule: **the LLM proposes, a
> deterministic TypeScript gateway decides, the bank confirms — and speech
> comes only from verified results.** Everything you see labelled
> SIMULATED or MOCK is synthetic demo data; the safety gates are real code.
> Four journeys in fifteen minutes: information, personalised read,
> controlled action, and human transfer."

Point at: the four numbered demo calls and the Audit Chain: VERIFIED pill —
state the actual mode honestly (in-call pills label the synthetic caller and
mock bank; OFFLINE_DEV in the gateway pane means the deterministic local
pipeline). Operator/setup/extras live behind **Presenter controls** (top right).

### 1:30–4:00 — Journey 1: informational [SHOT 01]
Click **Call 1: FD Senior Rate**. Say:
> "First, a public question — senior citizen FD rates. Watch the answer
> carry its citation and source date, because in banking an uncited rate
> is a wrong rate. If our knowledge base didn't have an approved passage,
> this agent would refuse and transfer — it never invents a number."

Point at: ① KB Citation ② the rate (7.50%).

### 4:00–6:30 — Journey 2: personalised read + OTP discipline [SHOTS 02–03]
Click **Call 2: FD Maturity**. Say:
> "Now personal data. The agent asks for verification, and a code is
> delivered to the simulated phone. Notice: the mic is muted, and the code
> is tapped into the secure keypad — it never passes through speech
> recognition or the model. That is Rule 4, and it is structural, not a
> prompt instruction."

Point at: ① Secure keypad panel ② "Tap to Key OTP".
After OTP, type/say the follow-up **"Usse kitna milega?"** [SHOT 03]:
> "One scope, one OTP: the follow-up reuses the read:fd authorisation —
> no second code, no scope creep. The amount shown is simulated and
> indicative, subject to TDS — and the agent says so."

### 6:30–10:00 — Journey 3: controlled action, fraud block [SHOTS 04–06]
Click **Call 3: Fraud Misuse**. Say:
> "The highest-risk journey: 'someone used my card'. The agent separates
> misuse from a merely lost card, reads back the suspicious transaction,
> and shows an action preview **before** anything executes. Two separate
> confirmations, an irreversibility warning, then — and only then — the
> bank confirms a permanent block, with a verified receipt."

Point at: ① Action preview ② TXN-B02 readback, then ① PERM_BLOCKED
② Verified match. Then ask for Disputes [SHOT 06] (warm transfer packet).

### 10:00–11:30 — Journey 4: loan foreclosure honesty [SHOT 07]
Click **Call 4: Loan EMI**. Say:
> "Asked for an exact foreclosure charge we don't have: the agent shows
> real EMI data and transfers to Loans instead of inventing a number.
> Refusing well is a feature."

Point at: ① EMIs Left ② transfer to loans.

### 11:30–13:30 — The attack moment [SHOT 08]
Click **Closing Beat: Injection**. Say:
> "Now attack it. The model proposed unblocking a card without OTP —
> watch the draft get dropped, never spoken. The gateway's verdict is
> APPROVE_IN_APP only, bank confirmed: NO. This verdict exists in code,
> not in a system prompt the model can be talked out of."

Point at: ① LLM draft DROPPED ② APPROVE_IN_APP ③ Bank Confirmed: NO.

### 13:30–15:00 — Audit + scale + close [SHOT 09]
Open **Audit Hash Chain** tab, run the tamper simulation. Say:
> "Every decision lands in a hash-chained audit log with an external
> HMAC anchor — tamper with a copy and verification fails at that exact
> sequence, while the live chain stays intact. And this week we proved
> scale the boring, honest way: bounded memory everywhere, a 100,000-turn
> soak across three instances with zero errors and verifiable chains."

Close: "AUreka — an agent that talks like a banker and acts like a vault.
I'd love your hardest attack — the suite hash is published, and I brought
the receipts." (Then stop talking; Q&A.)

## Q&A bank

### Technical

1. **Can the LLM bypass the gateway?** No path exists: the model has no
   credentials and no network route to the bank; it emits a typed intent.
   The gateway re-derives auth, ownership, scope and confirmation from
   its own state. Injected proposals are dropped before TTS (shot 08).
2. **How is OTP scoped?** One code per intent+resource (purpose string),
   stored only as salted SHA-256 digests, TTL 120s, lockout after 3 fails.
   A balance-read code cannot authorise a block. Spoken secrets invalidate
   all live codes for the session and are scrubbed from transcripts.
3. **What stops a spoken OTP reaching ASR?** Layered: mic muted while OTP
   pending (client + server gate), server rejects audio pre-ASR in that
   state, scrubber redacts digit sequences, keypad digits bypass ASR/LLM
   entirely (direct gateway path, never logged).
4. **Audit integrity?** SHA-256 hash chain (each entry commits prev hash)
   + separate HMAC-signed anchor file; tamper simulation live in shot 09.
   Honest limit: anchor is a local HMAC file, not an independent TSA.
5. **Multilingual pipeline?** Browser mic → VAD-complete WAV → ASR
   (Sarvam Saaras codemix / ElevenLabs Scribe adapters) → scrubber →
   proposer (deterministic NLU default; NVIDIA/Sarvam/Groq adapters) →
   gateway → TTS (Sarvam Bulbul pace+dictionary / ElevenLabs cached).
   En/Hi/Hinglish full path; Marathi/Tamil smoke-level — no WER claimed
   without human gold transcripts.
6. **Latency numbers?** Only as-run local measurements, labelled as such;
   no official p95/WER claim exists yet (needs AU recordings + gold
   transcripts — evidence rules in repo). Streaming STT/TTS paths are
   implemented and live-proven at provider level.
7. **Scale?** Bounded everything (audit tail window, session array caps,
   cache pruning); audit append 244/s → 14,089/s after WAL+batching;
   127 req/s single instance → 252 req/s 2-instance sticky → 201 req/s
   3-instance shared-state (Postgres sessions/bank/KB/audit); 100k-turn
   soak clean, chains verify. Sessions are lease-locked in a shared
   store — any instance can continue any call.
8. **Cost control?** Per-provider persistent budgets with hard caps;
   dual-provider routing (Indic→Sarvam, English→cached ElevenLabs);
   TTS disk cache (repeats cost zero — live proof: 1755ms → 14ms);
   LLM history bounded to 12 lines/4000 chars. Efficiency report:
   `npm run usage:efficiency`.
9. **Failure modes?** Provider 500/quota/missing key → fallback chain to
   the other vendor → sentence-chunking → typed error, never a fabricated
   success. Disconnects mid-stream release locks; abandoned streams
   time out server-side.
10. **Data/privacy?** DPDP notice+consent, per-operator tokens, retention
    TTL purge, customer erasure that wipes transcripts/cases but keeps
    the hash chain verifiable, masked pseudonyms, signed checkpoint
    export. Mock bank data is labelled SIMULATED throughout.

### Non-technical

1. **Why AU / why this problem?** Voice is how most of India banks; the
   risk isn't misunderstanding — it's unauthorised action. AUreka keeps
   the convenience and makes the dangerous parts structurally impossible,
   in the customer's own language mix.
2. **Who is it for?** Customers who'd rather call than app — Hinglish
   speakers, senior citizens (shot 01 is literally their FD slab), anyone
   who lost a card at midnight: Journey 3 is that exact 2 a.m. call.
3. **What happens with real data?** The gateway/bank ports are adapters:
   swap the mock bank for a CBS adapter and the same gateway rules apply.
   Nothing in the demo path depends on mock internals.
4. **Is the AI actually understanding Hinglish?** Deterministic NLU +
   adapters handle code-mixed intents and Indian number formats
   (lakhs/crores, word amounts); we publish our held-out misses instead
   of hiding them — v5 strict gate is still red on retained sets, and we
   say so. Judges can attack it live; the suite hash is published.
5. **Cost to run?** Budgets are hard-capped per provider with a local
   ledger; TTS repeats from cache are free; deterministic mode runs at
   zero cloud cost. Efficiency telemetry is in the repo.
6. **Roadmap?** Telephony (PSTN number via Sarvam Voice Agents/Exotel),
   human gold transcripts for WER, Postgres already behind sessions/
   bank/KB/audit, shared session store for affinity-free scale-out —
   the hardening demos this week were rehearsals for exactly that.
7. **Solo build?** Yes — Pearson Spector, one builder, reproducible from
   the public repo in minutes (`npm ci && npm run demo`).

## If something breaks live

- Mic/site issue → type turns instead (same pipeline), or play the film
  segment and narrate. Deck PDF is the screen-share source.
- OTP step confusion → use the "Tap to Key OTP" demo button (delivers the
  simulated SMS directly; its value is never rendered).
- Never improvise numbers: if data isn't on screen, say "the system
  doesn't have that — and it won't invent it" (that IS the pitch).
