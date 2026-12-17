# AUreka demo v7 — start/mid/end sync verification (author)

Film: `docs/final/AUreka-demo-final-v7.mp4` — 198.57s (3m19s), sha256
`2cc05728283248f3cb7fee9c6261e0269ddd2c56324e3c04a145232eeb0accbb`.
Frames extracted from this film at every SRT cue's start (+0.05s), midpoint and
end (−0.05s), full 1920×1080. Author viewed the defect-cue frames (13/14 slab,
21–29 Moment 3, 30–35 Moment 4, 39/40 results) plus spot checks across all beats;
Cycle 39 reviewer checks all 129 frames independently.

| Cue | Text (short) | Start | Mid | End | Notes |
|---|---|---|---|---|---|
| 1 | AUreka title | PASS | PASS | PASS | Title card carries the words; no caption band by design (html beat) |
| 2 | real prototype, eleven languages | PASS | PASS | PASS | Problem panel + live footage |
| 3 | failures after understanding | PASS | PASS | PASS | Problem panel |
| 4 | changed mind / coached victim | PASS | PASS | PASS | Problem panel rows |
| 5 | caller drops mid-task | PASS | PASS | PASS | Problem panel |
| 6 | safety layer behind front end | PASS | PASS | PASS | Architecture panel |
| 7 | typed intent; gateway allows/refuses | PASS | PASS | PASS | Architecture diagram stages 1–2 |
| 8 | transfers; bank commits; re-read | PASS | PASS | PASS | Stage 3 card |
| 9 | same across models, CI, auditable | PASS | PASS | PASS | Panel footer line present (v6 fix kept) |
| 10 | Moment 1 informational | PASS | PASS | PASS | Chip + wide |
| 11 | Hindi FD rates asked | PASS | PASS | PASS | Phone card Hindi question |
| 12 | clarifies tenure | PASS | PASS | PASS | Clarify bubble + phone card |
| 13 | instead of guessing — then answers | PASS* | PASS | PASS | *Start is the clarify→answer transition frame (clarify bubble + phone card present); mid shows grounded verdict + slab phone card |
| 14 | approved slab at 7.5% | PASS | PASS | PASS | Why-panel zoom: passage "…18 months 1 day to 24 months 7.50%…" fully visible, **no caller bubble covering it** (phone exited before zoom mid) |
| 15 | Why panel document/date | PASS | PASS | PASS | Why zoom |
| 16 | exact passage | PASS | PASS | PASS | Why zoom |
| 17 | Moment 2 personalised | PASS | PASS | PASS | Chip + wide |
| 18 | scoped code on keypad | PASS | PASS | PASS | Wide throughout: keypad WAITING→VERIFIED whole + code-sent bubble + phone card |
| 19 | FD maturity read | PASS | PASS | PASS | Wide: maturity bubble readable (statically-boxed zoom removed — transcript scroll misframed it) |
| 20 | indicative payout + context | PASS | PASS | PASS | Wide payout bubble + phone card (from 11.8s) |
| 21 | tax caveat | PASS | PASS | PASS | Wide payout bubble tail (TDS caveat visible); tail box segment removed |
| 22 | Moment 3; block previewed | PASS | PASS | PASS | Chip + wide + preview phone card |
| 23 | code waits on the keypad; changes mind | PASS | PASS | PASS | Keypad header zoom (box bottom above band, no text sliced): WAITING badge + digits line + typed input |
| 24 | fresh code guards gentler block | PASS | PASS | PASS | Wide whole cue: Request-changed banner + WAITING keypad (mid); end = tap moment, keypad VERIFIED whole in wide (no zoom onto demo controls/MOCK panel) |
| 25 | success only after bank commits; receipt verified | PASS | PASS | PASS | Wide verdict segment (no sub-boundary inside cues 25-26): TRUSTED GATEWAY VERDICT card with Verified match receipt + receipt phone card |
| 26 | TEMP_BLOCKED; reversal app/branch | PASS | PASS | PASS | Wide: policy panel TEMP_BLOCKED line at start, bank-scrolled card with TEMP_BLOCKED badge at mid/end |
| 27 | hangs up, calls back afresh | PASS | PASS | PASS | Wide second call: greeting, typed balance question, call-back phone card |
| 28 | same case resumes, history intact | PASS | PASS | PASS | Case zoom: CASE-26EC2676 + "Earlier verification does not carry over…"; no card-edge fragment |
| 29 | balance read under fresh code | PASS | PASS | PASS | Balance bubble (₹9,120, …0772) + balance phone card |
| 30 | Moment 4; verified first | PASS | PASS | PASS | Chip + greeting + loan phone card |
| 31 | scoped code, never spoken; loan read intro | PASS | PASS | PASS | NEED_AUTH loan_read + keypad WAITING |
| 32 | EMI remain; figures 40,000 / 2,200 | PASS | PASS | PASS | Verified loan bubble with figures on screen |
| 33 | foreclosure fee not in approved data | PASS | PASS | PASS | Wide whole cue: foreclosure bubble (top line at transcript fold) + TRANSFER verdict + populated packet + foreclosure phone card present through end |
| 34 | masked packet warm-transfers | PASS | PASS | PASS | Packet zoom populated + packet phone card |
| 35 | never asks him to repeat himself | PASS | PASS | PASS | Packet zoom (held frame with drift past take end) + phone card |
| 36 | narrow claim; revoke; scams pause | PASS | PASS | PASS | Comparison rows 1–2 |
| 37 | previewed/verified; cases survive | PASS | PASS | PASS | Comparison rows 3–4 |
| 38 | every step audited | PASS | PASS | PASS | Comparison audit row |
| 39 | 217 tests, 200-call soak | PASS | PASS | PASS | Results panel cards 217 / 200/200 |
| 40 | zero codes spoken/shown; synthetic trials | PASS | PASS | PASS | Panel "0 verification codes spoken, shown or logged — keypad only" + trials line; narration no longer cites review cycles |
| 41 | 100/100, F1 0.8 | PASS | PASS | PASS | Panel body line |
| 42 | Completion is not accuracy | PASS | PASS | PASS | Panel body line |
| 43 | AUreka complements AU's voice AI | PASS | PASS | PASS | Close card |

Checks: decode exit 0; loudness −15.94 LUFS / −3.31 dBTP; no silence >1.2s;
"thirty-eight" / review-cycle count absent from narration+SRT (panel stat is now
"0 verification codes…"); no "use 1234" anywhere in SRT; OTP digits appear nowhere
(keypad pad digits only).
