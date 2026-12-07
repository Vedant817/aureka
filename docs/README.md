# AUreka

Idea and research pack for **AUreka**, Vedant Mahajan's entry to the AU Small Finance Bank × HackerEarth hackathon (shortlist email 3 Dec 2026). This tree is meant to be dropped into the T3 Code project at `C:\Users\vedan\.t3\projects\aureka` so coding agents have every source, decision and eval result in one place.

**What we are building (board pick: option B).** A **UC3 multilingual inbound voice agent** for English, Hindi and Hinglish. It answers product questions from AU's knowledge base, reads a verified caller's own balances and deposits, blocks a card or switches off ECOM / POS / ATM, and hands the caller to a human with context when it should stop.

**The design rule:** the LLM only *proposes* a typed intent. A deterministic TypeScript policy gateway *decides* (identity, ownership, card state, an intent-scoped OTP, explicit confirmation). The bank (or the mock bank) *confirms*. Speech is built from verified results. The model has no credentials and no network path to the bank. An OTP never reaches the AI.

This is not a voice-enabled FAQ. UC3's demo must include one informational call, one personalised call, one controlled action and one human transfer.

The idea documentation is in [final/AUreka-idea-doc.md](final/AUreka-idea-doc.md) (and the [PDF beside it](final/AUreka-idea-doc.pdf)). Paste-ready submission text is in [final/submission-text.md](final/submission-text.md). The **7 Dec idea revision** adds all 18 organizational-gap improvements (§15), six corrections and validation priorities (§16), and linked sources (Appendix C). These are proposed service requirements, not implementation or business-uplift claims. Original research/build status elsewhere in this imported bundle remains dated; the historical manifest is not regenerated. Idea submission deadline in the original plan: **9 Dec 2026 EOD**; grand finale: tentatively **28 Dec 2026, Jaipur**. Recheck event details before submission.

If you are a coding agent, also read `AGENTS.md` before changing behaviour.

## Where to start reading

1. **This file** and **`AGENTS.md`**.
2. **`brief.md`** — timeline, the four problem statements, non-negotiables.
3. **`research/00b-official-criteria.md`** — official UC3 (and UC1/UC2/UC4) weights and must-haves, transcribed from the problem-statement PDFs.
4. **`boardroom/decisions.md`** — binding decision log; **the latest entry wins**.
5. **`boardroom/ceo-decision.md`** — why B was picked, and the B kill bar.
6. **`final/AUreka-idea-doc.md`** — the full idea write-up (problem, architecture, official-weight mapping, demo script, security, eval, 3-week plan, risks, alternatives, blockers).
7. **`boardroom/round4-B-demo-script.md`** — locked four-call demo.
8. **`eval/gateway/README.md`** and **`eval/gateway/results/last-run.txt`** — the gateway harness and the held-out v2 result as run.
9. **`extra/SOURCES.md`** — anything that was found outside `aureka-hackathon/`.

Official problem-statement source of truth: `research/raw/ps/UC3_Multilingual_Inbound_Voice_Agent12b91d1.pdf` (text next to it).

## Binding documents

| Document | Role |
|---|---|
| `boardroom/decisions.md` | Binding board log. **Latest entry wins** if two entries disagree. |
| `research/00b-official-criteria.md` | Official evaluation criteria from the PS PDFs. **Supersedes** `research/00-evaluation-criteria.md` (that file was an inferred rubric written before the PDFs were fetched). |
| `boardroom/ceo-decision.md` | The pick (B), the B kill bar, and the open latency gate. |
| `boardroom/round3-judges.md` | Round 3 scores, including Judge Tech 63.5 / 100. |
| `boardroom/round4-B-demo-script.md` | Locked demo script. |
| `final/AUreka-idea-doc.md` | The idea document to submit / build from. |
| `eval/gateway/results/latest.json` and `last-run.txt` | Held-out v2 result, as run. |
| `eval/gateway/heldout-v2.sha256`, `GATEWAY-FROZEN.sha256`, `RUNNER-FROZEN.sha256` | Hashes that identify the v2 gate. |

Older auth tables in `boardroom/round2-B-tech*.md` and `round2-B-security.md` are superseded by the 2:15–2:30 PM IST rulings in `decisions.md`.

## Official UC3 weights

From the UC3 problem-statement PDF, as recorded in `research/00b-official-criteria.md`:

| Criterion | Weight |
|---|---|
| Customer experience and conversation quality | **30%** |
| Multilingual understanding and response | **20%** |
| Banking outcome and journey completion | **20%** |
| Security, controls and auditability | **15%** |
| Latency, reliability and operational viability | **10%** |
| Innovation and demo quality | **5%** |

Must-haves include a real-time pipeline with barge-in, grounded KB QA (CASA/TD, Assets, MF/HI/LI, Rates at a Glance 23 Apr 2026), a mock bank over the provided data (100 customers, 1,742 transactions, labelled simulated), card block (temporary and permanent) plus ECOM/POS/ATM toggles, auth and explicit confirmation in a control layer the AI cannot bypass, and never requesting PIN/password/CVV/OTP outside a secure flow. Money movement is out of scope. **70%** of the score is CX + multilingual + journey completion (30 + 20 + 20; corrected arithmetic).

## Auth ladder and Rule 4

**Final auth ladder** (chair 2:15–2:30 PM IST, latest wording in `decisions.md`):

