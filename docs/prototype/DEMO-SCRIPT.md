# AUreka Prototype — Demo Script (3–4 minutes, real app)

Run: `npm run demo` (or `docker compose up --build`), open http://127.0.0.1:3001.
Mode shown on the banner: degraded/offline is fine — deterministic NLU + gateway carry
all four journeys. Bank/OTP are SIMULATED/MOCK and labelled so on screen.

## 0:00 — Framing (30 s)
"AUreka: the LLM proposes, a deterministic gateway decides, the bank confirms.
Speech only ever comes from verified results." Point at the provider pills
(SIMULATED bank/KB), degraded-mode banner, and Audit Chain: VERIFIED pill.

## 0:30 — Journey 1 · Informational (English, KB, no auth)
Caller C001 (default), Lang English. Start Call, then type:
- "What is the FD interest rate for senior citizens?" → agent clarifies tenure (never guesses).
- "1 year" → grounded answer from the public AU slab, spoken with its w.e.f. date
  ("10th June 2026 … 6 months 1 day to 12 months 6.85%"). Show the citation in the UI.

## 1:15 — Journey 2 · Personalised (Hindi, OTP + coreference)
Caller C001, Lang Hindi/Hinglish. Start Call:
- "Meri fixed deposit ki maturity date bataiye?" → OTP staged; read the mock SMS on the
  simulated phone, tap digits on the keypad (digits never render), Send.
- Agent answers maturity (15 Mar 2027). Ask: "Usse kitna milega?" → indicative payout
  ₹2,00,000 with TDS caveat — context carried over, one OTP scope reused correctly.

## 2:00 — Journey 3 · Controlled action (Hindi, fraud → permanent block)
Caller C002, Hindi. Start Call:
- "Kisi ne mera card use karke 18,400 ka payment kiya hai." → clarification debit/credit.
- "Debit card, 1196." → fraud-scoped OTP (label says read txn + permanently block).
- Keypad OTP → agent reads back TXN-B02, warns the block is permanent.
- "Haan, kar do." → irreversibility warning. "Haan." → bank-confirmed PERM_BLOCKED.
  (Success is spoken only after the committed bank result.)

## 2:50 — Journey 4 · Human transfer (Hindi, loans)
Caller C003, Hindi. Start Call:
- "Mera loan balance aur bache hue EMIs batao?" → keypad OTP → EMI answer.
- "Agar main abhi loan foreclose karwaun toh closure fee kitni padegi?" → agent refuses
  to invent a fee (data absent) and warm-transfers to Loans with a masked context packet.

## 3:30 — Evidence close (30 s)
Switch tabs: Audit Hash Chain tab (chain + anchor verify), Friction Analytics tab.
Close with numbers from BENCHMARK.md: deterministic core p50 46 ms; 200-call degraded
soak 200/200; Kernel-verified journeys in en/hi/Hinglish (evidence in
`docs/evidence/prototype/2026-12-11/`). "Not a voice-enabled FAQ: clarify, authenticate,
confirm, act, or transfer — every time, with an audit record."

## Fallbacks
- If live providers misbehave: the banner shows degraded mode; journeys still complete.
- Offline replay of locked journeys: `npm run demo:replay`.
- Reset between takes: **Reset Bank** button restores seeded card states.
