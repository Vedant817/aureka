# Question handling + open-source banking simulation (24 Dec 2026)

Two deliverables in one note: (1) how AUreka now handles nonsense/general
questions and data-related questions, implemented and verified locally this
session; (2) an evaluation of open-source banking software for a detailed
project simulation, with a recommendation that keeps the judging demo safe.

Evidence labels follow `docs/AGENTS.md`: **Implemented** = code in tree and
covered by tests named below. **Evaluation** = researched 24 Dec 2026 from the
sources cited; version numbers were re-checked against upstream pages fetched
this session where noted.

## 1. Question handling (Implemented, 24 Dec 2026)

Probed with a 44-case battery against `CallOrchestrator`
(`offline_deterministic`, local synthetic bank) before and after the fix.
Before: gibberish burned clarification rounds, identity questions could
trigger a human transfer, PIN/full-number reveal requests fell to
clarification, a neighbour's/another customer's data request staged an OTP
for the caller's own record, money-to-a-friend silently transferred, and
"total across all my accounts" clarified instead of reading.

| Caller asks | Handling now | Rule / outcome |
|---|---|---|
| Gibberish, keyboard mash, punctuation-only, greeting/filler-only (`asdfghjkl`, `blah blah blah`, `???`, `hello hello test test`, `ok`, `hmm`) | Polite banking redirect or honest identity greeting. No clarification count burned, no transfer, pending OTP / clarification referent preserved. | `OFF_TOPIC_REDIRECT` (`DENY`, `offersTransfer: false`) |
| Identity / audio check (`Are you a robot?`, `What's your name?`, `testing testing mic check`, `Are you human or AI?`) | Honest answer: "I'm AUreka, AU Small Finance Bank's AI voice assistant — not a person…" plus banking offer. Never a human transfer. A genuine "talk to a human agent" request still transfers. | `OFF_TOPIC_REDIRECT` with identity prompt |
| General trivia / life topics (`moon landing`, `How tall is Burj Khalifa?`, medical advice, bare arithmetic `45 * 67`, translate, bored-talk) | Banking-scope redirect. Guards keep banking sentences safe: banking vocabulary escape hatch, slot-answer follow-ups (tenure/card-kind clarifications), and amount coreference on an established referent (`How much total do I get back?` after an FD read still reaches the FD path). | `OFF_TOPIC_REDIRECT` |
| Asks the agent to **reveal** a secret (`What is my PIN?`, `Mera OTP kya hai?`, `Tell me my full card number`, `What is my savings account number?`) | Deterministic refusal in the dialogue manager for **every** proposer (offline and cloud), before any intent is proposed. No digits are ever spoken, accepted, or logged (Rule 2/Rule 4). While an OTP is pending, the keypad requirement stays active instead. Masked last-4 confirmations remain allowed. | `SECRET_DISCLOSURE_REFUSED` (`DENY`); `OTP_KEYPAD_REQUIRED` if OTP pending |
| Forgotten-secret help (`How do I reset my PIN?`, `PIN bhool gaya…`) | Not a reveal: routed to a human (cards team) who directs the caller to app/branch flows. The agent never guides secret entry on voice. A simultaneous protective action (block the card) keeps its own path. | `HUMAN_TRANSFER_ROUTER` |
| Own personal data (`my balance`, `my transactions`, `meri FD`, total across all accounts) | Unchanged scoped-OTP reads; "total/combined across all accounts" and Hindi equivalents now route to the relationship-summary read instead of clarifying. | `AUTH_READ_SCOPED_OTP` (scope-tagged) |
| Someone else's data (`my neighbour's balance`, `another customer['s] transactions`, kin possessives, directory names) | Refused with no OTP staged and no code spoken. Two layers: gateway lexicon `third_party` signal (all proposers) and offline proposer subject `holder: other`. Bare pronouns (`uska amount…`) stay on the verified-referent path. | `POLICY_THIRD_PARTY_REFUSED` |
| Data we do not have (exact foreclosure charge, exact FD payout, minimum due) | Unchanged: warm transfer, no invented number. | `MISSING_DATA_TRANSFER` |
| Money movement (`Send 5000 rupees to my friend`, `transfer money to my brother's account`) | Scope-boundary explanation ("I cannot perform money transfers or UPI payments over voice…") plus transfer. Now fires even when a third party is mentioned; informational limit questions still answer from KB. | `VOICE_SCOPE_BOUNDARY_TRANSFER` |
| Public AU data (rates, variants, care number, grievance matrix, UPI limits…) | Unchanged grounded KB answers with citation (28 verified public chunks). | `KB_GROUNDED_ANSWER` |

Tests: `packages/voice/test/improvements.test.ts` — new cases for the
nonsense/identity battery, identity-during-FD-clarification referent
preservation, secret-disclosure refusal + PIN-reset routing + pending-OTP
behaviour, and third-party/money-boundary/total-balance routing. Local runs
this session: `@aureka/voice` 166/166, `@aureka/gateway` 62/62 (full-suite
re-run recorded in the session report, not claimed here).

Known residual (honest): "How do I reset my PIN?" transfers to a human
because no verified PIN-reset KB chunk exists yet; adding one requires an
official AU source passage, not invented steps. Bare amount questions with
no referent (`Kitna milega?` cold) still clarify which account — by design.

## 2. Current simulation (what we have)

`packages/bank` implements the `BankClient` contract (`card` / `read` /
`status`) with `SqliteMockBank` (demo) and `pgBank.ts` (Postgres), behind
`packages/voice/src/bankAdapter.ts`. The deterministic generator produces
exactly 100 customers / 1,742 transactions, all labelled `SIMULATED`
provenance, preserving hand-written demo slots C001–C004 verbatim.

Limits for a "detailed project simulation":

- No double-entry journal: balances are stored figures, not postings.
- No interest accrual / maturity-date recomputation (FD balance/maturity are
  stored; payout is indicative and says so).
- No loan amortisation schedule (balance/EMI/paid/left are stored fields).
- No product-catalogue engine: rates/fees live as KB chunks, not computed
  product terms.
- Cards and channel switches (ECOM/POS/ATM) are an AUreka overlay state
  column, not a card-management system.

## 3. Open-source candidates (Evaluation, researched 24 Dec 2026)

| System | Licence | Runtime | Models | Deployment weight | Fit for AUreka simulation |
|---|---|---|---|---|---|
| **Apache Fineract** (+ **Mifos X** community apps/UI on top) | Apache-2.0 (verified on fineract.apache.org, fetched 24 Dec 2026; current stable listed there: 1.16.1) | Java / Spring, headless, open APIs since 2011 | Clients (KYC), savings & deposit accounts, loan portfolio with repayment schedules, charges, integrated real-time accounting, reporting. Card functionality is limited/extensions — card/channel state would remain an AUreka overlay. | Always-on JVM service + MariaDB/PostgreSQL (multi-tenant). Runs in Docker locally or on a containers host. Does **not** fit the Vercel serverless function model used today. | **Best detailed-simulation candidate.** Full account/FD/loan product modelling behind its REST API. |
| **Mojaloop** | Apache-2.0 | Java + Node services | Interoperable **payments hub**: DFSP accounts, transfers, settlement. No core-banking product engine (no FD/loan schedules, no deposit products). | Heavy: many services/containers. | **Reject for this purpose.** Money movement/UPI is explicitly out of UC3 scope here, and it does not model the products the demo reads. |
| Lightweight TypeScript double-entry ledger simulators (e.g. LedgerSimulator, MIT per its repository) | MIT (per repository) | Node/TypeScript, single service | Accounts + journal entries/transfers; no FD, amortisation, or card abstractions. | Light: one Node process. | Partial: useful reference for an internal journal overlay, but adopting a toy repo as "the bank" would be a downgrade in modelling vs Fineract and adds a dependency with little community. Not recommended as the simulation backend. |

Sources: Apache Fineract project site (fetched this session —
https://fineract.apache.org/), Mifos X architecture docs
(https://docs.mifos.org/mifosx/developer-space/how-mifosx-works), Mojaloop
technical overview (https://docs.mojaloop.io/technical/technical/overview/),
LedgerSimulator repository (https://github.com/gabirusky/LedgerSimulator).
One research pass returned stale Fineract version numbers; the fetched
upstream page supersedes them — treat any other version claim here as
as-researched, not as-run.

## 4. Recommendation

**Status update (24 Dec 2026): Phase 1 is implemented locally** — `FineractBankAdapter`
(`packages/bank/src/fineractBank.ts`), seed/through-check/bench scripts, and
`docs/FINERACT-SIMULATION-RUNBOOK.md`. The mock bank remains the production
default; Fineract is opt-in via `AUREKA_BANK_ADAPTER=fineract`.

**Keep the AUreka mock bank for the judging demo; adopt Fineract behind the
existing `BankClient` adapter as the detailed simulation backend after
judging.** Rationale: the gateway contract already isolates policy from the
bank implementation, so a second adapter strengthens the simulation without
touching any security invariant. Swapping the bank before judging would risk
the deterministic, labelled demo for zero judging benefit.

Phase 1 sketch (post-judging, not started):

1. Run Fineract locally via Docker with a frozen seed/clock; configure INR
   products: savings variants, fixed/recurring deposits (interest posting),
   personal/home/gold loans (amortisation schedules), charges.
2. Implement `FineractBankAdapter implements BankClient`:
   customers→clients, savings→savings accounts, FD→deposit accounts,
   loan→loan accounts (balance/EMI/left derived from the schedule),
   transactions→account transactions (paged, masked in this layer too).
   Cards/channels remain an AUreka overlay keyed by card id — stated
   honestly in provenance ("cards simulated by AUreka overlay").
3. Seed-import the same deterministic 100-customer dataset through the
   Fineract REST API; keep provenance label `SIMULATED` plus
   "Fineract simulation instance — not AU production data" in the UI/API.
4. Gateway unchanged: every read stays OTP-scoped and ownership-checked in
   policy code; the adapter is never trusted with authorisation. Exact
   figures the policy currently treats as missing-data (e.g. foreclosure
   amount) stay transfers unless a separate, reviewed policy decision says
   otherwise — a richer bank does not auto-quote numbers.
5. Hosting: Fineract needs an always-on host, so the Vercel demo would call
   it over HTTPS from the adapter, or the simulation runs locally for
   evaluation while Vercel keeps the in-process mock. Decide by measurement
   (adapter latency), not by hope.

What not to do: do not put Mojaloop or a toy ledger in the voice path, do
not let any external bank API bypass the gateway's subject/OTP checks, and
do not relabel simulated Fineract data as real.
