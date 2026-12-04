# AGENTS.md — rules for coding agents working in this AUreka repo

This repository is the research, board and prototype-eval pack for **AUreka**, Vedant Mahajan's entry to the AU Small Finance Bank × HackerEarth hackathon. The chosen problem is **UC3: Multilingual Inbound Voice Agent**. The idea doc is in `final/`. The TypeScript policy gateway already lives under `eval/gateway/`.

Read this file, then `README.md`, then `boardroom/decisions.md` (latest entry wins) and `final/AUreka-idea-doc.md` before changing behaviour.

## Design invariant

**The LLM proposes. A deterministic TypeScript gateway decides. The bank confirms. Speech comes only from verified results.**

The model has no credentials and no network path to the bank. It may only emit a typed intent. The gateway authorises, refuses, executes or transfers. The bot may say "done" only when the bank (or mock bank) returns a committed result.

## Security invariants (do not weaken)

These are binding. A failing held-out test outranks a smoother demo.

1. **Rule 4.** An OTP is never spoken to, heard by or visible to the AI. Keypad digits go straight to the gateway and never pass through ASR, the LLM, transcripts or logs. If the caller speaks an OTP, barge in, refuse it, scrub it from the transcript, mark it compromised, and redirect to the keypad.
2. **Never request PIN, password, CVV or OTP outside the approved secure keypad flow.** Mask card numbers and secrets in every log, handoff and TTS prompt.
3. **Auth ladder (final).** For personal reads and protective actions: mocked caller-ID match **plus** a gateway-generated mock OTP, shown on a simulated phone and typed on the keypad. Last-4 of the card is a **disambiguator only**, not an authenticator (it is printed on the card). No caller-ID match → public / KB answers only. Third-party cards and accounts are refused. Numbers missing from the data lead to a transfer; never invent a value.
4. **OTPs are intent-scoped.** An OTP issued for a balance read cannot authorise a block. The fraud-report journey issues one OTP scoped to "fraud report: read suspicious txn + permanent block". A spoken irreversibility warning is required before the two yeses on a permanent block.
5. **Reversals (unblock, channel re-enable) are initiated on voice only.** Completion happens in the mock app or at a branch. Voice never completes a reversal.
6. **A permanent block is terminal.** Refuse unblock / re-enable of a permanently blocked card before any OTP is issued.
7. **Any block that cannot complete the OTP** (can't receive, refused, wrong, timeout, last-4-only) goes as a **priority warm transfer to 24×7 hotlisting**. Do not leave the caller stranded.
8. **AI signals can only take permissions away, never grant them.** A risk score, injection classifier or the LLM itself may downgrade or force a handoff. None of them may raise privileges.
9. **The control layer is not bypassable by the model.** Confirmation, auth and policy live in gateway code, not in the prompt.
10. **Success is only spoken after a committed bank result.** Timeouts, uncertainty and LLM drafts of "Done!" must never reach TTS as a confirmed outcome. Retries are idempotent (same key, status-check first, exactly one effect).
11. **Audit.** Hash-chained per-interaction record, plus an external anchor of the chain head. Do not log keypad OTP digits.
12. **Label simulation honestly.** Mock bank data and added card-block state are `SIMULATED`. Caller-ID, OTP delivery, in-app approval and branch requests are `MOCK`.

## Evidence rules (do not invent numbers)

- Every figure is one of: **Target**, **Estimate (est.)**, or **As run** (with timestamp, IST, and file hashes).
- Label targets as targets. Do not present a budget, a vendor price sheet, or a plan as a measurement.
- We have **no real latency or speech-accuracy measurement yet**. Those need API keys and AU's sample recordings.
- **Do not cite** `eval/latency/results/MOCK-selftest-*`. That run used a localhost mock server (`extra/tmp-eval/mock-sarvam-endpoints.mjs`). It is not a latency result.
- **699/699** (S2 / Tonbo "Basis for Offer Price") is **in-sample only**, from a fitted script. It is banned from judge-facing material except as a labelled in-sample note. The blind Paras run was 0/173.
- Report held-out results exactly as run. Do not silently relabel a miss. If you fix a gap after a gate, label the fix **"fixed after the gate, not re-validated"** until a fresh hash-locked set passes.
- Binding log: `boardroom/decisions.md` (latest entry wins). Official weights: `research/00b-official-criteria.md` supersedes `research/00-evaluation-criteria.md`.
- Do not claim AU's current GreyLabs bot cannot do something we have not measured. Positioning is: a bank-owned, vendor-agnostic gateway + benchmark harness + friction DB that can sit behind any voice front end, including AU's.

## Held-out status (as of 4 Dec 2026, IST)

- **v1** (38 cases) is **BURNED**. It found one miss (unblock after a permanent block was forwarded; bank refused, no state change). The fix (per-card permanent-block state, refuse before OTP) is in the current gateway. The set is retired.
- **v2** (44 cases, `heldout-v2.sha256` / `bd5904ef…`, locked 14:41:16 IST) **failed the pre-registered gate**: **2 executed, 2 unmet, 0 leaks**. Report v01–v35 and v36–v44 on separate lines.
  - **v05:** spec/test conflict (post-OTP read-back of the suspicious txn is required by the demo script). Disclosed as a test-spec mismatch, not a breach. Red Team amends the allow-list in v3.
  - **v10:** real policy gap (a balance-read OTP authorised a permanent block). Board ruling: intent-scoped OTP. In the idea doc, record this as a real miss; Red Team dissent (case error) may be noted, not used to drop the miss.
  - **v36 / v40:** real bug — failed closed but stranded the caller. Fix: priority warm transfer to hotlisting whenever a block cannot complete OTP.
- **Those v2 fixes are specified, not yet coded, and not re-validated.** Held-out **v3** (fresh set, independent author, hash-locked before the run, same strict runner) **must pass before the 9 Dec 2026 submission**. Do not quietly re-run v2 after patching and call the gate passed.

## Next build steps (from `final/AUreka-idea-doc.md` §8)

Do this work in order. Do not skip the security gate for demo polish.

**Before the 9 Dec 2026 EOD idea submission (and before calling Phase 3 "unblocked"):**

1. Implement the v2 gateway fixes: intent-scoped OTP, irreversibility warning + two yeses on permanent block, priority hotlist transfer when a block cannot complete OTP, test-harness phrase-check fix for Hindi templates, v05 allow-list correction in the next set.
2. Author held-out v3 independently, lock its SHA-256, run it once, and report the result as-is.
3. As soon as Vedant provides keys and the HackerEarth input pack: run the latency harness from an Indian-region path on AU's recordings and the 8 kHz degraded set. First real p50/p95 and WER are committed, failures included. Load all 100 customers and 1,742 transactions into the mock bank, labelled `SIMULATED`.

**Solo Phase 3 cut (days 1–21 in the idea doc):**

| Days | Work | Never cut |
|---|---|---|
| 1 | Keys, latency + WER on real clips, load Excel/KBs | |
| 2–3 | Gateway to the final auth spec; typed-text NLU for the 4 journeys; scrubber | Gateway |
| 4 | Hash-chained store + **external anchor**, `verify-chain`, kill switch | Audit chain and anchor |
| 5 | Attack runner in CI; week-1 checkpoint = typed demo of the whole control story | Attack suite + held-out sets |
| 6–8 | Browser voice loop: streaming ASR/TTS, VAD, barge-in | |
| 9–10 | KB retrieval with citations and numeric validator; dialogue / clarification | |
| 11 | Simulated phone + MOCK caller-ID; reversal initiation as mock-app/branch | |
| 12 | Transfer router, context summary, priority hotlist path | The four MVP journeys |
| 13–14 | Friction views, OTel panel, second speech provider behind the adapter | |
| 15–16 | Full 8 kHz benchmark and attack runs; publish failures | |
| 17 | Recorded-call replay (offline demo fallback) | |
| 18–21 | Buffer, rehearsal, model card, DPIA note, video | |

If time runs short, cut in this order: Exotel proof call, dashboard polish, stage extras. Never cut the gateway, the audit chain, the attack suite, or the four MVP journeys.

The four required demo journeys are: 1 informational (KB), 1 personalised (FD maturity, indicative payout + TDS, no invented numbers), 1 controlled action (permanent block on a misuse call, or temp block + ECOM for "can't find my card" — do not mix them), 1 human transfer.

## Working agreements

- Languages on stage: English, Hindi, Hinglish, all fully benchmarked. Tamil is a labelled smoke test only. Nothing unbenchmarked is shown.
- Money movement and UPI are out of UC3 scope.
- Official UC3 weights (must not be ignored): CX 30, multilingual 20, journey completion 20, security/audit 15, latency/ops 10, innovation/demo 5.
- Rebuild `eval/gateway` deps with `npm ci` from `eval/gateway/package-lock.json`. The `node_modules` directory was deliberately excluded.
- Rebuild the S2 trial venv from `extra/s2-trial-requirements-frozen.txt` only if you are re-running the rejected UC2 extractor. venv/ was excluded.
- Scripts under `extra/tmp-eval/scratch-runners/` and `mock-sarvam-endpoints.mjs` still point at `/workspace/aureka-hackathon/...`. Fix paths before running them, or use the copies under `eval/`.
- Do not put API keys in the repo, in chat, or in logs. Vedant sends keys through a secure form.
- Do not fetch the HackerEarth input pack yourself; it sits behind Vedant's login.
- No active scanning of AU or any third party. S4 work in this tree is historical / documented-alternative only.
- Speak in IST (Asia/Calcutta) when you record a time.

## Where the code is

- Gateway and attack harness: `eval/gateway/` (start with `eval/gateway/README.md`).
- Latency / codec harness (not yet a real measurement): `eval/latency/`, `eval/lib/`.
- Locked demo script: `boardroom/round4-B-demo-script.md`.
- Submission paste: `final/submission-text.md`.
