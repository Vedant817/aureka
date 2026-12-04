# S2 feasibility trial: "Basis for Offer Price" extraction from the Tonbo Imaging RHP

Run: 4 Dec 2026, IST. Wall-clock about 10 minutes of work. Box tools only.
Verdict in one line: **this section extracts at 100% on this document, but that is one tuned section of a digital PDF. It is not yet evidence for "100% across all mandatory sections".**

## 1. Source used
- **Document:** Tonbo Imaging India Limited, **Red Herring Prospectus dated 10 Oct 2026**. This is the RHP, not the DRHP. It has 554 pages, which matches the problem statement.
- **Primary URL:** https://www.sebi.gov.in/sebi_data/attachdocs/oct-2026/1791778947564.pdf
- **Mirror URL:** https://tonboimaging.com/main/wp-content/uploads/2026/10/Red-Herring-Prospectus.pdf. It is the same size (8,372,803 bytes), so I treated it as identical but did not hash it separately.
- **Local copy:** `research/raw/s2/Tonbo_RHP.pdf`, SHA-256 `85e1fde8bb467bb48ef2ef63f771bee0992ab0f916e91a63c911a036ec6533bf`.
- **Producer:** Aspose.PDF. The text layer is native. There are no scanned pages in the RHP: 7 pages have fewer than 40 words (cover, blank pages, section dividers, org chart) and 37 pages carry images (charts, photos, signatures).
- **Not tested:** the anchor allocation file, the Investment Policy extract (scanned, 13 pages), the price-band ads (scanned), the rating rationale, and the sample IPO Working and IC Note. They are not in the workspace. Only the problem-statement PDFs are.

## 2. Section location
- "Basis for Offer Price" is on **pdf pages 143–156, printed pages 138–151** (printed = pdf − 5). The contents page gives 138.
- Tables extracted:

| Table | pdf page |
|---|---|
| EPS basic and diluted, with weights | 144 |
| P/E at floor and cap price | 144 |
| Peer P/E summary | 144–145, split across a page break |
| RoNW | 145 |
| NAV per share | 145 |
| Peer comparison (6 companies × 8 columns) | 146 |
| Own KPIs (22 KPIs × 4 periods) | 149 |
| Peer KPI comparison (22 KPIs × 6 companies × 4 periods) | 150–155 |

- Prose on pages 143–144 (qualitative factors) and the KPI definitions in notes were not extracted into numeric fields.

## 3. Tools tried
| Tool | Result |
|---|---|
| **A: `pdftotext -layout` (poppler) plus regex row parsers** | Works. Callable from Node via `child_process`. Needs per-table row and column logic. |
| **B: pdfplumber 0.11.11, word coordinates** (y-row grouping, x-column clustering) | Works. It is the equivalent of `pdfjs-dist` `getTextContent()` in TS, so it ports. |
| pdfplumber `extract_tables()` default | Unusable. Table borders are drawn as filled rectangles, not lines. It returned fragments such as 1×3 tables. |
| **camelot 2.2.0, stream** | Works well on clean tables: 88/88 on the own-KPI table and 48/48 on the peer-comparison table after picking the rows and columns. It still needs per-table post-processing. |
| camelot lattice | 0 tables found, because there are no ruling lines. |
| tabula-java | Not tried. There is no Java on the box. For a Java track, use PDFBox or tabula-java with the same coordinate logic. |

## 4. Accuracy
**Verification method.** I rendered pdf pages 144, 145, 146, 149, 150–155 with `pdftoppm` at 130 dpi. I read them and transcribed every value into `work/manual_reading.json`, written from the images and not from the extractor output. I then diffed that file against the extractor output.

**Verified sample: all 699 extracted numeric and status fields, not a sample.**

| Comparison | Result |
|---|---|
| Method A (pdftotext) vs image reading | **699 / 699 = 100.0%** |
| Method B (pdfplumber) vs image reading | 698 / 699 on the raw string. The one miss is a detached footnote star `(3.20) *` that B dropped. The parsed value is identical, so 699 / 699 on value. |
| Method A vs Method B | 698 / 699 agree on the raw string, 699 / 699 on value |
| camelot stream, own-KPI table | 88 / 88 |
| camelot stream, peer-comparison table | 48 / 48 |

Field mix: 425 numeric values, 257 `NA`, 8 `-` (nil), 7 `[●]` placeholders, 2 `Refer note`.

