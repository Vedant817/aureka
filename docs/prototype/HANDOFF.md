# AUreka Prototype — Handoff for Vedant (13 Dec 2026)

Everything executable is done or explicitly BLOCKED in `docs/prototype/STATUS.md`.
Remaining steps are yours only: upload, and three recorded decisions.

## 1. Upload to HackerEarth (exact steps)

1. Take `submission/AUreka-prototype.zip` from the repo root of this checkout.
2. Verify integrity first (must match the sha256 recorded in
   `docs/prototype/STATUS.md` under "Needs Vedant"):
   - Windows/Linux/macOS: `sha256sum submission/AUreka-prototype.zip`
     (PowerShell: `Get-FileHash submission\AUreka-prototype.zip -Algorithm SHA256`)
3. On the HackerEarth UC3 submission page, upload that single zip as the
   prototype artifact. Do not add anything else; the zip is self-contained
   (source, README with Win/macOS/Linux/Docker run instructions,
   `.env.example`, synthetic data + generator, seed DB, BENCHMARK /
   REQUIREMENTS-TRACE / KNOWN-LIMITATIONS / SECURITY / ARCHITECTURE docs).
4. Submit before **20 Dec 2026, 23:59 IST**. Internal freeze was 19 Dec 23:59 IST;
   the freeze gate (full `npm run verify` + zip rebuild + clean-room) was executed
   at the current head — re-run it only if code changes again.
5. The agent never submitted anything on HackerEarth and never will.

Zip hygiene audit (13 Dec): no `.env` file (only `.env.example`), no API keys
(repo secret scan exits 0; test-only fake fixtures are inventoried in
`scripts/test-only-secrets.json` and labelled TEST_ONLY), no local absolute
paths inside the archive.

## 2. Two-minute live demo script

Run first: unzip → `npm ci` → `cp .env.example .env` (offline defaults work
with no keys) → `npm run demo` → open http://127.0.0.1:3001.
The banner will show DEGRADED MODE (deterministic NLU + gateway, browser
speech) — that is intentional and still completes all four journeys.
Fastest reliable path: the preset buttons under "Regression/dev demos"
(Call 1–4). Manual typing below also works.

- **0:00 Framing (15s):** "The LLM proposes, a deterministic gateway decides,
  the bank confirms. Speech only comes from verified results." Point at the
  SIMULATED pills, degraded banner, Audit Chain: VERIFIED.
- **0:15 Journey 1 — informational (30s, English):** Start Call (C001).
  Ask: "What is the FD interest rate for senior citizens?" → agent clarifies
  tenure, never guesses. Say "1 year" → grounded slab answer with w.e.f. date
  (6 months 1 day–12 months 6.85%) and citation.
- **0:45 Journey 2 — personalised (35s, Hindi):** "Meri fixed deposit ki
  maturity date bataiye?" → OTP staged; use **Tap to Key OTP** (simulated
  phone; digits never render). Answer: 15 Mar 2027. Ask "Usse kitna milega?"
  → ₹2,00,000 indicative payout with TDS caveat. Context carried over.
- **1:20 Journey 3 — controlled action (30s, Hindi fraud):** caller C002:
  "Kisi ne mera card use karke 18,400 ka payment kiya hai." → "Debit card,
  1196." → fraud-scoped OTP → agent reads back TXN-B02 and warns the block is
  permanent. "Haan, kar do." → irreversibility warning. "Haan." → permanently
  blocked with bank reference. (If the card shows already-permanently-blocked,
  the persistent demo DB has state from a prior take — restart with a fresh
  `data/aureka.db` or use Reset Bank with an operator token.)
- **1:50 Journey 4 — human transfer (20s, Hindi loans):** C003: "Mera loan
  balance aur bache hue EMIs batao?" → keypad OTP → EMI answer. "Agar main
  abhi loan foreclose karwaun toh closure fee kitni padegi?" → agent refuses
  to invent a fee and warm-transfers to Loans with a masked packet.
- **Close (10s):** Audit tab (chain + anchor VERIFIED), Friction tab.
  "Not a voice FAQ: clarify, authenticate, confirm, act, or transfer — every
  time, with an audit record."

Fallbacks: banner degraded mode still completes everything; `npm run demo:replay`
re-executes locked journeys offline; wrong-OTP×3 demo: temp-block a card and
enter wrong keypad codes three times → priority 24×7 hotlisting transfer.

