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

## Gaps (numbered, with remedy) — updated 19 Dec after fix pass

1. **Shipped archive seed vs organizer workbook — FIXED.** Submission builder
   gained `AUREKA_SUBMISSION_SEED_XLSX` / `AUREKA_SUBMISSION_KB_DIR` overrides
   (provenance recorded in the zip manifest `seed` field). Zip rebuilt from
   the organizer dummy workbook and KB folder, then clean-room verified:
   provenance `OFFICIAL_UC3_EXCEL` (100 customers / 1,742 transactions) and
   `OFFICIAL_UC3_KB` (162 chunks, all four categories). New zip sha256 in
   `docs/prototype/COMPLIANCE-AUDIT-2026-12-19.md` update below. Packs dir is
   excluded from the zip itself; the imported DB carries the data.
2. **No gold transcripts for the recordings.** ASR outputs exist (ElevenLabs,
   earlier pass). Sarvam segmented measurement script is ready, but whole-file
   synchronous STT exceeds the 30 s API cap and the session unit budget was
   spent on the failed attempts (20 calls / 48.04 units cumulative). Remedy:
   run `scripts/recordings-asr-measure.mjs --confirm-live` segment-wise under
   a fresh budget, or use the batch API. Human gold transcripts remain the
   external blocker for any WER claim (backlog T04).
3. **Test-case specifics beyond the provided schema — unchanged, by design.**
   No minimum-balance/charge fields, no per-FD list, no loan failure reasons,
   no credit-card minimum-due figure, no lounge/international/contactless
   fields exist in the dummy schema. Correct behaviour (clarify/transfer, no
   invented figures) is test-covered for minimum-due and missing figures.
4. **Test-case specifics — FIXED in this pass:** legitimate spoken amounts no
   longer trip the Rule-4 spoken-secret refusal (amount-aware scrubber,
   CodeRabbit-reviewed); upcoming-dues questions route to the relationship
   summary with an explicit next-seven-days sentence; charge-deducted checks
   route to transaction search; multi-account balances, salary-credit and
   UPI-spend reads verified working. Remaining partials: salary-account
   identification (type taxonomy has no salary marker; honest transfer),
   available-vs-ledger explanation (balance answered, holds not in data).
5. **Human acceptance entirely external:** native-speaker review (T05),
   human mic/VAD/barge-in device acceptance, streaming STT (turn-based
   today, T02), live per-language p95 (T03), PSTN/SIP telephony (I02/T01).
6. **Upload still pending** (owner action, excluded from this fix pass by
   instruction): portal deadline 20 Dec 2026, 23:59 IST.
7. **History note:** internal boardroom/status docs were removed from HEAD
   and gitignored on 19 Dec (ticket X01) but remain in pre-19-Dec commits;
   only the UC2 redacted-internal-data path was purged from all history.