**Arithmetic self-checks.** These are 32 identities recomputed from the extracted numbers: weighted-average EPS and RoNW, peer P/E = close ÷ diluted EPS, the P/E high, low and average, revenue growth, gross and EBITDA margins, ROE = RoNW across two tables, and order-book splits. **29 of 32 pass.**
- The 3 failures are my assumption that Tactical + Platform + Others = Revenue from Operations. The RHP never claims that.
- The printed numbers are correct on the page. The residuals are ₹49.70 m (FY26), ₹46.98 m (FY25) and ₹451.81 m (FY24).
- This is the right behaviour for the product: raise a reviewer exception, never silently reconcile.

**Balance-sheet probe (pdf page 332, not part of the section).** Total Non-Current Assets and Total Current Assets equal the sum of their line items in all 4 columns (8/8). Identity checks like this are the cheapest way to catch extraction errors in the financial statements.

**Caveats you should hold me to:**
1. The reader of the images is an AI, not a human reviewer. Have a person spot-check about 20 values before anyone quotes "100%".
2. I wrote the parsers after reading these pages, so this is **accuracy after tuning on this exact section**, not a blind test. A blind test would run unseen sections with no tweaks.
3. Identical Tonbo structure will not carry to other IPOs. The template is generic, but the table parsers are not.

## 5. Failure types (all observed in this section)
1. **Tables split across pages, with context in a separate heading.**
   - The peer P/E summary has "Highest" on printed p.139 and "Lowest" and "Average" on p.140.
   - The peer-KPI tables restart on a new page with a repeated header, and the period ("As at and for the period ended …") sits in a heading line, sometimes mid-page after the previous period's rows.
   - A per-page parser attaches the wrong period or drops rows. The fix is a running period state across pages plus a row-count check.
2. **Decorated and non-numeric cells in numeric columns.**
   - 18 bracket negatives, such as `(130.37)` and `(36.21%)`.
   - 89 cells with a stray `%`. The same row mixes `37.71%` and `51.05`. FY24 peer rows have no `%` except one stray `100.99%`.
   - 9 footnote stars, sometimes detached, as in `(3.20) *`.
   - `NA`, `-`, and 7 `[●]` placeholders. `[●]` means "not yet determined", never zero.
   - `Refer note 1#` where the number (1,454 days) lives in a footnote below the table. Naive extraction either drops it or invents a value.
3. **Wrapped cells and row alignment.**
   - Values are vertically centred between two label lines (KPI rows 11, 12, 19), so line-based parsing misassigns them.
   - Peer names wrap over up to 5 lines.
   - Plain `pdftotext` without `-layout` and default pdfplumber tables both fail here.
4. **Mixed bases and semantic traps (not extraction errors, but they produce wrong numbers if ignored).**
   - Data Patterns is standalone and the rest are consolidated. BEL and Astra ROE and ROCE are standalone.
   - On the balance sheet the FY24 column is standalone while the others are consolidated.
   - FY24 basic EPS is 62.61 against diluted 13.63, as printed.
   - Category revenue splits do not sum to total revenue.
5. **Number formats.**
   - 7 cells use Indian grouping, such as `2,76,101.10` and `7,38,820.00`. Stripping commas works. No lakh or crore conversion is needed in this section because the units are ₹ million.
   - "crore" appears 33 times and "lakh" 19 times elsewhere in the RHP, so unit normalisation is needed for other sections.
6. **Scanned pages:** none in the RHP. OCR is needed only for the policy extract and the price-band ads, which I don't have.

**Two content findings that matter for the product:**
- **The RHP has no price.** The offer price, P/E at floor and cap, and post-offer NAV are all `[●]`. Tonbo's own P/E is `NA`. Those must come from the price-band ad (scanned) or a time-stamped NSE snapshot, and the exceptions report should say so.
- **This is an offer for sale only.** Fresh Issue is "Not applicable" and Tonbo receives no proceeds. "Objects of the issue" will mostly be N/A, which the output must show without breaking.

## 6. Effort to make this robust across all mandatory sections (3 weeks, solo, TS or Java)
This is my estimate, not something I measured.

