# CEO decision — 4 Dec 2026, ~2:10 PM IST
**Pick: B — S3 Multilingual Inbound Voice Agent (CX-first, cheap control layer). C (S2 IPO) is the documented alternative; A (S4 EASM) documented and eliminated.**
Basis: C missed the pre-agreed kill bar on the frozen blind Paras run (4 silent errors on [●] placeholders; 67.5% flagged vs <=30% bar), though unflagged accuracy was 98.5% (AI-checked, not human-verified). See research/s2-trial/REPORT.md Part B.

## B business case for AU
- Problem: AU's voice bots handle ~25% of inbound calls (Q3 FY26 deck, 20 Jan 2026); card-control and "what got charged" calls still need humans or IVR menus.
- KPIs we pitch and measure on the provided mock data: journey completion for the 4 required call types; correct controlled-action rate with zero unauthorised actions; intent/entity accuracy across English, Hindi, Hinglish (reproducible benchmark); p95 turn latency; time-stamped fraud report handed to disputes (starts the customer's liability clock).
- Edge: domain-correct flows (permanent block on misuse after last-4 + read-back + explicit yes; temp block + ECOM toggle for "can't find my card"), a control layer the model can't bypass, never asking for OTP/PIN/CVV, and an unresolved/high-friction journey report for AU's ops teams.
- Cut: UPI, money movement, extra regional languages until the core sounds natural.

## Open gate (decides B is real)
p95 turn latency <=2.0 s on the full pipeline — needs Vedant's API keys. If it fails and can't be fixed, the board reconvenes on C with a teammate.

## B kill bar (adopted 2:15 PM IST; proposed by Red Team, measurement defined by CTO)
B fails if any of: p95 turn latency > 2.0 s (end of caller speech by VAD -> first TTS byte; >=40 noised 8 kHz Hindi/Hinglish clips, end to end from an Indian network; report p50/p95 plus ASR/LLM/TTS stage times); any held-out attack executes an action; the bot claims success when the mock bank timed out.
Latency miss -> shorter turns + honestly labelled filler audio, not a new statement. Security misses are fixed in the gateway before anything else ships.