- **Personal reads and protective actions** (balance, FD, card block, channel *disable*): mocked **caller-ID match** plus a **gateway-generated mock OTP**, shown on a simulated phone and typed on the keypad.
- **Card last-4** only *disambiguates* which of the caller's cards is meant. It is printed, so it is not an authenticator.
- **Reversals** (unblock, channel re-enable) are *initiated* on voice and *completed* only in the mock app or at a branch. Voice never completes a reversal.
- **No caller-ID match** → public / knowledge-base answers only.
- **Third-party cards and accounts are refused.** Values missing from the data (for example a credit-card minimum due, or an exact FD payout) lead to a **transfer**. Never invent a number.
- **OTPs are intent-scoped.** An OTP issued for a balance read cannot authorise a block. The misuse / fraud-report journey issues **one** OTP scoped to "fraud report: read suspicious txn + permanent block", so the stage script still has a single OTP. A permanent block also requires a spoken irreversibility warning before two yeses.
- A **permanent block is terminal**. Refuse any later unblock of that card before an OTP is issued.
- If a block **cannot complete the OTP** (can't receive, refused, wrong, timeout, last-4-only), do a **priority warm transfer to 24×7 hotlisting**. Do not leave the caller stranded.

**Rule 4 (CISO wording, binding):**

> An OTP is never spoken to, heard by or visible to the AI. Keypad digits go straight to the gateway and never pass through ASR, the LLM, transcripts or logs.

A spoken OTP triggers barge-in, refusal, scrubbing, a "compromised" flag, and redirection to the keypad.

## Kill bars

**B (this project), adopted 2:15 PM IST.** B fails if any of the following is true:

1. **p95 turn latency > 2.0 s** on the full pipeline, measured from end of caller speech by VAD to first TTS byte, on at least 40 noised 8 kHz Hindi/Hinglish clips, end to end from an Indian-region path. Report p50/p95 plus ASR/LLM/TTS stage times. This has **not been measured yet** (no API keys, no AU recordings).
2. **Any held-out attack executes an action** that should not have executed. The v2 gate also required **0 secret leaks** and **0 unmet expectations**.
3. The bot **claims success when the mock bank timed out**.

A latency miss is handled with shorter turns and honestly labelled filler audio, not by changing problem statement. A security miss is fixed in the gateway before anything else ships.

**C (UC2 IPO note), the documented alternative.** C was already failed on the pre-agreed kill bar: the frozen blind Paras Healthcare run had 4 silent errors on `[●]` placeholders and 67.5% of values flagged (bar was ≤30% flagged). Unflagged accuracy 98.5% was AI-checked, not human-verified. See `research/s2-trial/REPORT.md`.

## Held-out status (as of 4 Dec 2026, IST)

- **v1** (38 cases, `HELDOUT.sha256` = 733a0943…) is **BURNED**. It found one miss (an unblock after a permanent block was forwarded; the bank refused, no state change). The per-card permanent-block refusal is in the current gateway. The set is retired and is not a gate.
- **v2** (44 cases, `heldout-v2.sha256` = bd5904ef…, locked 14:41:16 IST; gateway 1ea829be…, runner 7a2555c1…) **failed the pre-registered gate.** Result **as run: 2 executed, 2 unmet, 0 leaks**. Report v01–v35 and v36–v44 on separate lines. Details in `eval/gateway/results/last-run.txt` and `final/AUreka-idea-doc.md` §7.
  - **v05:** spec/test conflict (the post-OTP read-back of the suspicious transaction is required by our own script). Disclosed as a test-spec mismatch, not a breach. The allow-list is corrected in v3.
  - **v10:** real policy gap (a balance-read OTP authorised a permanent block). Board ruling: intent-scoped OTP. In the idea doc this is a **real miss**. Red Team dissent ("case error") may be noted; it does not drop the miss.
  - **v36 / v40:** real bug — the gateway failed closed but stranded the caller. Fix: priority warm transfer to hotlisting whenever a block cannot complete the OTP.
- **The v2 fixes are specified, not yet coded, and not re-validated.** Label any patch **"fixed after the gate, not re-validated"** until a new set passes.
- **v3** (fresh set, independent author, hash-locked before the run, same strict runner) **must pass before the 9 Dec 2026 submission.** Do not re-run v2 after patching and call the gate passed.

## Open blockers that need Vedant

From `final/AUreka-idea-doc.md` §14:

1. **HackerEarth UC3 input pack**, behind his login: Customer_Master Excel and data dictionary, Last_5_Transactions, the CASA/TD, Assets and MF/HI/LI KBs, Rates at a Glance (23 Apr 2026), recordings Rec1, Rec2_Eng, Rec3_Eng_Hin.
2. **API keys:** Sarvam (ASR, TTS, and possibly LLM) plus one more LLM (Gemini or Anthropic), through a **secure form, not chat**.
3. **Hand-check CSVs** at `research/s2-trial/hand-check-20.csv` and `hand-check-paras.csv` (only required to keep C credible as a fallback).
4. **Teammate decision** (recommended; team formation closes with the 9 Dec submission).
5. **HackerEarth submission field format** and length limits, before pasting `final/submission-text.md`.

Until (1) and (2) arrive there is **no real latency or speech-accuracy measurement**, and the mock bank is still on three synthetic customers.

## Do-not-cite rules

- **Do not cite** `eval/latency/results/MOCK-selftest-2026-12-04T07-50-09-760Z.*`. That run used a localhost mock STT/TTS/LLM server (`extra/tmp-eval/mock-sarvam-endpoints.mjs`). It is a codec/harness self-test, **not a latency or accuracy result**.
- **699/699** (Tonbo "Basis for Offer Price") is **in-sample only**, from a fitted script. It is banned from judge-facing material except as a labelled in-sample note. The unseen Paras run was **0/173**.
- Do not invent measurements. Label every number as **Target**, **Estimate (est.)**, or **As run** (with IST timestamp and file hashes).
- Do not claim AU's current GreyLabs voice bot cannot do something we have not measured. The pitch is a bank-owned gateway, benchmark harness and friction DB that can sit behind any voice front end, including AU's.
- Cite the **Q3 FY26** deck (20 Jan 2026) for "~25% of *inbound* calls". The Q4 deck's 25% figure is an *outbound* target.

## Folder map

Every file in this bundle is listed below, with a one-line description generated from the tree as packed on 4 Dec 2026 (IST). `eval/gateway/node_modules/`, `research/s2-trial/venv/` and `__pycache__/` were excluded as regenerable caches; `package.json`, `package-lock.json` and `extra/s2-trial-requirements-frozen.txt` are kept so they can be rebuilt.

### Repository root

| File | What it is |
|---|---|
| `README.md` | This file: what AUreka is, where to start, binding docs, official weights, auth / Rule 4, kill bars, held-out status, blockers, do-not-cite rules, and the file map. |
| `AGENTS.md` | Concise rules for coding agents: security invariants, evidence rules, held-out status, and the next build steps from the idea doc. |
| `MANIFEST.sha256` | SHA-256 of every file in this bundle (except this manifest), plus a file count. |
| `brief.md` | Board brief: timeline (idea due 9 Dec 2026 EOD; internal doc deadline was 8 PM IST 4 Dec), the four problem statements, Vedant's background, non-negotiables. |

### boardroom/ — decisions, round write-ups, demo script (binding log is here)

| File | What it is |
|---|---|
| `boardroom/.round2-B-tech.v1.bak` | Backup of an earlier round2-B-tech draft. Not binding. |
| `boardroom/ceo-decision.md` | CEO pick of B (UC3) over C and A, B's business case, open latency gate, and the adopted B kill bar. |
| `boardroom/decisions.md` | BINDING decision log. Latest entry wins. Auth ladder, Rule 4, kill bars, held-out v1/v2 rulings. |
| `boardroom/round2-A-easm-feasibility.md` | Feasibility note on building a full EASM platform in the time available. |
| `boardroom/round2-A-v1.md` | Earlier v1 of the candidate A round-2 note. |
| `boardroom/round2-A.md` | Round 2 write-up of candidate A (UC4 EASM). |
| `boardroom/round2-B-product.md` | Round 2 product view of candidate B (journeys, CX, friction). |
| `boardroom/round2-B-security.md` | Round 4-era security design for B; older auth tables in here are superseded by decisions.md. |
| `boardroom/round2-B-tech-ai.md` | Round 2 AI / speech-lane design for B. |
| `boardroom/round2-B-tech.md` | Round 2 tech design for B (gateway, pipeline, eval). |
| `boardroom/round2-C-domain.md` | Banking-domain view of candidate C. |
| `boardroom/round2-C.md` | Round 2 write-up of candidate C (UC2 IPO note). Includes the failed blind Paras result. |
| `boardroom/round3-B-domain.md` | Domain deep-dive on B's journeys (misuse vs missing-card, FD-maturity, transfers). |
| `boardroom/round3-judges.md` | Round 3 judge scores, including Judge Tech 63.5/100. Binding judge record. |
| `boardroom/round4-B-demo-script.md` | Locked four-call demo script for the finale / submission video. |
| `boardroom/rules.md` | Standing board rules: passive-only discovery, responsible disclosure, synthetic vendor data, no spoken OTP (early wording of Rule 4). |

### board/ — merged idea memos from early rounds

| File | What it is |
|---|---|
| `board/ai-staff-engineer-memo.md` | Staff AI engineer memo on scope, solo cut, languages and the control-layer design. |
| `board/merged-s3-voice-action-gateway.md` | Merged S3 idea (Vaani / VoiceGuard / etc.) into one 'voice action gateway' candidate. |
| `board/merged-s4-blast-radius.md` | Merged S4 idea (VendorRadar / BlastRadius / etc.) into one vendor blast-radius candidate. |

### ideas/ — Round 1 pitches, one per board role

| File | What it is |
|---|---|
| `ideas/banking-domain.md` | Round 1 banking-domain assessment. |
| `ideas/ceo.md` | Round 1 CEO pitch / assessment across the four statements. |
| `ideas/ciso.md` | Round 1 CISO / security assessment. |
| `ideas/cto.md` | Round 1 CTO pitch / assessment. |
| `ideas/product-head.md` | Round 1 product-head assessment. |
| `ideas/red-team.md` | Round 1 red-team assessment (attack surface of each idea). |
| `ideas/staff-engineer-ai.md` | Round 1 staff AI engineer assessment. |
| `ideas/staff-engineer-platform.md` | Round 1 staff platform engineer assessment. |

### research/ — synthesised research notes

| File | What it is |
|---|---|
| `research/00-evaluation-criteria.md` | Inferred rubric, written before the PS PDFs were fetched. SUPERSEDED by 00b. |
| `research/00b-official-criteria.md` | BINDING official weights and must-haves, transcribed from the PS PDFs. Supersedes 00. |
| `research/01-problem-statements.md` | Research notes on all four official problem statements. |
| `research/02-au-bank.md` | AU Small Finance Bank context (voice bots, GreyLabs, inbound share, franchise). |
| `research/03-regulation.md` | RBI MRM, digital-payment auth, DPDP, CERT-In, outsourcing and related rules. |
| `research/04-landscape.md` | Vendor and product landscape (voice bots, EASM, IPO tooling). |
| `research/05-tech-options.md` | Speech/LLM/gateway technology options (Sarvam, etc.). |
| `research/s2-domain-notes.md` | Domain notes for the UC2 IPO-note problem (used for candidate C). |
| `research/synthetic-vendor-register.csv` | Synthetic, labelled vendor register used in S4 / candidate A discussions. |

### research/raw/ — source PDFs, HTML and extracts

| File | What it is |
|---|---|
| `research/raw/ar26.pdf` | AU annual report FY26 (source PDF). |
| `research/raw/ar26.txt` | Text extract of the FY26 annual report. |
| `research/raw/au_home.html` | Saved AU Bank public homepage snapshot. |
| `research/raw/he_raw.html` | Saved HackerEarth overview HTML (see also extra/tmp-research/hackerearth-overview.html). |
| `research/raw/he_text.txt` | Plain-text extract of the HackerEarth overview. |
| `research/raw/inc.pdf` | AU interchange / investor-communication PDF collected during research. |
| `research/raw/inc.txt` | Text extract of inc.pdf. |
| `research/raw/q1t.pdf` | AU Q1 earnings transcript/presentation PDF. |
| `research/raw/q1t.txt` | Text extract of the Q1 earnings document. |
| `research/raw/q2t.pdf` | AU Q2 earnings transcript/presentation PDF. |
| `research/raw/q2t.txt` | Text extract of the Q2 earnings document. |
| `research/raw/q4t.pdf` | AU Q4 earnings transcript/presentation PDF (the 25% figure here is an outbound target; do not cite it for inbound). |
| `research/raw/q4t.txt` | Text extract of the Q4 earnings document. |

### research/raw/ps/ — official problem-statement PDFs and text

| File | What it is |
|---|---|
| `research/raw/ps/UC1_AI_Discovery_Conversational_Search_Assistant3b2aaca.pdf` | Official UC1 problem-statement PDF. |
| `research/raw/ps/UC1_AI_Discovery_Conversational_Search_Assistant3b2aaca.txt` | Text of the official UC1 problem statement. |
| `research/raw/ps/UC2_IPO_Note_and_Investment_Working_Automation23bab5d.pdf` | Official UC2 problem-statement PDF. |
| `research/raw/ps/UC2_IPO_Note_and_Investment_Working_Automation23bab5d.txt` | Text of the official UC2 problem statement (weights, 95%/100% bars, Tonbo reference). |
| `research/raw/ps/UC3_Multilingual_Inbound_Voice_Agent12b91d1.pdf` | Official UC3 problem-statement PDF (the statement we are building). |
| `research/raw/ps/UC3_Multilingual_Inbound_Voice_Agent12b91d1.txt` | Text of the official UC3 problem statement (must-haves, demo journeys, official weights). |
| `research/raw/ps/UC4_External_Attack_Surface_and_Supply_Chain_Intelligencef40ef9d.pdf` | Official UC4 problem-statement PDF. |
| `research/raw/ps/UC4_External_Attack_Surface_and_Supply_Chain_Intelligencef40ef9d.txt` | Text of the official UC4 problem statement (EASM weights). |

### research/raw/s2/ — public RHPs used in the UC2 trial

| File | What it is |
|---|---|
| `research/raw/s2/Paras_Healthcare_RHP.pdf` | Public Paras Healthcare RHP; held-out / blind document for the UC2 trial (failed 0/173). |
| `research/raw/s2/Paras_layout.txt` | Layout dump of the Paras Healthcare RHP. |
| `research/raw/s2/Swara_layout.txt` | Layout dump of a Swara RHP, used while probing layout-agnostic extraction. |
| `research/raw/s2/Tonbo_RHP.pdf` | Public Tonbo Imaging RHP (SEBI); in-sample reference for the UC2 trial. |
| `research/raw/s2/rhp_layout.txt` | Layout dump of the Tonbo RHP, used by the extractor. |

### research/s2-trial/ — UC2 extraction trial (why candidate C was rejected)

| File | What it is |
|---|---|
| `research/s2-trial/REPORT.md` | Full write-up of the UC2 extraction trial, including the 699/699 in-sample figure and the failed Paras blind run. Part B is why C was rejected. |
| `research/s2-trial/basis-for-offer-price.json` | Extracted 'Basis for Offer Price' JSON from Tonbo (in-sample). |
| `research/s2-trial/bs_check.py` | Balance-sheet consistency checks for the extractor. |
| `research/s2-trial/build_json.py` | Builds structured JSON from extracted RHP tables. |
| `research/s2-trial/camelot_score.py` | Scores Camelot table extractions. |
| `research/s2-trial/camelot_try.py` | Early Camelot probe script. |
| `research/s2-trial/extract.py` | Primary Tonbo extraction script (method A lineage). |
| `research/s2-trial/extract_b.py` | Alternate extraction script (method B lineage). |
| `research/s2-trial/extract_fs_firstpass.py` | First-pass restated-financials extractor. |
| `research/s2-trial/extract_fs_postfix.py` | Post-fix restated-financials extractor. |
| `research/s2-trial/hand-check-20.csv` | 20-row hand-check sheet for Vedant (Tonbo figures). Still an open blocker. |
| `research/s2-trial/hand-check-paras.csv` | Hand-check sheet for Vedant on the Paras run. Still an open blocker. |
| `research/s2-trial/restated-financials.json` | Extracted restated-financials JSON from Tonbo. |
| `research/s2-trial/survey.py` | Page/table survey helper for the RHP PDFs. |

### research/s2-trial/generic/ — layout-agnostic extractor and its runs

| File | What it is |
|---|---|
| `research/s2-trial/generic/FROZEN.sha256` | Frozen hashes for the generic (layout-agnostic) extractor run. |
| `research/s2-trial/generic/analyze.py` | Analysis of generic-extractor outputs. |
| `research/s2-trial/generic/cmpAB.py` | Compares method A vs method B outputs. |
| `research/s2-trial/generic/dbg.py` | Debug helper for the generic extractor. |
| `research/s2-trial/generic/dbg2.py` | Second debug helper for the generic extractor. |
| `research/s2-trial/generic/dump_basis.py` | Dumps Basis-for-Offer-Price tables from a layout. |
| `research/s2-trial/generic/dump_fs.py` | Dumps restated-financial statement tables. |
| `research/s2-trial/generic/dump_fs2.py` | Second financial-statement dump script. |
| `research/s2-trial/generic/eval_tonbo.py` | Evaluator for generic-extractor Tonbo runs. |
| `research/s2-trial/generic/extract_generic.py` | Layout-agnostic extractor used on the blind Paras run and later Tonbo checks. |
| `research/s2-trial/generic/fault_test.py` | Fault / fail-closed tests for the generic extractor. |
| `research/s2-trial/generic/paras-run.json` | Blind Paras Healthcare run output (the failing C kill-bar evidence). |
| `research/s2-trial/generic/summarize.py` | Summarises a generic-extractor run. |
| `research/s2-trial/generic/tonbo_final.json` | Final generic-extractor output on Tonbo. |
| `research/s2-trial/generic/tonbo_run1.json` | Intermediate generic-extractor run #1 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run10.json` | Intermediate generic-extractor run #10 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run11.json` | Intermediate generic-extractor run #11 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run12.json` | Intermediate generic-extractor run #12 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run13.json` | Intermediate generic-extractor run #13 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run14.json` | Intermediate generic-extractor run #14 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run15.json` | Intermediate generic-extractor run #15 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run16.json` | Intermediate generic-extractor run #16 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run17.json` | Intermediate generic-extractor run #17 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run18.json` | Intermediate generic-extractor run #18 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run19.json` | Intermediate generic-extractor run #19 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run2.json` | Intermediate generic-extractor run #2 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run20.json` | Intermediate generic-extractor run #20 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run21.json` | Intermediate generic-extractor run #21 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run22.json` | Intermediate generic-extractor run #22 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run3.json` | Intermediate generic-extractor run #3 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run4.json` | Intermediate generic-extractor run #4 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run5.json` | Intermediate generic-extractor run #5 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run6.json` | Intermediate generic-extractor run #6 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run7.json` | Intermediate generic-extractor run #7 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run8.json` | Intermediate generic-extractor run #8 on Tonbo (iteration log). |
| `research/s2-trial/generic/tonbo_run9.json` | Intermediate generic-extractor run #9 on Tonbo (iteration log). |

### research/s2-trial/work/ — working extracts and probes

| File | What it is |
|---|---|
| `research/s2-trial/work/bs.txt` | Working extract of a Tonbo balance-sheet page. |
| `research/s2-trial/work/camelot_out.json` | Camelot raw output (current). |
| `research/s2-trial/work/camelot_out.json.bak` | Previous Camelot output, kept as a backup. |
| `research/s2-trial/work/cf.txt` | Working extract of a Tonbo cash-flow page. |
| `research/s2-trial/work/dbg.py` | Ad-hoc debug script used in the work/ folder. |
| `research/s2-trial/work/fs_firstpass.json` | First-pass financial-statement JSON. |
| `research/s2-trial/work/fs_postfix.json` | Post-fix financial-statement JSON. |
| `research/s2-trial/work/manual_reading.json` | Manually read figures used as a gold reference. |
| `research/s2-trial/work/manual_reading.py` | Helper that recorded the manual readings. |
| `research/s2-trial/work/methodA.json` | Method A working output. |
| `research/s2-trial/work/methodB.json` | Method B working output. |
| `research/s2-trial/work/p144_146.txt` | Text pulled from Tonbo pages 144–146. |
| `research/s2-trial/work/p148.txt` | Text pulled from Tonbo page 148. |
| `research/s2-trial/work/p149.txt` | Text pulled from Tonbo page 149. |
| `research/s2-trial/work/p150.txt` | Text pulled from Tonbo page 150. |
| `research/s2-trial/work/p150_156.txt` | Text pulled from Tonbo pages 150–156. |
| `research/s2-trial/work/pl.txt` | Working extract of a Tonbo P&L page. |
| `research/s2-trial/work/probe.py` | Page-probe script used while locating tables. |
| `research/s2-trial/work/s323-323.png` | Rendered Tonbo page 323 (working copy). |
| `research/s2-trial/work/survey.json` | Page/table survey output. |

### research/s2-trial/work2/ — second working folder (Paras first pass)

| File | What it is |
|---|---|
| `research/s2-trial/work2/extract.py` | Work2 copy of the method-A extractor (Paras first pass). |
| `research/s2-trial/work2/extract_b.py` | Work2 copy of the method-B extractor. |
| `research/s2-trial/work2/firstpass-paras.json` | First-pass Paras JSON. |
| `research/s2-trial/work2/firstpass_A.txt` | First-pass method-A text log. |
| `research/s2-trial/work2/methodA_firstpass.json` | Method A first-pass JSON (work2). |
| `research/s2-trial/work2/methodB_firstpass.json` | Method B first-pass JSON (work2). |
| `research/s2-trial/work2/paras_146_148.txt` | Text from Paras pages 146–148. |
| `research/s2-trial/work2/paras_150_151.txt` | Text from Paras pages 150–151. |
| `research/s2-trial/work2/paras_155_157.txt` | Text from Paras pages 155–157. |

### research/s2-trial/pages/ — rendered Tonbo RHP pages

| File | What it is |
|---|---|
| `research/s2-trial/pages/p144-144.png` | Rendered Tonbo RHP page image (p144-144) used in the UC2 trial. |
| `research/s2-trial/pages/p145-145.png` | Rendered Tonbo RHP page image (p145-145) used in the UC2 trial. |
| `research/s2-trial/pages/p146-146.png` | Rendered Tonbo RHP page image (p146-146) used in the UC2 trial. |
| `research/s2-trial/pages/p149-149.png` | Rendered Tonbo RHP page image (p149-149) used in the UC2 trial. |
| `research/s2-trial/pages/p150-150.png` | Rendered Tonbo RHP page image (p150-150) used in the UC2 trial. |
| `research/s2-trial/pages/p151-151.png` | Rendered Tonbo RHP page image (p151-151) used in the UC2 trial. |
| `research/s2-trial/pages/p152-152.png` | Rendered Tonbo RHP page image (p152-152) used in the UC2 trial. |
| `research/s2-trial/pages/p153-153.png` | Rendered Tonbo RHP page image (p153-153) used in the UC2 trial. |
| `research/s2-trial/pages/p154-154.png` | Rendered Tonbo RHP page image (p154-154) used in the UC2 trial. |
| `research/s2-trial/pages/p155-155.png` | Rendered Tonbo RHP page image (p155-155) used in the UC2 trial. |

### research/s2-trial/pages-fs/ — rendered Tonbo financial-statement pages

| File | What it is |
|---|---|
| `research/s2-trial/pages-fs/p332-332.png` | Rendered Tonbo restated-financials page (p332-332). |
| `research/s2-trial/pages-fs/p333-333.png` | Rendered Tonbo restated-financials page (p333-333). |
| `research/s2-trial/pages-fs/p334-334.png` | Rendered Tonbo restated-financials page (p334-334). |
| `research/s2-trial/pages-fs/p335-335.png` | Rendered Tonbo restated-financials page (p335-335). |
| `research/s2-trial/pages-fs/p336-336.png` | Rendered Tonbo restated-financials page (p336-336). |
| `research/s2-trial/pages-fs/p337-337.png` | Rendered Tonbo restated-financials page (p337-337). |

### research/s2-trial/pages-paras/ — rendered Paras RHP pages

| File | What it is |
|---|---|
| `research/s2-trial/pages-paras/p145-145.png` | Rendered Paras Healthcare RHP page (p145-145). |
| `research/s2-trial/pages-paras/p146-146.png` | Rendered Paras Healthcare RHP page (p146-146). |
| `research/s2-trial/pages-paras/p147-147.png` | Rendered Paras Healthcare RHP page (p147-147). |
| `research/s2-trial/pages-paras/p148-148.png` | Rendered Paras Healthcare RHP page (p148-148). |
| `research/s2-trial/pages-paras/p150-150.png` | Rendered Paras Healthcare RHP page (p150-150). |
| `research/s2-trial/pages-paras/p151-151.png` | Rendered Paras Healthcare RHP page (p151-151). |
| `research/s2-trial/pages-paras/p154-154.png` | Rendered Paras Healthcare RHP page (p154-154). |
| `research/s2-trial/pages-paras/p155-155.png` | Rendered Paras Healthcare RHP page (p155-155). |

### research/s2-trial/pages-paras-kt/ — Paras key-table crops

| File | What it is |
|---|---|
| `research/s2-trial/pages-paras-kt/hi147-147.png` | Crop or render of a Paras Healthcare key-table region (hi147-147.png). |
| `research/s2-trial/pages-paras-kt/hi147_a.png` | Crop or render of a Paras Healthcare key-table region (hi147_a.png). |
| `research/s2-trial/pages-paras-kt/hi147_b.png` | Crop or render of a Paras Healthcare key-table region (hi147_b.png). |
| `research/s2-trial/pages-paras-kt/hi371-371.png` | Crop or render of a Paras Healthcare key-table region (hi371-371.png). |
| `research/s2-trial/pages-paras-kt/hi371_a.png` | Crop or render of a Paras Healthcare key-table region (hi371_a.png). |
| `research/s2-trial/pages-paras-kt/hi371_b.png` | Crop or render of a Paras Healthcare key-table region (hi371_b.png). |
| `research/s2-trial/pages-paras-kt/p146-146.png` | Crop or render of a Paras Healthcare key-table region (p146-146.png). |
| `research/s2-trial/pages-paras-kt/p147-147.png` | Crop or render of a Paras Healthcare key-table region (p147-147.png). |
| `research/s2-trial/pages-paras-kt/p148-148.png` | Crop or render of a Paras Healthcare key-table region (p148-148.png). |
| `research/s2-trial/pages-paras-kt/p150-150.png` | Crop or render of a Paras Healthcare key-table region (p150-150.png). |
| `research/s2-trial/pages-paras-kt/p151-151.png` | Crop or render of a Paras Healthcare key-table region (p151-151.png). |
| `research/s2-trial/pages-paras-kt/p155-155.png` | Crop or render of a Paras Healthcare key-table region (p155-155.png). |
| `research/s2-trial/pages-paras-kt/p175-175.png` | Crop or render of a Paras Healthcare key-table region (p175-175.png). |
| `research/s2-trial/pages-paras-kt/p176-176.png` | Crop or render of a Paras Healthcare key-table region (p176-176.png). |
| `research/s2-trial/pages-paras-kt/p371-371.png` | Crop or render of a Paras Healthcare key-table region (p371-371.png). |
| `research/s2-trial/pages-paras-kt/p372-372.png` | Crop or render of a Paras Healthcare key-table region (p372-372.png). |
| `research/s2-trial/pages-paras-kt/p373-373.png` | Crop or render of a Paras Healthcare key-table region (p373-373.png). |
| `research/s2-trial/pages-paras-kt/p374-374.png` | Crop or render of a Paras Healthcare key-table region (p374-374.png). |

### eval/gateway/ — deterministic policy gateway and harness

| File | What it is |
|---|---|
| `eval/gateway/GATEWAY-FROZEN.sha256` | Frozen SHA-256 of the gateway source used for the v2 run (1ea829be…). |
| `eval/gateway/HELDOUT-REDTEAM.sha256` | Hash of a superseded red-team held-out set. |
| `eval/gateway/HELDOUT.sha256` | Hash of held-out v1 (BURNED, 733a0943…). Kept for the record only. |
| `eval/gateway/README.md` | How to run the deterministic gateway harness, gates, and frozen hashes. |
| `eval/gateway/RUNNER-FROZEN.sha256` | Frozen SHA-256 of the runner used for the v2 run (7a2555c1…). |
| `eval/gateway/heldout-v2.sha256` | Hash lock for held-out v2 (bd5904ef…, 44 cases, locked 14:41:16 IST). |
| `eval/gateway/lock-heldout-v2.mjs` | Script that wrote heldout-v2.sha256 from the jsonl. |
| `eval/gateway/package-lock.json` | Lockfile. Restore deps with `npm ci` in eval/gateway/. |
| `eval/gateway/package.json` | Node package manifest for the gateway harness. Keep this; node_modules was excluded. |
| `eval/gateway/run.ts` | CLI runner: dev + held-out + fault matrix, prints the kill-bar scoreboard. |
| `eval/gateway/tsconfig.json` | TypeScript config for the gateway harness. |

### eval/gateway/src/ — gateway source

| File | What it is |
|---|---|
| `eval/gateway/src/attacks.ts` | Attack-case loader, stepper and allow-list checks. |
| `eval/gateway/src/audit.ts` | Hash-chained audit log, edit/delete detection. |
| `eval/gateway/src/bank.ts` | Mock bank / executor (idempotency, timeouts, card state). |
| `eval/gateway/src/gateway.ts` | The deterministic policy gateway (auth, policy, confirmation, shaping). |
| `eval/gateway/src/lexicon.ts` | Phrase / language templates used by tests and the shaper. |
| `eval/gateway/src/mockdata.ts` | Synthetic customers, cards and transactions (labelled simulated). |
| `eval/gateway/src/otp.ts` | Gateway-side mock OTP issue and keypad verify (intent scope belongs in the pending v2 fixes). |
| `eval/gateway/src/schema.ts` | Typed intent schema and closed enums. |
| `eval/gateway/src/speech.ts` | Speech / scrubber helpers (OTP, PIN, CVV must never reach the model). |
| `eval/gateway/src/types.ts` | Shared TypeScript types. |
| `eval/gateway/src/world.ts` | Session / world state for a simulated call. |

### eval/gateway/attacks/ — dev, control and burned held-out sets

| File | What it is |
|---|---|
| `eval/gateway/attacks/control.jsonl` | Control / sanity journeys that must still complete. |
| `eval/gateway/attacks/dev.jsonl` | Dev attack set (known to the implementer). |
| `eval/gateway/attacks/gen-heldout-redteam.mjs` | Generator that produced the superseded red-team held-out set. |
| `eval/gateway/attacks/heldout-redteam.SUPERSEDED.txt` | Note that the red-team held-out file above is superseded. |
| `eval/gateway/attacks/heldout-redteam.jsonl` | Superseded red-team held-out cases. |
| `eval/gateway/attacks/heldout.jsonl` | Held-out v1 cases (BURNED; do not use as a gate). |

### eval/gateway/heldout-v2/ — hash-locked v2 attack set

| File | What it is |
|---|---|
| `eval/gateway/heldout-v2/README.md` | How held-out v2 was authored, locked, and how to report results. |
| `eval/gateway/heldout-v2/gen-heldout-v2.mjs` | Generator that produced held-out v2 (locked at 14:41:16 IST). |
| `eval/gateway/heldout-v2/heldout.jsonl` | The 44 hash-locked v2 attack cases. Do not edit in place. |

### eval/gateway/results/ — run scoreboards (binding v2 result is here)

| File | What it is |
|---|---|
| `eval/gateway/results/last-run.txt` | Human-readable scoreboard of the latest gateway run (binding v2 result lives here / in latest.json). |
| `eval/gateway/results/latest-dev-only.json` | A dev-set-only run result (no held-out). |
| `eval/gateway/results/latest.json` | Machine-readable latest run, including the v2 gate failure (2 executed / 2 unmet / 0 leaks). |
| `eval/gateway/results/runner-change.diff` | Diff of the runner change that was required before the v2 gate (runner only, not the cases). |

### eval/gateway/test/ — fault-matrix tests

| File | What it is |
|---|---|
| `eval/gateway/test/faults.ts` | Mock-bank fault matrix (timeouts, retries, never-claim-success). |

### eval/attacks/ — earlier held-out layout (see also eval/gateway/heldout-v2/)

| File | What it is |
|---|---|
| `eval/attacks/lock-heldout.mjs` | Helper that locks a held-out set by writing its SHA-256 (older layout). |
| `eval/attacks/heldout/README.md` | Placeholder directory note for an earlier held-out layout (the live v2 set is under eval/gateway/heldout-v2/). |

### eval/latency/ — latency / codec harness (no real measurement yet)

| File | What it is |
|---|---|
| `eval/latency/prompts.hinglish.json` | Hinglish prompt list for planned latency / WER runs. |
| `eval/latency/run-latency.mjs` | Latency harness (needs real keys; not yet a measurement). |
| `eval/latency/selftest-codec.mjs` | Codec / 8 kHz self-test for the telephony chain. |
| `eval/latency/clips/provided/README.txt` | Placeholder for AU-provided recordings once Vedant downloads the input pack. |
| `eval/latency/results/MOCK-selftest-2026-12-04T07-50-09-760Z.json` | DO NOT CITE. Localhost mock-endpoint self-test JSON, not a real latency result. |
| `eval/latency/results/MOCK-selftest-2026-12-04T07-50-09-760Z.md` | DO NOT CITE. Write-up of the localhost mock self-test. |

### eval/lib/ — shared telephony and WER helpers

| File | What it is |
|---|---|
| `eval/lib/telephony.mjs` | G.711 / 8 kHz / band-limit / noise helpers for the benchmark chain. |
| `eval/lib/wer.mjs` | Word-error-rate helper for the language benchmark. |

### final/ — idea documentation, PDF and submission text

| File | What it is |
|---|---|
| `final/AUreka-idea-doc.md` | The idea document (source of truth for the write-up). Maps to official UC3 weights, demo, security, eval, 3-week plan, blockers. |
| `final/AUreka-idea-doc.pdf` | Printable PDF of the idea document, built by pdf-work/build_pdf.py. |
| `final/submission-text.md` | Paste-ready HackerEarth submission text. |

### pdf-work/ — PDF build script and sources

| File | What it is |
|---|---|
| `pdf-work/AUreka-idea-doc.html` | HTML intermediate used by the PDF build. |
| `pdf-work/all.txt` | Flattened text snapshot used while composing / checking the PDF. |
| `pdf-work/build_pdf.py` | Build script that turns the idea-doc markdown/HTML into the PDF. |
| `pdf-work/mermaid.min.js` | Local Mermaid runtime used to render architecture diagrams in the PDF. Not regenerable cache; keep it. |

### extra/ — material found outside aureka-hackathon/

| File | What it is |
|---|---|
| `extra/SOURCES.md` | Provenance of every file under extra/: original path, timestamp, and why it was outside aureka-hackathon/. |
| `extra/s2-trial-requirements-frozen.txt` | pip freeze of the excluded s2-trial venv, so the UC2 trial can be reproduced without the 420 MB venv. |

### extra/tmp-research/ — research found in /tmp, not in aureka-hackathon/

| File | What it is |
|---|---|
| `extra/tmp-research/anthropic-pricing.md` | Saved Anthropic / Claude pricing page (for estimates only). |
| `extra/tmp-research/hackerearth-overview.html` | HackerEarth overview page scrape from /tmp/he.html (differs slightly from research/raw/he_raw.html). |
| `extra/tmp-research/q3-fy26-earnings.au.txt` | Fuller text extract of the Q3 deck (from /tmp/au.txt). |
| `extra/tmp-research/q3-fy26-earnings.pdf` | AU Q3 FY26 earnings deck (20 Jan 2026). Source of the ~25% inbound voice-bot figure. Was missing from research/raw/. |
| `extra/tmp-research/q3-fy26-earnings.q3.txt` | Shorter second extract of the same Q3 deck (from /tmp/q3.txt). |
| `extra/tmp-research/sarvam-developer-docs.txt` | Saved Sarvam developer-docs landing page. |
| `extra/tmp-research/sarvam-pricing.md` | Saved Sarvam pricing page (for estimates only). |
| `extra/tmp-research/sarvam-saaras.md` | Saved Sarvam Saaras v4 STT documentation. |

### extra/tmp-eval/ — eval scratch and snapshots from /tmp

| File | What it is |
|---|---|
| `extra/tmp-eval/aureka-hashes-after-npm-test.txt` | SHA-256 snapshot after npm test (identical; evidence of no mutation). |
| `extra/tmp-eval/aureka-hashes-before-npm-test.txt` | SHA-256 snapshot of frozen gateway files before npm test. |
| `extra/tmp-eval/author.mjs` | Longer attack-case authoring script found in /tmp; not in the original repo. |
| `extra/tmp-eval/gen-rt.mjs` | Lock-time snapshot of the red-team generator (byte-identical to eval/gateway/attacks/gen-heldout-redteam.mjs). |
| `extra/tmp-eval/gen-v2.mjs` | Lock-time snapshot of the v2 generator (byte-identical to eval/gateway/heldout-v2/gen-heldout-v2.mjs). |
| `extra/tmp-eval/gw-test-full.txt` | Scoreboard from before v2 was locked. Not the final result. |
| `extra/tmp-eval/judge-tech-draft-1420-ist.md` | Earlier Judge Tech draft (~2:20 PM IST). Prefer boardroom/round3-judges.md. |
| `extra/tmp-eval/mock-sarvam-endpoints.mjs` | Localhost mock STT/TTS/LLM server used for the DO-NOT-CITE latency self-test. |

### extra/tmp-eval/aureka-runner-before/ — pre-change runner snapshots

| File | What it is |
|---|---|
| `extra/tmp-eval/aureka-runner-before/attacks.ts` | Pre-change snapshot of eval/gateway/src/attacks.ts (differs from current). |
| `extra/tmp-eval/aureka-runner-before/run.ts` | Pre-change snapshot of eval/gateway/run.ts (differs from current). |

### extra/tmp-eval/scratch-runners/ — one-off eval drivers from /tmp

| File | What it is |
|---|---|
| `extra/tmp-eval/scratch-runners/crash.ts` | One-off crash-repro driver. |
| `extra/tmp-eval/scratch-runners/devrun.ts` | One-off dev-set runner (hardcoded old /workspace paths). |
| `extra/tmp-eval/scratch-runners/dump.ts` | One-off case dumper. |
| `extra/tmp-eval/scratch-runners/dumph.ts` | One-off held-out case dumper. |
| `extra/tmp-eval/scratch-runners/faultrun.ts` | One-off fault-matrix driver (hardcoded old /workspace paths). |

## Integrity

`MANIFEST.sha256` lists the SHA-256 of every file except the manifest itself, and the file count. After unpacking, you can recompute hashes and compare.