| Block | Estimate | Notes |
|---|---|---|
| Ingestion, page/word-coordinate layer (pdfjs-dist or PDFBox), page-image and citation store | 2–3 days | Lets the reviewer see the page crop. |
| Generic table engine: cross-page continuation, period/context state, footnote linking, `[●]`/NA/bracket parsing, row-count and identity validators | 3–4 days | This is the hard core. Method B plus validation is the pattern. |
| Mandatory-field extractors: issuer and issue details, capital structure, restated financials (BS, P&L, CF), ratios, valuation (done here), risk and objects | 4–5 days | Financial statements are the same style as this section. Prose fields need an LLM with citations. |
| OCR (policy extract, price-band ads, snapshots) | 1.5–2 days | Tesseract plus manual-review flags. This is the least known part. |
| Calc and policy engine, 7 checks plus limits, exception report | 2–3 days | Deterministic and easy to test once inputs are structured. |
| Excel and Word templating, IC note, sample-output matching | 2–3 days | Sample templates not seen. |
| Reviewer workflow, versioning, audit export | 2 days | Good-to-have, but 10% usability marks. |
| Hardening against unseen RHP variants, SME IPO template | 2 days | |

Roughly 18–23 working days for a solo builder, so 3 weeks is tight. It fits only if the reviewer UI and OCR are cut to minimum and the extraction engine starts from this prototype.

## 7. Blunt verdict
- Deterministic extraction with page citations is clearly feasible for the digital-text tables in this RHP. The hardest section hit 699/699, and 29/32 arithmetic cross-checks pass, with the other 3 flagged as source residuals. The 100%-numeric claim is credible for formula-driven calculations *if* every input has a citation and goes through the validators.
- What was not shown: the financial statements and capital structure were only probed (balance-sheet sums, 8/8), the scanned inputs are untested, and none of the other input files are in the workspace.
- "100% extraction accuracy" is a promise to avoid. Promise "no silent errors": every value cited, identity-checked, and flagged for review when it is not.
- S2 is buildable solo, but the risk is breadth (6 tasks, 4 outputs, OCR, templates, reviewer workflow), not table extraction. Before ruling S2 in, see the input package (anchor file, templates, sample outputs, policy scan). A blind run on the financial statements section would make a stronger test.

## 8. Files
- `basis-for-offer-price.json`: 699 fields (value, raw text, unit, period, pdf and printed page, method, agreement, verification) plus the arithmetic checks and the not-extractable list.
- `extract.py` (method A), `extract_b.py` (method B), `build_json.py`, `camelot_try.py`, `camelot_score.py`, `bs_check.py`, `survey.py`.
- `work/manual_reading.json` (my independent image transcription), `work/methodA.json`, `work/methodB.json`.
- `pages/*.png` (rendered pages used for verification).
- `venv/` is a local Python virtualenv with pdfplumber and camelot. Safe to delete and rebuild.


---

# Follow-up (4 Dec 2026, IST): first-pass on a second RHP, no code changes

Hard stop was moved to 2:20 PM IST. This was done first. The restated-financials blind run on Tonbo was started earlier (section located at pdf pages 332–337) but was not completed in the time remaining.

## Second document
- **Paras Healthcare Limited, Red Herring Prospectus dated 14 October 2026.** Mainboard offer (Regulation 6(2)). 651 pages.
- **URL:** https://www.sebi.gov.in/sebi_data/attachdocs/oct-2026/1792057816601.PDF
- **Local copy:** `research/raw/s2/Paras_Healthcare_RHP.pdf`, SHA-256 `e0a3187fe18d1c12f88f29170291972714cf15be7946e8a7f4a7d8c914570e74`.
- **Producer:** Microsoft Word for Microsoft 365. Native text, not a scan.
- **Basis for Offer Price:** pdf pages 145–175+, printed 140–170+.
- A Swara Baby Products RHP (26 Nov 2026, also from SEBI) was also fetched and confirmed to have a native-text Basis for Offer Price (starting pdf page 173). I did not use it for the extractor run, because its page numbers are even further from Tonbo's. The Swara PDF was not kept; only a leftover layout text may remain.

## What "zero code changes" means
I copied `extract.py` and `extract_b.py` and changed **only the PDF path**. Page numbers (144–155), the offset of 5, the six Tonbo peers, the 22 Tonbo KPIs, and all regexes were left as they were.

## First-pass result
**0 fields extracted. Match rate 0%.** Both methods crashed before writing an output file.

| Method | Result | Why |
|---|---|---|
| A (`pdftotext -layout`) | `AssertionError: 0` | It expected 6 peer-comparison rows on pdf page 146. In Paras, page 146 is the end of the qualitative section plus the *start* of the EPS table. 0 rows matched. |
| B (pdfplumber words) | `IndexError` in `cluster()` | It looked for the EPS table on pdf page 144. That page is intentionally blank in this RHP, so there were no value cells to cluster. |

Nothing was written to the JSON, so there were **0 wrong values emitted** and **0 values flagged as uncertain**. The extractor has no "uncertain" gate that holds a field back for review. The hard assert only failed closed by crashing.

