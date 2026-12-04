# Candidate C (S2 IPO note) — banking domain notes (AUR Banking Domain, 4 Dec 2026)
Who: AU Debt Capital Markets / treasury desk deciding whether the bank's own book bids in an IPO (usually as a QIB or anchor), writing the note for the Investment Committee. They approve; the system never decides.

## How the 7 mandatory policy checks really behave (pitfalls a DCM judge will probe)
1. **BBB- stable rating.** Comes from the rating rationale, not the RHP. If the issuer has no rating, or the outlook is Negative or Watch, the result is FAIL or MANUAL, never "pass by default". Capture the agency, instrument, rating, outlook and date.
2. **₹2,000 cr post-issue market cap.** Upper price band × post-issue shares. The price band is [●] in the RHP and comes from the scanned price-band ad, which puts OCR on the critical path. Show the value at both the lower and upper band; if they straddle ₹2,000 cr, the result is CONDITIONAL.
3. **Profitable in each of the preceding 3 years.** Use restated consolidated PAT when there are subsidiaries, otherwise standalone, and print which basis was used. Treat the stub period separately. A loss in any of the 3 full years means FAIL.
4. **10% post-issue free float.** Public shareholding after the issue = 100% minus post-issue promoter and promoter-group holding, taken from the Capital Structure section. Watch the OFS-versus-fresh-issue split.
5. **Bank holding below 1%.** Proposed bank allotment ÷ post-issue shares. It depends on AU's intended bid size, which is an input the reviewer enters rather than something extracted.
6. **₹50 cr industry/group allotment concentration.** Needs AU's existing holdings in the same industry or group. It's an internal input and should show as MANUAL REVIEW, with headroom, when that data isn't loaded.
7. **5% stop-loss from acquisition price.** This is a post-listing monitoring rule, not a go/no-go check. The output should set the trigger price (acquisition price × 0.95) and hand it to monitoring, not mark it pass or fail.

## Things that make the IC note look like a banker wrote it
- **Objects of the issue:** how much of the money is fresh capital (goes to the company) versus OFS (goes to selling shareholders). A heavy-OFS issue is a talking point.
- **Anchor book:** list the anchors and their quality. SEBI's anchor lock-in is 50% of shares for 30 days and the rest for 90 days, which shows when supply hits the market. Verify these figures against the current SEBI ICDR before citing them.
- **Pre-IPO allotments and secondary transfers** in the last year at prices below the offer price.
- **Peer comparison:** use only the listed peers the RHP itself names in Basis for Offer Price, and timestamp their market prices.
- **Contingent liabilities and outstanding litigation** relative to net worth.
- **Exposure headroom:** issuer, group and annual limits from the policy extract, plus the bank's overall capital-market exposure limit. Take the actual numbers from the policy extract; don't hard-code RBI ceilings from memory.

## Demo moment
A conflict where the RHP and an exchange filing disagree, and the system raises an exception instead of picking one. Then a CONDITIONAL on market cap at the lower versus upper band. Both show "no silent errors" in a way a DCM judge will recognise.
