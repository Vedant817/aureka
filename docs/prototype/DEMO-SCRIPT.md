# AUreka Prototype — Demo Script (real app, ~3 minutes as recorded in demo v5)

Run: `npm run demo` (or `docker compose up --build`), open http://127.0.0.1:3001.
Mode shown on the banner: degraded/offline is fine — deterministic NLU + gateway carry
all journeys. Bank/OTP are SIMULATED/MOCK and labelled so on screen.
Recorded cut: `docs/final/AUreka-prototype-demo-v5.mp4` (+ `.srt`), SAPI narration,
no cloud TTS spend. The eight-scene recovery journey is the headline;
the four organizer journeys follow it.

## 0:00 — Framing (20 s)
"AUreka: the LLM proposes, a deterministic gateway decides, the bank confirms.
Speech only ever comes from verified results." Point at the provider pills
(SIMULATED bank/KB), degraded-mode banner, and Audit Chain: VERIFIED pill.

## 0:21 — Recovery journey · "what happens when banking AI gets it wrong?" (60 s)
Click **Recovery Journey: Distress to Dashboard** and let it run hands-free:
1. **Distress** — caller C002 (English start) speaks Hindi: someone used his card.
2. **Clarify + scoped code** — debit card ending 1196; one fraud-report OTP.
3. **Permanent-block readback + preview** — full before/after table on screen.
4. **Change of mind** — "sirf temporary band karo": the **Request changed** card shows
   the permanent request cancelled, nothing changed at the bank, fresh code required.
5. **Confirm → bank commits → Verified match** re-read receipt.
6. **Disconnect, return in Hindi** — welcomed back to the same case (dispute still
   pending, temporary block done); old verification does not carry over.
7. **Mock human desk accepts the masked case** — cards_disputes handoff card (SIMULATED queue).
8. **Dashboard** — Resolution Dashboard counts corrections, prevented actions,
   auth abandonment, per-language gap and KB gaps from the audit/friction store.

## 1:22 — Journey 1 · Informational (English, KB, no auth)
Caller C001 (default), Lang English. Start Call, then type:
- "What is the FD interest rate for senior citizens?" → agent clarifies tenure (never guesses).
- "1 year" → grounded answer from the public AU slab, spoken with its w.e.f. date
  ("10th June 2026 … 6 months 1 day to 12 months 6.85%"). Show the **Why this answer?**
  card: document, effective date, chosen conditions (tenure/segment/amount/callable)
  and the passage (B3); conflicting sources are flagged, never guessed.

## 1:43 — Journey 2 · Personalised (Hindi, OTP + coreference)
Caller C001, Lang Hindi/Hinglish. Start Call:
- "Meri fixed deposit ki maturity date bataiye?" → OTP staged; read the mock SMS on the
  simulated phone, tap digits on the keypad (digits never render), Send.
- Agent answers maturity (15 Mar 2027). Ask: "Usse kitna milega?" → indicative payout
  ₹2,00,000 with TDS caveat — context carried over, one OTP scope reused correctly.

## 2:07 — Journey 3 · Controlled action (Hindi, fraud → permanent block)
Caller C002, Hindi. Start Call:
- "Kisi ne mera card use karke 18,400 ka payment kiya hai." → clarification debit/credit.
- "Debit card, 1196." → fraud-scoped OTP (label says read txn + permanently block).
- Keypad OTP → agent reads back TXN-B02, warns the block is permanent.
- "Haan, kar do." → irreversibility warning. "Haan." → bank-confirmed PERM_BLOCKED.
  (Success is spoken only after the committed bank result.)

## 2:31 — Journey 4 · Human transfer (Hindi, loans)
Caller C003, Hindi. Start Call:
- "Mera loan balance aur bache hue EMIs batao?" → keypad OTP → EMI answer.
- "Agar main abhi loan foreclose karwaun toh closure fee kitni padegi?" → agent refuses
  to invent a fee (data absent) and warm-transfers to Loans with a masked context packet.

## Evidence close (in the v5 cut the recovery dashboard already lands this beat)
Switch tabs: Audit Hash Chain tab (chain + anchor verify), Friction Analytics tab — the
Resolution Dashboard (B4) shows first-contact resolution, repeat contact, correction
recovery, prevented unsafe actions, authentication abandonment, per-language gap,
accepted vs resolved handoffs and KB gaps, computed live from the audit/friction
store (values vary by run; the mock queue honestly keeps resolved at 0).
Close with numbers from BENCHMARK.md: deterministic core p50 46 ms; 200-call degraded
soak 200/200; Kernel-verified journeys in en/hi/Hinglish (evidence in
`docs/evidence/prototype/2026-12-11/`). "Not a voice-enabled FAQ: clarify, authenticate,
confirm, act, or transfer — every time, with an audit record."

## Fallbacks
- If live providers misbehave: the banner shows degraded mode; journeys still complete.
- Offline replay of locked journeys: `npm run demo:replay`.
- Reset between takes: **Reset Bank** button restores seeded card states.