I then read the rendered pages (pdftoppm) and counted the valuation tables that correspond to the Tonbo trial:

| Table | Paras location | Fields (approx.) |
|---|---|---|
| EPS (5 periods + weighted average × 3 columns) | pdf 146–147 (split across a page break) | 18 |
| P/E at floor and cap | pdf 147 | 2 visible `[●]*`; the diluted-EPS row looks merged or blank |
| Industry peer P/E high / low / average | pdf 147 | 3 (116.41, 42.92, 67.81) |
| RoNW (5 periods + weighted average × 2) | pdf 147 | 12 |
| NAV | pdf 148 | 4 (44.06 as at 30 June 2026, plus 3 `[●]` placeholders) |
| Peer comparison, 11 companies × 12 columns, plus 2 peer-average cells | pdf 150–151 | 134 |
| **Core valuation total** | | **~173** |
| Own and peer KPIs | from pdf 155 | not fully counted; all missed |

**First-pass accuracy: 0 / 173 (0%) on the core valuation tables, and every KPI missed.** Of those 173 misses, **0 were flagged as uncertain and 173 were silent** (never extracted, no review flag).

## Why it broke, even though the section looks similar
These are the same failure types I listed for Tonbo, now showing up as a generalization failure rather than a near-miss:

1. **Hardcoded pages and split tables.** Tonbo's EPS table sits on pdf page 144. Paras puts the yearly EPS rows at the bottom of 146 and the weighted average on 147. A parser that is pinned to Tonbo's page numbers never sees the table. The same split-table problem I flagged in the Tonbo trial is exactly what happens here.
2. **Template drift.** Paras has an extra period (June 30, 2025), a longer weighted-average label ("for the above three Fiscals"), NA and en-dash weights, 11 listed hospital peers rather than 6 defence names, and extra columns (enterprise value, EV/EBITDA, net worth). The own-KPI table is hospital operating metrics (beds, occupancy, ARPOB) over 5 periods, not Tonbo's 22 KPIs.
3. **Wrapped and merged cells.** Apollo and Manipal enterprise values wrap mid-number (`1,228,529.3` + `9`). The diluted P/E-at-band row appears to share a cell with the row above. Indian grouping appears again (`2,52,285.00`).

I did **not** retune the parser after this first pass. A page-number remap alone would not be enough, for the reasons above.

## Hand-check sample
`research/s2-trial/hand-check-20.csv` has 40 rows: 20 from Tonbo (seeded random sample, seed `20261204`, stratified across the eight tables) and 20 from Paras (valuation fields I picked from the rendered pages, because the extractor produced no values to sample). The `human_value` column is blank for a person to fill in.

For the Tonbo rows, `extracted_value` is the first-trial raw text (already image-verified in the section above). For the Paras rows, `extracted_value` is `NOT_EXTRACTED`.

## What this does to the S2 verdict
The Tonbo result (699/699 after tuning on that section) still stands, but it was **accuracy after tuning on one document**. On the next 2026 mainboard RHP, the same extractor produced **0 fields and two crashes**. That is the more honest number for "can we hit ~100% across IPOs in 3 weeks". The work is a generic table engine with page discovery, cross-page continuation, and an uncertainty flag that holds misses for review — not a Tonbo-specific script. 100% first-pass extraction on an unseen RHP is not realistic. "No silent errors" is still the right promise: first-pass will miss, and those misses have to be flagged, not crashed or skipped.

Supporting notes: `work2/firstpass-paras.json`, `work2/firstpass_A.txt`, rendered pages in `pages-paras/`.


---

# Follow-up (4 Dec 2026, IST): restated financials, first pass

This was the second task. I started it after the Paras first-pass write-up, with the 2:20 PM IST hard stop still ahead. Page ranges were taken from the section titles only. I had looked at pdf page 332 once in the earlier Tonbo trial (a balance-sheet sum probe), but the first-pass parser below was a new generic trailing-token script, not that probe reused.

## Location
Restated Consolidated Financial Information, amounts in ₹ million except EPS (₹ per share). FY24 is a **standalone** column; the other three columns are consolidated.

| Statement | pdf pages | printed pages |
|---|---|---|
| Assets and liabilities | 332–333 | 327–328 |
| Profit and loss | 334–335 | 329–330 |
| Cash flows | 336–337 | 331–332 |

## First-pass extraction
Generic parser: `pdftotext -layout`, take trailing numeric tokens, optionally strip a leading notes number. No per-row templates.

