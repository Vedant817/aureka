# Compliance audit: 19 Dec 2026 (materials vs build)

Scope: every organizer material now in the repo was checked against what was
built and shipped. Sources: UC3 problem statement PDF (`packs/uc3-bharat-voice`,
sha256 `9e9e9dbf…a6477`), the full organizer pack zip (28 files, every file
hash-matched against `docs/research/packs/` on 19 Dec), the EASM roadmap PDF
(sha256 `21e401c7…c4a07a`, already filed and re-verified identical), and the
AWS sandbox user manual (`packs/organizer/`). Repo visibility verified
2026-12-19 via GitHub API: **PRIVATE**.

## UC3 Tasks 1-6 vs build

| Task | Requirement (short) | Evidence in repo | Status |
|---|---|---|---|
| 1 Voice pipeline | Speech to text in English, Hindi, Hinglish, code-mixed; natural turn taking, barge-in, corrections, minimal delay | Browser mic + VAD + barge-in (`apps/web/src/audio/voicePipeline.ts`); cloud STT/TTS behind provider adapters (ElevenLabs, Sarvam live-proven 18 Dec); typed path always available | Implemented; human-speaker acceptance still pending (disclosed) |
| 2 Dialogue | Intent/entities from incomplete or corrected speech; clarify instead of guessing; fallback; every call ends with answer, completion or transfer | Deterministic proposer + gateway clarification, correction handling, coreference gates; degraded fallback to deterministic NLU | Implemented and test-covered |
| 3 KB answers | Grounded answers from provided KBs (CASA+TD, Assets, MF/HI/LI, rates sheet); no invented rates or charges; profile-dependent terms clarified | Grounded retriever with citations; exact-rate refusal when only synthetic placeholder is loaded; profile disclaimer on both answer paths (T09 fixed) | Implemented; official KB pack loaders ready, shipped DB uses labelled synthetic seed |
| 4 Mock bank | Secure mock interface over provided dummy data, clearly simulated; balances/FD/loans/cards/toggles/history; never claim success without verified outcome | `packages/bank` (SQLite mock, SYNTHETIC_SEED provenance in every payload), typed BankAdapter path, idempotent mutations, commit-gated speech | Implemented, labelled SIMULATED everywhere |
| 5 Auth and protection | Authenticate before personal disclosure or action; explicit confirmation; control layer the AI cannot bypass; never request PIN/password/CVV/OTP outside approved flow; masking, minimisation | Caller-line match plus scoped keypad OTP (simulated flow as the statement allows), gateway-only authority, OTP digits never reach ASR/LLM/transcripts/logs (leakage gate 0), masked numbers in UI/packets | Implemented; enforced by tests and leakage/secrets gates |
| 6 Escalation, audit, reporting (good to have) | Transfer with context summary; per-interaction record; reporting over unresolved/high-friction journeys | Masked warm-transfer packet (labelled SIMULATED/MOCK), hash-chained audit with signed anchor export, friction store + dashboard/readout scripts | Implemented at prototype grade |

Minimum demo journeys (1 informational, 1 personalised, 1 controlled action,
1 human transfer) are all in the v8 film and the deck journey branches.

## Inputs rule

The statement says use only approved mock or synthetic data and label
simulations. Current state: shipped data is the labelled synthetic seed
(100 customers, 1,742 transactions, provenance `SYNTHETIC_SEED` /
`SIMULATED` in API payloads). The organizer dummy workbook, KB docx files
and recordings now sit in `packs/uc3-bharat-voice/` as reference inputs;
loaders exist for the official workbook/KB, and no shipped claim depends on
unverified official data. Sample recordings were not used to claim ASR
acceptance (no WER is claimed anywhere; see backlog T04).

## AWS sandbox manual rules

- No secrets in git: `.env` is gitignored and untracked; secrets scan is
  green on the tracked tree (fake fixture literals inventoried with reasons).
  The one live Sarvam key used locally was never printed or committed.
- No real customer or bank data in the repo or sandbox: synthetic seed only.
- No AWS resources were created (hosting skipped per owner decision recorded
  in STATUS, 14 Dec); demo deployment runs on Vercel instead, labelled
  ephemeral in the README. Nothing to delete in AWS at cleanup.
- No load tests, scans, or mining-style activity was run against any system
  we do not own. The EASM roadmap was treated as a different problem
  statement (already eliminated in AUreka's own boardroom decision); no
  discovery, probing, or dark-web activity of any kind was performed.
- Cost discipline: local quota guards with hard ceilings on every provider;
  the single live Sarvam session spent 14 ledger calls (see
  `docs/evidence/sarvam-live.md`).

## Shipped artifacts (frozen, verify before upload)

- Submission zip: `submission/AUreka-prototype.zip`
  sha256 `f5a93e65ca6c583a6ac6d08643eaf9d953e09ec5f096e3e5d9a9f731adef541a` (rebuilt 19 Dec from organizer workbook + KB packs; provenance in SOURCE-MANIFEST.json `seed` field; clean-room verified)
- Demo film v8: `docs/final/AUreka-demo-final.mp4`
  sha256 `2b18868a0dfe9243a0873a3922654060e66d1371931121c50c8b4bd3b01cb56f`, 188.598 s, Cycle 40 review 9.3/10
- Deck: `docs/final/AUreka-submission-deck.pptx` (22 slides) + PDF + interactive HTML, validators green
- Live demo: https://aureka-rouge.vercel.app (`/ready` 200 verified 19 Dec)

## Risks that could look bad if unaddressed (all currently controlled)

1. **Repo visibility is the control.** The repo is PRIVATE. The packs
   directory contains organizer-supplied material, including the UC2
   redacted-internal-data folder and sample recordings. UPDATE 19 Dec 2026:
   the repo was made PUBLIC at owner instruction after the redacted folder
   was removed from HEAD and purged from all git history (filter-repo,
   both branches force-pushed; local backup bundle retained outside the
   repo). Remaining pack material is organizer participant material;
   the recordings were distributed to all participants for the hackathon.
2. **Deadline upload is still the owner's action.** Internal freeze was
   19 Dec; portal deadline 20 Dec 2026, 23:59 IST. The zip above is the
   upload candidate; the agent never submits (STATUS, BLOCKED(decision)).
3. **Legacy strict gates remain red by design** and are disclosed in README
   and STATUS, with numbers retained. Hiding them would be the violation;
   disclosing them is the compliance posture. Fresh locked set v76 passed
   12/12 on 17 Dec.
4. **No measured latency/WER claims exist** in submission materials; every
   figure is labelled target, estimate, or as-run with dates, per repo
   evidence rules.

## Verdict

Nothing in the supplied materials is unaddressed: UC3 Tasks 1-6 are
implemented or honestly pending human acceptance, inputs are used as
approved mock/synthetic data with simulation labels, the manual's conduct
rules (secrets, data, spend, no scans) are observed by construction and by
gates, and the roadmap problem was not pursued because it is a different
problem (already eliminated with reasons recorded). The two actions that
remain are human ones: keep the repo private, and upload before the deadline.
