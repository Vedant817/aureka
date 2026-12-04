# Round 2: Candidate C, IPO decision support (UC2), one-page brief

> **STATUS 2:08 PM IST: C failed the CEO's kill test and is now the DOCUMENTED ALTERNATIVE. B is the pick.**
> Blind run (generic heading-based parser built on Tonbo only, frozen with a recorded hash, run once unchanged on Paras Healthcare):
> (a) PASS: 264/268 unflagged values correct (98.5%), with the restated balance sheet at 185/185. This was checked by AI against page images, NOT human-verified; Vedant still has to confirm it in `research/s2-trial/hand-check-paras.csv`.
> (b) FAIL: 4 silent errors, all on [●] price-band placeholders (2 filed under the wrong period, 2 merged cells attached to one row). No real numbers were wrong.
> (c) FAIL: 67.5% of fields flagged (about 85-90% counting the KPI tables it didn't read), mostly multi-line cash-flow labels, peer-table period headers and an unmatched KPI heading.
> Disclosure: some Paras pages had been viewed earlier in the session, so the run wasn't perfectly blind. Verdict: the core works, but coverage is weeks away. Details: research/s2-trial/REPORT.md, Part B.

Owner: AUR Product Head, with inputs from AUR CTO (trial) and AUR Banking Domain (policy and desk practice). 4 Dec 2026, 1:45 PM IST.
Source of scope: research/raw/ps/UC2*.txt. CTO trial: research/s2-trial/REPORT.md. Domain notes: research/s2-domain-notes.md.

## Pitch line
"No silent errors." Every number is cited to a page and checked against the arithmetic. Every gap, conflict or OCR value is flagged for a human, and the system never makes the investment decision.

## User and problem
- **Primary user:** an analyst on AU's Debt Capital Markets (DCM) team. Today they read a 500+ page RHP by hand, gather anchor and market data, apply the Investment Policy and draft the Working and the IC note, usually in the few days between price band and issue close.
- **Decision maker:** the Investment Committee, who need to trust every number in the note.
- **Pain:** manual re-keying from long tables leads to transcription errors, untraceable figures and policy checks applied inconsistently, all under a hard IPO timetable.

## Realistic solo scope (4+ weeks after the trial result, see risk 1)
**Must ship (Tasks 1 to 5):**
1. Ingestion with document metadata and checksums. Timestamped NSE snapshots, no live scraping.
2. A **fail-closed, layout-agnostic** extractor. Every field carries unit, period, page and confidence, and the extractor runs identity checks (balance sheet sums, EPS traced from the P&L to Basis for Offer Price). No field is emitted without a status. Uncertain cells show the page image.
3. Source hierarchy and an exception report. A conflict is never resolved silently, and the reviewer's choice, reason and timestamp are recorded.
4. A deterministic calculation and policy engine with formula lineage, run on unrounded values. Seven checks, each reported as pass, fail, conditional or manual review:
   - Market cap computed at both ends of the price band. If ₹2,000 cr falls inside the band, the result is "conditional".
   - Profitability states which basis it used (restated consolidated or standalone) and keeps stub periods separate.
   - The rating comes from the provided Rating Rationale. The holding cap below 1% and the ₹50 cr industry limit come from the provided Capital Market Exposure summary (30 Sep 2026) plus the intended bid size as a user input. If either is missing, the result is "manual review" with headroom shown.
   - The 5% stop-loss is set as a post-listing trigger at 95% of acquisition price, not as a pass/fail gate.
   - Anything built on the OCR'd price band (offer price, P/E, market cap, issue size) is labelled "OCR, needs confirmation" until a human ticks it.
5. The IPO Working (Excel) and IC note draft (Word) from templates, labelling extracted facts, calculations and AI narrative separately. The IC note also covers fresh issue against offer for sale, anchor quality and lock-in expiry, pre-IPO allotments below offer price, and contingent liabilities against net worth.

**Minimal Task 6:** correct a value with a reason, approve, regenerate without overwriting the source, and export the audit log.
**Cut:** support for more than one live IPO in the UI, peer analysis beyond the RHP, polished dashboards and access-control tiers beyond basic masking.

## Score against UC2 official weights (honest estimate)
| Area | Weight | Our expected position |
|---|---|---|
| Extraction accuracy (target ≥95% of mandatory fields) | 20% | Medium. Numbers extract well, but table structure doesn't generalise yet (see risk 1). The bar is ≥95%, not 100%. |
| Numerical accuracy (100% of formula-driven calcs) | 20% | Strong. Deterministic and run on unrounded values, so it's achievable once inputs are confirmed. |
| Source traceability (100% of material facts cited) | 15% | Strong. Built in by design. |
| Policy compliance | 15% | Strong. All seven checks, with uncertainty flagged and banker-correct semantics. |
| Completeness (≥90% of sections) | 10% | Medium. Depends on the template work. |
| Productivity (≥60% time cut) | 10% | Unproven. We'd time one section drafted by hand against the tool and state it's a proxy. |
| Usability and audit | 10% | Medium. Minimal reviewer flow only. |
Roughly 60 to 75% if the extractor gets to ≥95% on an unseen RHP, and much lower if it doesn't.

## Top 3 risks
1. **The extractor doesn't generalise (now the top risk).** The 699/699 result on Tonbo's Basis for Offer Price was **in-sample**: tuned on those pages and checked by a model, not a person. Run unchanged on an unseen RHP (Paras Healthcare, 651 pages), it scored **0/173 and flagged none of the misses**. A generic parser read all 14 key restated-financial lines on Tonbo correctly and passed 33/33 identity checks, but flagged 315 of 407 fields as uncertain because period headers break across column splits. Fixing this needs a layout-agnostic, fail-closed extractor, which the CTO estimates at about one more week.
   *Open tests before we claim anything:* (a) the rebuilt extractor reaches ≥95% on an unseen RHP with every miss flagged; (b) Vedant hand-checks 20 values (research/s2-trial/hand-check-20.csv).
2. **OCR on the critical path.** The price-band ads and the 13-page policy are scans, and the offer price is [●] in the RHP. Mitigation: OCR values are always marked "needs confirmation", with a human tick required before any dependent metric is final.
3. **Breadth, plus inputs behind the login.** Six tasks and four outputs come to about 4+ weeks solo, or about 3 with one teammate. The anchor letter, policy extract, CME summary, rating rationale and sample Working and IC note sit behind HackerEarth, and Vedant has to download them himself. If the core inputs turn out to be mostly scans, C gets harder.

## Demo moment (3 min)
Load the Tonbo pack, and the Working fills in with every number clickable through to its page image. Then the exception report fires live on three things:
- the market cap is "conditional" because ₹2,000 cr falls inside the price band;
- the OCR'd offer price waits for a human tick before P/E and issue size go final;
- a deliberately injected conflict between the RHP and an exchange snapshot is held, not silently resolved.
The reviewer picks a value, types a reason, regenerates, and the audit log shows before, after, who and why. Close on the line "the system never decided; it made sure nothing was hidden."

## Verdict from Product
C has the best product shape on the board: a named user, a decision under time pressure, and ground truth to prove itself against. It's no longer clearly ahead of B after the unseen-RHP test. I'd call it **about even with B on risk**, and the judges should see that. C wins only if the fail-closed extractor passes test 1(a). If it doesn't by the time we document, B is the safer pick.