- **425 fields emitted.** 18 of those are signature/date footer junk. **407 real fields.**
- **315 of the 407 real fields flagged uncertain. 92 unflagged.**
- The uncertainty was almost entirely period-header failure: the balance sheet parsed **0** dates (years sit on a line under "June 30," / "March 31,"), and the cash-flow header parsed only two dates, out of order. Every BS and CF field was flagged. The P&L header had complete dates on one line, so those periods came out right.
- **Value accuracy on 14 image-verified key lines (all the major totals, revenue, PBT, PAT, basic EPS, diluted EPS): 14/14.** I rendered the six pages with pdftoppm and read them.
- So first-pass is close on the *numbers* and weak on *period assignment and labels*.

**Silent issues (values went through, or labels were wrong, without a useful flag):**
- P&L wrapped labels were unflagged: "extraordinary items and tax" held the correct PBT-before-exceptional numbers; "Foreign Operations" held the exchange-difference numbers.
- Two "Other Financial Assets" rows (non-current and current) share a name.
- Cash-flow capex wraps: the PPE purchase amounts sit on the next line; the intangible + CWIP line was stored under the truncated label "work in progress".
- 18 footer fields were ingested as amounts.

**Flagged misses, not silent:** period mapping on the BS and CF; an OCI tax line with only 3 of 4 amounts; column-count flags on some wraps.

I am not quoting a single "first-pass %" that pretends period, label and value are the same thing. If the score is "the number is the one on the page", the key lines are 14/14 and most clean single-line items match. If the score is "number + correct period + full label, no junk", we are well short of 100%, mainly because periods are missing on two of the three statements.

## Post-fix (separate, not first-pass)
I ran a still-generic second pass: join two-line dates, skip obvious footers, merge a label-only line with the following values. Wrapped labels improved (Other Equity, both trade-payable lines, PBT before exceptional items, PPE purchases, intangible+CWIP, net change in cash). Period repair **did not work** on the balance sheet or the cash flow, because the years are a row of four numbers under a row of month labels, not "June 30, 2026" split across two lines. Footer noise remains (printed page numbers, DIN numbers, a 0.00 check row, and a `#REF!` leftover under closing cash that is in the PDF text layer). I am **not** quoting a higher headline accuracy for the post-fix.

## Identity checks (image-verified printed figures, not the parser's period labels)
**33 of 33 passed** at a 0.015 tolerance. **29 were exact. 4 differed by ₹0.01** (rounding on the face of the statements):

- PBT − (current + MAT + deferred tax) = PAT: exact for FY25 and FY24; **₹0.01 off** for the June 2026 stub (−177.36 vs printed −177.37) and for FY26 (508.81 vs printed 508.80).
- Opening cash + net change = closing cash: exact for FY25 and FY24; **₹0.01 off** for the stub (287.73 vs 287.74) and for FY26 (386.33 vs 386.32).
- Total assets = equity + liabilities: 4/4 exact.
- Equity + liabilities total = assets: 4/4 exact.
- NCA + CA = assets, and NCL + CL = liabilities: 8/8 exact.
- Revenue + other income = total income: 4/4 exact.
- Operating + investing + financing cash flow = net change in cash: 4/4 exact.
- Current-liability line items sum to the printed CL total for 30 June 2026: exact.

These 0.01 gaps are in the source arithmetic, not extraction errors. A production engine should flag them as rounding exceptions, not "fix" them.

## Diluted EPS trace, latest full year
**8.88, and the two statements agree.**

- Restated P&L, **pdf page 335 / printed 330**: "Diluted Earnings per share of Face Value of Rs. 2 each", year ended 31 March 2026, **8.88**. PAT for that year is 508.80 on pdf page 334 / printed 329.
- Basis for Offer Price, **pdf page 144 / printed 139**: Diluted EPS, 31 March 2026, **8.88**. The same 8.88 is in the peer-comparison table on pdf page 146 / printed 141.
- The Basis notes say the EPS figures are adjusted for bonus issue, share split and share buyback, and are auditor-certified. I did not recompute 8.88 from PAT ÷ shares in this spike (share counts are in the notes, not on the face of the P&L). The first-pass P&L parser captured 8.88 with the correct period.