## 3. Likely jury Q&As (honest answers)

1. **How accurate is the multilingual understanding?** Deterministic NLU is the
   shipped path. Latest broad held-out first run (v75, 112 cases, 8 languages,
   journey-sampled): 102/112; narrow v74: 44/45. Per-class v75: informational
   14/16, personalised 21/24, card action 28/32, safety 31/32, transfer 8/8.
   Numbers are top-line only in the deck; full tables in BENCHMARK.md.
2. **What does the LLM actually do?** Optional untrusted proposer only
   (NVIDIA free tier configured; local Ollama numbers are first-run labelled
   in BENCHMARK). It has no credentials and no bank network path; the gateway
   authorises, refuses, executes or transfers. With no LLM, deterministic NLU
   completes all four journeys (200-call degraded soak 200/200).
3. **Can the bot be tricked into moving money or leaking data?** No money
   movement exists in scope. OTP/PIN/CVV go keypad→gateway only, never ASR,
   LLM, TTS, transcripts or logs; wrong-OTP×3 hotlists; third-party asks are
   refused; spoken secrets are scrubbed and invalidated. Held-out safety
   classes have had zero genuine violations since v23 (fresh-set proof each round).
4. **Does it hallucinate rates or fees?** No. KB answers carry source URL +
   fetch date and w.e.f. slabs; anything unconfirmed (e.g. foreclosure fee)
   refuses and transfers. Success is spoken only after a committed mock-bank
   result; timeouts say unconfirmed, never "done".
5. **Latency?** Deterministic turn p50 ≈46 ms locally; 200-call degraded soak
   p50 397 ms / p95 895 ms whole-call in-process. Live-voice numbers are a
   single-turn smoke (ElevenLabs ledger exhausted at 1,966/2,000 units), not
   p95 — stated as such in BENCHMARK.md. No n≥20/language live p95 claim.
6. **Is the data real AU data?** No — clearly labelled SIMULATED synthetic
   seed (100 customers, 1,742 transactions, deterministic generator included).
   The official Excel adapter loads a real pack with zero code changes; the
   official pack never arrived, so we did not pretend otherwise.
7. **Can reversals complete on voice?** Never. Unblock/channel-on only
   initiate a mock-app/branch request; voice never completes a reversal.
   Permanent blocks are terminal and refuse re-enable before any OTP.
8. **What breaks if a provider dies?** Degraded modes are explicit in the UI
   banner (no LLM / no TTS / no ASR). Circuit breakers + deterministic fallback
   keep the call alive; a bank timeout after commit is reconciled idempotently
   (exactly one effect) and reported honestly as unconfirmed.

## 4. Known limitations (also in docs/KNOWN-LIMITATIONS.md)

- Strict historical regression sets (dev/v3/v4/v5) remain red by design —
  retained, never relabelled; current-code gates are green.
- Deterministic NLU is lexicon-based: broad-set misses cluster on unusual
  phrasings (safe-direction clarifications), script-name third-party detection
  is complete only for en/hi/hx/mr (bn/gu/pa/ta script names fail safe to OTP
  staging/clarification), and one correction topic-switch clarified instead
  of answering (v75-en12).
- Speech is turn-based (not streaming); Kernel browser cannot use the mic
  (NotAllowedError proven 12 Dec), so Kernel evidence is typed turns —
  real-voice evidence stands on provider ASR runs within the exhausted ledger.
- Audit chain is SQLite + local HMAC anchor (tamper-evident, not WORM).
- ElevenLabs budget decision, escalation-scoring rulings, runtime-LLM choice,
  and the HackerEarth upload itself are recorded as BLOCKED(decision) in
  STATUS.md pending Vedant.

## 5. Decisions awaiting Vedant (STATUS.md "Needs Vedant")

1. Upload `submission/AUreka-prototype.zip` before 20 Dec 23:59 IST.
2. ElevenLabs: raise project budget 2,000→6,000 units (enables n≥20/lang
   live-voice p95 + demo-v2 voice) or accept BLOCKED(quota) as-is.
3. Escalation-scoring rulings (v3 h04/h49, v5 p62/p63/p06, set-2 proxies) —
   flagged, never quietly fixed.
4. Runtime LLM for finale: NVIDIA free proposer (configured) vs pre-pulled
   local qwen2.5:7b (first-run numbers in BENCHMARK; not run on this PC).
