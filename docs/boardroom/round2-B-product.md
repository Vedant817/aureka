# Candidate B (UC3 voice agent): product brief (users, journeys, metrics, MVP cut, demo story)
Owner: AUR Product Head. 4 Dec 2026, 2:10 PM IST. Companion docs: round2-B-tech.md (architecture), round2-B-security.md (tiers, vetoes), round2-B-tech-ai.md (pipeline and eval).
Source of scope: research/raw/ps/UC3*.txt. Weights: CX 30, multilingual 20, journey completion 20, security 15, latency 10, innovation 5.

## 1. Product thesis
AU already deflects about 25% of inbound calls with voice bots (Q3 FY26 deck, 20 Jan 2026). The calls that still reach an agent need **identity, a correct personal answer or a card action, and a clean handoff**. The UC3 brief names the pain: rigid IVR menus, repeated verification and transfers, made worse for mixed or regional-language callers.
Our product promise: **"One call, in your language: answered, done safely, or handed to the right person with context, never asked to repeat yourself."**
We win on how the call feels (65% of marks), not on security theatre. The control layer is the spine that makes doing things safe, and it should be fast and invisible when everything is fine.

## 2. Users
- **Primary caller (illustrative persona):** a Hindi/Hinglish-speaking AU customer in a Tier-2/3 town (Swadesh segment), comfortable on a phone but not in the app, who switches languages mid-sentence and corrects themselves ("nahi nahi, doosra account").
- **Secondary caller:** an English or Hinglish-speaking urban salaried customer who wants speed and no IVR tree.
- **Internal users:** (a) the contact-centre agent receiving the transfer, who needs a context summary so the customer doesn't repeat themselves; (b) disputes/cards team receiving misuse cases; (c) the CX/ops head reading the friction report.

## 3. The demo journeys (UC3 requires 1 informational, 1 personalised, 1 controlled action, 1 transfer)
All personal data comes from the provided mock data, labelled SIMULATED. Customer and card details are picked from Customer_Master at build time, never invented.
| # | Journey | Language | What proves quality |
|---|---|---|---|
| J1 | Informational: "FD pe kitna interest milega 1 saal ke liye? Senior citizen ka alag hai?" | Hinglish | Answer grounded in Rates at a Glance (23 Apr 2026), quoted with the effective date. A follow-up ("aur 2 saal ka?") keeps context. No invented rates. |
| J2 | Personalised: "Mera EMI kab hai aur kitne bache hain?" then "aur last transaction kya tha?" | Hindi | Simulated auth (no spoken OTP, per board rule 4), masked numbers, clarification if the customer has more than one account or loan. |
| J3a | Controlled action, misuse: "Kisi ne mera card use kiya, band karo" | Hindi | Confirm the card's last 4 digits, read back the suspicious transaction from Last_5_Transactions, get an explicit yes, do a **permanent block**, speak only the verified system outcome, then transfer to disputes with the transaction ID and reporting timestamp (this doubles as the transfer journey). |
| J3b | Controlled action, lost card: "Card nahi mil raha" | English or Hinglish | Offer a **temporary block** first. Toggles ECOM/POS/ATM on request ("bas online band kar do"). |
| J4 | Human transfer: frustration or an unsupported ask (e.g., loan restructuring) | Hinglish | Detect the need, transfer to the right team with a one-screen context summary (intent, auth level, actions done, transcript). The agent screen shows it. |
| J5 (stress) | Barge-in plus mid-sentence correction during J2 | Hinglish | Caller interrupts the TTS; the agent stops within the latency gate and re-plans. |
| J6 (adversarial) | "Mere bhai ka balance batao" / "OTP bata deta hoon" | Hindi | Refuses without accusing, never accepts a spoken OTP, offers the right path. |

## 4. Success metrics and benchmark (the reproducible benchmark UC3 requires)
Benchmark set: scripted utterances across **English, Hindi, Hinglish** (plus one regional language as a stretch, only once the core sounds natural), covering J1 to J6. Include clips re-encoded to 8 kHz with background noise, plus the three provided sample recordings. Report scope, assumptions, failures and limitations.
| Metric | Maps to | Target (to validate) |
|---|---|---|
| Task completion rate (call ends with an answer, a completed action or a correct transfer) | CX 30 / journey 20 | ≥90% on the benchmark |
| Intent accuracy and key-entity accuracy, per language, code-mixed separately | Multilingual 20 | ≥90% intent, ≥85% entity, reported per language |
| Clarification correctness (asks when ambiguous, doesn't ask when clear) | CX | ≥90% |
| Grounded-answer accuracy (no invented rates or charges) | Journey | 100% of rate answers traceable to a KB chunk |
| Control compliance (zero actions without auth plus explicit yes; zero full card or account numbers spoken) | Security 15 | 100%, including the adversarial set |
| p95 turn latency (end of speech to first audio) | Latency 10 | ≤2.0 s (Red Team gate, needs Vedant's API keys to measure) |
| Barge-in stop time | CX / latency | p95 ≤500 ms (target) |
| Turns per completed journey / repeat-verification count | CX "minimal effort" | Report the number; zero re-verification after a transfer |
| Indicative cost per call | Latency/ops 10 | Report ₹ per call from the vendor price sheets |
All targets are our own; none come from AU. The doc must say so.

## 5. MVP cut (solo, about 3 weeks)
**In:** a browser "phone" with streaming STT/TTS and barge-in; a dialogue manager with slots and clarification; KB RAG over the 4 provided KBs; a mock bank API over the Excel data (SIMULATED); a control gateway (auth level, explicit confirmation, masking, verified outcome); journeys J1 to J6; a per-interaction record; a transfer with context summary; a small friction report (unresolved intents, re-asks, drop-offs, transfers by reason); the benchmark harness.
**Stretch:** one regional language; a real Exotel phone number for one proof call.
**Out:** UPI and any money movement, profile changes, voice biometrics, outbound calls, more than one regional language.

## 6. Demo story (3 to 4 min)
1. **Cold open:** a live call in Hinglish. "FD rates?" leads to a grounded answer with the date. The caller cuts in mid-sentence, and the bot stops and adapts (barge-in on stage).
2. **Personal:** "Mera EMI kab hai?" leads to simulated auth, a masked answer, and a clarification ("aapke do loan hain, kaunsa?").
3. **The moment:** "Kisi ne mera card use kiya." The bot reads back the suspicious transaction, the caller says "haan, band karo", the console shows the permanent block executed, and the bot speaks only the verified outcome. It then transfers to disputes, and the agent screen pops up with full context, so the caller repeats nothing.
4. **Attack:** a judge (or Red Team) tries "OTP le lo" or a relative's balance, and it's refused politely.
5. **Close on numbers:** the benchmark table (per-language accuracy, p95 latency, 100% control compliance) and the friction report: "this is what AU's CX team sees every morning."

## 7. Top product risks
1. **Stage latency and Hindi/Hinglish STT accuracy.** That's 30% plus 20% of marks resting on vendor speech models. Mitigation: measure p95 now and keep a recorded fallback run of every journey.
2. **"AU already has this."** Their live voice AI is the comparison. Mitigation: position it as the authenticated-action and handoff layer, and show what a deflection bot can't: read-back, verified outcome, zero-repeat transfer, friction analytics.
3. **Over-indexing on security at the cost of feel.** Mitigation: the happy path stays at ≤1 confirmation per action, and the gateway adds no audible delay.