## Top failure types on this section
1. **Period headers split by column**, not by a single wrapped date. Years on one line, "June 30," / "March 31," on the line above. A date regex that works on the P&L fails on the BS and CF.
2. **Wrapped labels**, including values that sit on the next line (PPE purchases) and labels that finish on the next line (Other Equity, trade payables, PBT, OCI).
3. **Shared labels, mixed bases, and source artifacts.** Two "Other Financial Assets" rows; FY24 standalone vs consolidated; a `#REF!` row and a 0.00 check row in the text layer; footer dates and DINs parsed as numbers.

## How far off 100%
On this one RHP, after seeing the pages, the *numbers* on the face of the three statements are extractable to a very high rate, and the identity checks nearly close (the gaps are ₹0.01 rounding). We are **not** at 100% for a complete extracted field (value + period + full label + no junk). The first-pass period mapping failed on two of three statements, and that would have been a silent disaster if we had not flagged "header count ≠ 4 columns". Combined with the Paras result (0 fields, two crashes, 0 uncertain flags on an unseen RHP), the honest position is: **citation-backed extraction is feasible, 100% first-pass on an unseen document is not, and the product has to fail closed with an uncertainty flag.**

Outputs: `research/s2-trial/restated-financials.json`, `extract_fs_firstpass.py`, `extract_fs_postfix.py`, rendered pages in `pages-fs/`.

---

# Kill test: generic, fail-closed extractor (Statement 2) — Part A, written BEFORE the Paras run

Test brief (from Vedant, 4 Dec 2026, hard stop 6:30 PM IST): build one generic extractor on Tonbo only, freeze it, run it once, unchanged, on the Paras Healthcare RHP, and measure it against the CEO's pass bar: **(a) ≥95% of unflagged values correct, (b) zero silent errors, (c) ≤30% of fields flagged.**

## What was built
`research/s2-trial/generic/extract_generic.py` (≈1,590 lines, Python; needs `pdftotext` from poppler and `pdfplumber`). Usage: `venv/bin/python extract_generic.py <rhp.pdf> <out.json>`.

- **Finds tables by SEBI-mandated headings and standard line names**, not page numbers, peer counts or row counts. Basis for Offer Price section = a page whose first lines are "BASIS FOR OFFER PRICE" (fallback: the mandated sub-headings), ending at the next section heading. Basis tables are classified by their own headers/labels: EPS (Basic/Diluted + Weight), P/E at floor/cap price, peer P/E summary (Highest/Lowest/Average), RoNW (+ Weight), NAV, peer comparison (Face value, Closing price, P/E, EPS, RoNW, NAV), KPIs (own and peer), recent share transactions. Restated statements = every run of pages that starts with a "Statement of Assets and Liabilities / Profit and Loss / Cash Flows" title and holds numeric rows (all runs after the Basis section are extracted, e.g. consolidated and standalone).
- **Period-header mapping fixed**: header lines are collected above the first data row, split into fragments, and assigned to numeric columns by horizontal overlap; if that fails, header "stacks" to the right of the label zone are matched left-to-right to the still-unlabelled columns. Years on a separate line ("June 30," above "2026"), shared headers ("Consolidated"), "Notes No." columns, `FY 2025-26` (= year ended 31 Mar 2026), `31-Mar-26`, `31.03.2026`, `Fiscal 2026` are handled. One real bug found and fixed on the way: my first date parser read `FY 2025-26` as March 2025.
- **Fail-closed gate.** A field is UNFLAGGED only if all of these hold: it parses cleanly (no stray text, bad comma grouping, wrapped digits); period and label are resolved; row assembly was unambiguous (no wrapped-label join, vertical split, orphan-value merge, incomplete row, non-unique column header); it is not a duplicate key; a second, independent text source (pdfplumber word boxes re-laid out, run through the same pipeline) reproduces the same value, row and column; and every identity check that applies passes. Statement fields are flagged unless at least one identity check actually verified them, and a whole statement is flagged if its principal identity could not be verified.
- **Identity checks implemented:** subtotal/total stacks on every statement; assets = equity + liabilities (and total equity & liabilities); income − expenses = PBT; PBT − tax = PAT; PAT + OCI = total comprehensive income; CF operating + investing + financing = net change; opening cash + net change = closing cash; closing cash(t−1) = opening cash(t); CF profit before tax = P&L PBT; **EPS ties from P&L to Basis**; EPS and RoNW weighted-average recomputation; peer P/E = closing price ÷ diluted EPS; peer P/E summary (high/low/average) = function of the peer column; issuer row in the peer table ties to the Basis EPS/RoNW/NAV and the P&L revenue; own-KPI table ties to the "Our Company" column of the peer-KPI tables; KPI revenue/PAT tie to the P&L; revenue-growth recompute. Tolerance = half a unit of the printed decimals × (terms + 1), so the ₹0.01 source rounding gaps pass and bigger gaps fail.
- **Never crashes the run; missing = flagged.** Each stage is in try/except; a missing table becomes a `not_found` record (flagged); numeric blocks in the Basis section that match no mandated type are listed in `skipped_tables`; summary-section copies of statements are listed as skipped. Tested on a 12-page front-matter PDF (11 flagged "not found", no crash) and a corrupt PDF (no crash).
- **Recent share transactions** (primary / secondary / WACA) are multi-line, text-heavy tables. This extractor does not parse their layout; every numeric token in that region is still emitted, **flagged** ("unsupported_text_heavy_table"), so the table is counted and not silently skipped.

