# Round 2, Candidate C: banking-domain input (AUR Banking Domain, 4 Dec 2026, ~1:45 PM IST)
For Product Head to fold into round2-C.md. Full notes: research/s2-domain-notes.md

## Mitigating risk #1 (the extractor doesn't generalise)
- An RHP's layout isn't free-form. SEBI ICDR Schedule VI prescribes the sections and their order, and the Basis for Offer Price section must carry the same disclosures every time: EPS (basic/diluted), RoNW, NAV per share, P/E against listed peers, KPIs, and the price per share of recent primary and secondary transactions. Restated financials follow the Schedule III line items. Anchor the extractor to those mandated headings and line-item names, never to page numbers or peer counts. That explains why the Tonbo script failed (it was hardcoded to Tonbo's pages and peer count) and why a heading-anchored, fail-closed version can generalise. This is my understanding of the rules; confirm against the current ICDR text before citing it to judges.
- Use the accounting identities as the safety net: assets = equity + liabilities, PAT ties to EPS × weighted shares, diluted EPS matches between the restated P&L and the Basis for Offer Price section. Any field that fails an identity is flagged, never emitted silently.
- The honest claim stays "no silent errors", not 100%.

## User and moment (domain-correct)
- User: the DCM/treasury analyst preparing the bank's own-book bid, and the Investment Committee that approves it. The system never decides and never places a bid.
- The 5% stop-loss check becomes a post-listing trigger price, not a pass/fail.
- Rating, AU holding below 1%, and the ₹50 cr industry/group concentration need inputs from outside the RHP, so they show as MANUAL REVIEW with headroom when those inputs are missing.
- Market cap at the lower and upper ends of the price band; if the two straddle ₹2,000 cr, the result is CONDITIONAL. The price band comes from OCR and shows "needs confirmation" until a human ticks it.

## Demo moment
Load a second, unseen RHP live. The tool extracts what it can, flags what it can't, and blocks the IC note's conclusion until a reviewer resolves the flags. That turns Red Team's failed test into the proof of "no silent errors".
