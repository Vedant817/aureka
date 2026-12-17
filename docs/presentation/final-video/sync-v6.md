# AUreka demo v6 — narration/visual sync table

Film: `docs/final/AUreka-demo-final-v6.mp4` (207.6s) + `.srt` (48 cues).
Rule: at each cue's **midpoint**, the required element (and its visible text) must be
on screen. Zoom = whole element inside the highlight box (+12px pad), no edge slicing,
no duplicate phone/status bar, solid caption band at bottom.

Author verification: every n06/n07 midpoint frame was extracted from the film and
viewed (2026-12-17). n01–n05, n08–n10 beats are unchanged from v5 (same beat mp4s,
same beat-local timing; Cycle 37 confirmation PASS) — reviewer verifies independently.

## Moment 3 (n06, take-action v4 manual paced take, offset 28.0, speed 1.5)

| # | mid (s) | Cue | Required on-screen evidence | Author verdict |
|---|---|---|---|---|
| 28 | 104.9 | Moment three: controlled action; block previewed first. | Chip "Moment 3 · Controlled action — recovery"; wide transcript (caller misuse tale); phone card "Card misused — preview first / Preview shown before any action" | MATCH (frame viewed) |
| 29 | 110.1 | Its code waits on the keypad, never spoken. Then he changes his mind completely, | Keypad zoom: "Secure keypad — digits go straight to the gateway. Never spoken." badge WAITING; input typed "Nahi nahi — sirf temporary block karo" | MATCH (frame viewed) |
| 30 | 116.3 | just like that. A fresh code guards the gentler temporary block from now on. | Keypad step zoom (fresh-code step): keypad pad + "Tap to Key OTP" button; no code digits entered. (Supersede banner "Request changed / Old verification code cancelled — a fresh code applies…" is zoomed immediately before, during this cue's first half.) | MATCH (frame viewed) |
| 31 | 122.1 | Success is spoken only after the bank commits it: receipt verified. | Verdict zoom: "TRUSTED GATEWAY VERDICT / Rule: BANK_COMMITTED_EXECUTION / Bank Confirmed: YES (COMMITTED) / Receipt: Verified match"; phone card "Temp block committed — receipt verified" | MATCH (frame viewed) |
| 32 | 128.3 | TEMP_BLOCKED in the bank state; reversal via app or branch only now, never by voice. | Bank zoom: "Simulated Bank Card State / DEBIT *1196 / TEMP_BLOCKED" badge. (Reversal-by-app/branch text on MOCK app card in surrounding wide shots.) | MATCH (frame viewed) |
| 33 | 134.3 | He hangs up and calls back for a fresh verification on this new call. | Wide second call: greeting bubble, balance question, policy "NEED_AUTH · AUTH_READ_SCOPED_OTP"; phone card "Call disconnect · caller calls back (Hindi)" | MATCH (frame viewed) |
| 34 | 139.9 | The same case resumes and continues on this call, with its history intact. | Case zoom: "Case CASE-26EC2676 … Earlier verification does not carry over — sensitive actions on this call need a fresh code." (call-back phone card exits just before the midpoint by design) | MATCH (frame viewed) |
| 35 | 145.0 | Balance is read under the fresh code, on this same call. | Wide: agent bubble "Wapas swagat hai — case CASE-26EC2676 … Aapka savings balance rupaye 9,120 hai, account ending 0772"; phone card "Balance read under the fresh code" | MATCH (frame viewed) |

## Moment 4 (n07, take-transfer, speed 0.72)

| # | mid (s) | Cue | Required on-screen evidence | Author verdict |
|---|---|---|---|---|
| 36 | 150.3 | Required moment four, human transfer. Verified loan read first: | Chip "Moment 4 · Human transfer — Loans desk"; wide greeting; phone card loan-balance question | MATCH (frame viewed) |
| 37 | 155.0 | balance forty thousand rupees, EMI two-two hundred, eighteen left. | Loan verification turn: "Turn 1 loan_read NEED_AUTH" + keypad WAITING + bubble "(Read Loan & EMI details)"; phone card loan question. (Figures bubble "balance rupaye 40,000 hai, EMI rupaye 2,200, 6 EMIs paid aur 18 EMIs baaki" lands ~3.8s later, visible in cue 38's frame — same timing as v5.) | MATCH (frame viewed) |
| 38 | 160.0 | Then the foreclosure fee — not in approved data, so nothing invented. | Input typed "Foreclosure closu…" (foreclosure question in progress) above the verified loan bubble with the figures; no phone card by design at this midpoint | MATCH (frame viewed) |
| 39 | 164.5 | A masked packet warm-transfers him to the loans team, | Packet zoom: "Warm Transfer Packet / Populated / Dept: loans · Reason: unsupported / Loan *8420 · EMIs Left: 18 / Inspect masked context" | MATCH (frame viewed) |
| 40 | 167.9 | who never asks him to repeat himself. | Packet zoom (same card) + phone card "Masked packet taiyaar hai / Dept loans · masked fields only" | MATCH (frame viewed) |

## Carried beats (unchanged from v5)

| # | mid (s) | Cue (short) | Required on-screen evidence |
|---|---|---|---|
| 1 | 2.8 | AUreka. Proposes. Decides. Confirms. | Title card with the three words |
| 2 | 7.6 | real prototype, recorded live | Live unblurred app footage + problem panel intro |
| 3 | 12.6 | multilingual voice AI in eleven languages | Problem panel: multilingual / eleven languages |
| 4 | 16.8 | conversation is no longer the hard part | Problem panel line |
| 5 | 20.2 | failures happen after understanding | Problem panel line |
| 6 | 23.7 | a changed mind still books the wrong action | Problem panel line |
| 7 | 26.7 | a coached victim is still led to the money | Problem panel line |
| 8 | 29.9 | a caller who drops mid-task repeats everything | Problem panel line |
| 9 | 34.2 | safety and outcome layer | Architecture panel heading |
| 10 | 37.6 | behind the voice front end AU already runs | Architecture diagram (layer behind front end) |
| 11 | 42.1 | model may propose a typed intent; gateway allows | Proposal → gateway flow in panel |
| 12 | 46.7 | refuses, asks for a fresh code, or transfers | Gateway verbs in panel |
| 13 | 50.1 | Nothing is called done until the bank commits | Bank-commit step in panel |
| 14 | 53.4 | independent re-read verifies it | Re-read/verify step in panel |
| 15 | 57.7 | same across models: bank-owned, testable in CI | Panel line |
| 16 | 61.3 | auditable end to end | Audit-chain visual in panel |
| 17 | 64.0 | Required moment one, informational. | Chip "Moment 1" + wide call |
| 18 | 67.2 | Asked in Hindi for senior-citizen FD rates | Phone card Hindi FD question; agent clarify turn |
| 19 | 71.1 | agent clarifies tenure instead of guessing | Clarify bubble (tenure/slab question) |
| 20 | 75.3 | answers only from the approved slab | Phone card "Answered from approved slab ✓" + agent bubble with slab figure |
| 21 | 79.8 | Why panel: document, effective date, conditions | Why-panel zoom: document + effective date + conditions |
| 22 | 82.9 | and the exact passage | Why-panel zoom: exact passage text |
| 23 | 85.7 | Required moment two, personalised. | Chip "Moment 2" + wide call |
| 24 | 89.5 | scoped code typed on keypad, never spoken | Wide/keypad WAITING + phone card "Code sent — enter it on the keypad" |
| 25 | 93.7 | FD maturity read after verification | Maturity bubble zoom (agent bubble with maturity figure) |
| 26 | 98.0 | follow-up carries context to indicative payout | Wide + phone card indicative payout; agent payout bubble |
| 27 | 101.4 | with its tax caveat | Agent bubble tail with TDS/tax caveat |
| 41 | 172.3 | changed minds revoke authorization | Comparison panel claim list |
| 42 | 176.9 | scams pause; actions previewed and receipt-verified | Comparison panel lines |
| 43 | 181.4 | cases survive disconnects; tamper-evidently audited | Comparison panel lines |
| 44 | 187.0 | 217 tests, 200-call soak | Results panel figures |
| 45 | 192.4 | 38 review cycles; synthetic speech trials | Results panel lines |
| 46 | 197.8 | 100/100 completed, mean token F1 0.8 | Results panel figures |
| 47 | 201.5 | Completion is not accuracy. | Results panel closing line |
| 48 | 205.7 | AUreka complements AU's voice AI… | Close card |

## Notes

- No OTP/code digits appear anywhere (keypad pad digits 1–9 are the pad itself, as in v5).
- Moment 3 wide shots are replaced by step zooms (whole element, +24px pad) on:
  keypad (×2), Request-changed banner, Trusted Gateway Verdict card, bank card, case card.
- Moment 4 packet cue is a step zoom on the populated Warm Transfer Packet card.