## Development discipline
- Developed against **Tonbo only** (`Tonbo_RHP.pdf`, sha256 `85e1fde8…6533bf`). No Paras page was opened, rendered or read during this build; `Paras_layout.txt` was not opened.
- **Disclosure — the Paras test is not fully blind.** Earlier in this same session (the zero-change follow-up, ~1:30 PM IST) I opened and rendered Paras pages 145–148, 150, 151, 154, 155 (Basis for Offer Price) to score the old Tonbo extractor. I know roughly what the Basis tables look like and that the old extractor crashed on them. I have not seen the Paras restated statements, and the new code does not use any Paras-specific number, page or peer. Treat the result as "developed on one document, tested on a second one I had partly seen before".
- Dev metrics on Tonbo (not a pass/fail test — I iterated against it): 1,131 fields; 91 flagged (8.0%); 1,040 unflagged, of which 562 carry at least one identity/cross-table check and 478 (mostly peer/own KPI cells) are parse + second-method-agreement only. Against the 425 numeric Basis values I had transcribed from page images in the first trial, 421 unflagged numeric values matched (value, page, period, label overlap), 0 wrong; the other 4 numeric ones were flagged (wrapped KPI cells). These 425 values were used during development, so this is a regression check, not an accuracy measurement. Restated BS/P&L/CF: 0 unflagged values without an identity check; all 6 identity families close (0.01 rounding gaps pass).
- Fault injection on Tonbo text: a 0.10 change in a BS total, P&L revenue, CF subtotal, EPS, RoNW or a peer P/E is caught and flagged (5–64 fields flagged per injected fault). **Not caught by the extractor's own A-path:** a 0.01 change to a BS line (inside the rounding tolerance) and a changed KPI value with no identity (the second text source would catch these in the full run, since only A was corrupted in the test). This is a stated limit.

## Known limits going into the Paras run
1. 478 of Tonbo's 1,040 unflagged values have no arithmetic identity behind them, only parse cleanliness plus agreement between two text extractions of the same PDF. A wrong row/column association that both extractions reproduce would be silent.
2. Native-text PDFs only. Scanned pages or text-as-image would come out as `not_found`.
3. Transactions tables: flagged, not parsed.
4. Fiscal years are assumed to end on 31 March.

## FROZEN
- File: `research/s2-trial/generic/extract_generic.py` (read-only, `chmod 444`)
- **sha256: `bb76ac67e4c7d6bf0c6d65471661caf40982ae4d747745269cc7bbc4199efd21`**
- Frozen at 2026-12-04 14:03 IST (box clock), before any Paras access in this task. Hash also in `generic/FROZEN.sha256`; every output JSON carries `meta.extractor_sha256`.
- The Paras run will be executed exactly once with this file: `venv/bin/python extract_generic.py ../../raw/s2/Paras_Healthcare_RHP.pdf paras-run.json`.

---

# Kill test: generic extractor on Paras Healthcare RHP — Part B, results (Statement 2)

Run time: 2026-12-04 afternoon IST. Frozen extractor sha256 `bb76ac67e4c7d6bf0c6d65471661caf40982ae4d747745269cc7bbc4199efd21` (re-checked identical after the run). Run exactly once, unchanged: `generic/paras-run.json` (chmod 444). Paras PDF sha256 starts e0a3187f…570e74 (651 pages).

**Important: the verification below is an AI reading of rendered page images, not a human check.** The 30-row sample in `hand-check-paras.csv` (seed 20261204, drawn from the 245 unflagged *numeric* fields) is for Vedant to confirm (a) by hand.

**Contamination disclosure.** Before this test, Paras Basis pages 145–148, 150, 151, 154, 155 were opened earlier in the session during the zero-change test. I did not look at any Paras page while building the generic extractor (development was on Tonbo only), but those pages were seen by me earlier; the Paras result is therefore not a perfectly blind result.

