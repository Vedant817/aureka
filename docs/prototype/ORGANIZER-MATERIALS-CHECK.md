# Organizer materials check — 19 Dec 2026

Every organizer-supplied document in `docs/research/packs/` was checked
against the build. Status key: **Used** = built into the product or proven
by an importer/test; **Reference** = informs design, not shipped runtime;
**Gap** = listed at the end with the exact remedy.

## Materials inventory

| Material | How it is used | Evidence |
|---|---|---|
| UC3 problem statement (docx + official PDF) | Scope, Tasks 1-6, MVP journeys, weights drive the whole build and deck | `docs/research/00b-official-criteria.md`, audit doc, deck |
| Brief workbook (PS-01 to PS-04) | Confirms UC1-UC4 structure; UC3 is the chosen problem | `docs/research/01-problem-statements.md` |
| Dummy data workbook (Customer_Master, mapping, transactions, dictionary) | Importer proven: loaded 100 customers and 1,742 transactions into an isolated SQLite DB during development | `packages/bank/src/loader.ts`, STATUS 14 Dec |
| Knowledge base docx x3 + rates PDF (23 Apr 2026) | Importer proven: 132 chunks loaded from the three docx files plus the dated rates PDF | `packages/kb/src/loader.ts` (docx+pdf supported) |
| Sample recordings Rec1, Rec2_Eng, Rec3_Eng_Hin (518 s total) | Decoded locally, prepared at 16 kHz and G.711, transcribed 3/3 via ASR (output only, no WER claim) | `docs/evidence/prototype/bharatvoice-transcripts-2026-12-14.json` |
| Test Cases docx (8 categories + multi-turn A-H) | Category map for journeys and tests; see gaps below for uncovered specifics | `docs/final/JUDGE-EVIDENCE.md` evidence rows |
| UC1 / UC2 / UC4 packs | Read and eliminated with reasons (boardroom record); UC2 trial rejected on evidence | `docs/boardroom/` (local), idea doc |
| EASM roadmap PDF | Different problem (UC4 family); gap analysis written, no collection activity performed | `docs/prototype/ROADMAP-EASM-GAP-ANALYSIS.md` |
| AWS sandbox user manual | Rules followed: no secrets in git, synthetic data only, no AWS resources created, no scans or load tests, spend guardrailed locally | gates below |

## Rules compliance (all gates green 19 Dec)

- Secrets: scan green on the tracked tree; `.env` untracked; the one live
  Sarvam session used a local key only, never printed or committed.
- Data: shipped database is labelled synthetic seed (100 customers,
  1,742 transactions, `SYNTHETIC_SEED` provenance in API payloads).
- Simulation labels: bank, caller-ID, OTP SMS and queues labelled
  SIMULATED/MOCK in UI, API, film and deck.
- No measured latency or speech-accuracy claim anywhere; targets labelled
  as targets. No scanning of any AU or third-party system at any point.
- Frozen zip unchanged through every restructure (sha256 in audit doc);
  production deployment is the labelled ephemeral demo instance.

## Gaps (numbered, with remedy)

1. **Shipped archive seed vs organizer workbook.** The frozen zip ships the
   generator seed DB, not a DB imported from the organizer dummy workbook.
   Both have the same shape and counts and both are synthetic, but provenance
   to the organizer file is a one-command rebuild (`bank:load` the pack
   workbook, `kb:load` the pack KB folder, rebuild zip). Not done because
   the zip is frozen; do it only with an explicit unfreeze decision.
2. **No human-checked transcripts for the three recordings.** ASR output
   exists, gold references do not (backlog T04). Remedy is human
   transcription; until then no WER or language-ID acceptance is claimed.
3. **Test-case specifics beyond the provided schema.** The dummy schema has
   no minimum-balance or charge fields, no per-FD list (one aggregated FD),
   no per-loan failure reasons, no credit-card minimum-due figure, no lounge
   visits, annual-fee reason, international-use or contactless fields.
   Correct behaviour today is clarify/transfer on missing figures; judges
   should be told these are data limits, not build omissions.
4. **Test-case specifics the build only partially covers:** separate
   balances for multiple accounts, salary-account identification, available
   vs ledger balance explanation, minimum-balance charge checks, linked-card
   lookup by account, earliest-maturing FD, upcoming-payments-in-7-days,
   transaction filters (amount/date/sender/UPI totals), double-charge and
   ATM-failed-despute intake wording. Intents exist for txn reads and
   relationship summaries; the specific filters/comparisons need targeted
   tests before any claim.
5. **Human acceptance entirely external:** native-speaker review (T05),
   human mic/VAD/barge-in device acceptance, streaming STT (turn-based
   today, T02), live per-language p95 (T03), PSTN/SIP telephony (I02/T01).
6. **Upload still pending** (owner action): portal deadline 20 Dec 2026,
   23:59 IST. Everything else (zip, film, deck, live URL) is ready.
7. **Repo history note:** internal boardroom/status docs were removed from
   HEAD and gitignored on 19 Dec (ticket X01) but remain in pre-19-Dec
   commits; only the UC2 redacted-internal-data path was purged from all
   history. If that matters, a filter-repo pass over those paths is the
   remedy.