## Numbers
| | |
|---|---|
| Total fields emitted | 825 |
| Flagged | 557 (67.5%) |
| Unflagged | 268 |
| Unflagged correct (AI image reading) | 264 of 268 = 98.5% (266/268 = 99.3% if the 2 NAV label mistakes are the only ones counted) |
| Wrong numeric values among unflagged | 0 found |
| Silent errors (unflagged but wrong/misattributed) | 4 found, all on `[●]` price-band placeholders, none on real numbers (see below) |
| Mandated table missed with no flag | 0 (KPI table missed, but flagged — see below) |

By table (fields / unflagged): EPS 18/15, P/E band 2/2, peer P/E summary 3/0, RoNW 12/12, NAV 4/4, peer comparison 136/0, transactions 29/0, restated BS 185/185, restated P&L 105/50, restated cash flow 331/0.

**Silent errors found (4, all placeholder cells):**
1. NAV table (p148): the "Floor price" and "Cap price" `[●]` cells were labelled "As at June 30, 2026 / …" instead of under "After the Offer" (parent label picked wrongly). Unflagged, mislabelled. 2 fields.
2. P/E band table (p147): the single `[●]*` cell under each column is vertically merged across the "Basic EPS" and "Diluted EPS" rows in the image; the extractor attached it to the Basic row only. Arguably wrong, 2 fields.
Neither affects a real number, but the bar says zero silent errors and these are unflagged mistakes, so I count them.

**KPI tables missed (flagged, but at table level only).** The mandated KPI tables (Basis pages 155–173) were not recognised: the heading is "Details of our KPIs as of and for …" with Particulars | Unit | period columns and my rule did not match that wording. The extractor emitted a flagged `not_found: kpi` record and listed 19 skipped numeric blocks (about 300 rows, roughly 1,200–1,500 numeric cells) in `skipped_tables`, so this is not silent. But none of those cells are in the 825 field count. If they are counted as flagged fields, the flagged share is roughly 85–90%, not 67.5%.

## Pass bar
- (a) ≥95% of unflagged values correct: **PASS** on the AI check (98.5%; zero wrong numbers). Needs Vedant's confirmation via the CSV.
- (b) Zero silent errors: **FAIL** (4 unflagged placeholder-cell mistakes; no wrong real numbers found; no table missed without a flag).
- (c) ≤30% flagged: **FAIL** (67.5% of emitted fields; far higher counting the KPI cells never extracted).

## Why fields were flagged (counts are flag reasons, a field can have several)
- `statement_principal_identity_not_verified` 331: every cash-flow field. The CF has wrapped multi-line labels, nested sections and a second "reconciliation of liabilities from financing" block on the next page; the net-change/closing-cash reconciliation could not be tied to labelled rows, so fail-closed flagged all 331.
- `period_unresolved` 170: peer comparison (landscape table, periods only in "Fiscal 2026" column headers) plus transaction tokens.
- `identity_failed` 169: mostly P&L. The subtotal chain failed because PBT, PAT and OCI rows were not recognised as subtotal rows, and the EPS rows use different wording.
- `label_fragment` 37, `row_assembly` 26, `label_unresolved` 15, `row_incomplete` 14: wrapped or split labels.
- `unsupported_text_heavy_table` 29: share transaction tables.
- `second_method_missing` 15, `no_identity_check_applicable_or_passed` 5.

## What worked
Restated BS: 185 of 185 fields unflagged and all correct, with assets = equity + liabilities and subtotals passing for all five periods (31 Mar 2024, 31 Mar 2025, 30 Jun 2025, 31 Mar 2026, 30 Jun 2026), and the period headers (years on a separate line) mapped correctly. EPS and RoNW values tie to the P&L and are correct. Fail-closed behaviour held: no crash, no wrong real numbers passed through.

## Suggested fixes for a next iteration (not applied; the code is frozen)
1. Recognise PBT, PAT and OCI/total comprehensive income rows as subtotals; broaden EPS row regexes.
2. Broaden cash-reconciliation label matching and handle wrapped CF labels / nested "Adjustments for" sections.
3. Classify "Details of our KPIs … Particulars | Unit | …" tables as KPI.
4. Resolve landscape peer-comparison periods from "Fiscal 2026" column headers.
5. Fix NAV "After the Offer" parent label; handle vertically merged cells.
Expect the flagged share to fall substantially only after 1–4, and each fix must be developed on Tonbo then re-tested on a fresh RHP.
