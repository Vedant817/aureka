# AUR CEO — Round 1 ideas (4 Dec 2026)

## Facts that shape my view (sources)
- AU already runs Voice-AI in 10–11 languages; ~25% of inbound calls handled by voice bots (Q3 FY26 results, 20 Jan 2026; FY26 annual report). A generic vernacular voice bot is NOT new to AU.
  https://bsmedia.business-standard.com/_media/bs/data/announcements/bse/20012026/945e8b69-5139-4171-bd99-1dea71fdff1c.pdf
- AU: 1.2 cr+ customers, 2,626 touchpoints, ~58k staff, AU 0101 35.4 lakh registered users (Q2 FY26). Universal bank in-principle approval 7 Aug 2025; final application filed Mar 2026. Fincare CBS migration done Apr 2026.
- RBI (Commercial Banks – Managing Risks in Outsourcing) Directions, 28 Nov 2025: inventory outsourced IT incl. supply-chain entities, monitor vendor controls, vendors must disclose breaches; existing contracts compliant by 10 Apr 2026. Universal-bank status raises the bar.
  https://www.rbi.org.in/SCRIPTs/BS_ViewMasDirections.aspx?id=13139
- Sep 2025: vendor Nupay's misconfigured S3 bucket exposed ~273k NACH forms across 38+ banks/lenders. Third-party exposure is a live, Indian, banking problem.
  https://techcrunch.com/2025/09/26/thousands-of-indian-bank-transfer-records-found-online/

## Idea 1 (Statement 4) — VendorRadar: third-party blast-radius intel mapped to RBI outsourcing rules
- Problem killed: AU's security/vendor-risk team can't continuously see when a material IT vendor exposes AU data or infrastructure (Nupay-style), and audit evidence for RBI outsourcing directions is assembled manually.
- Users: CISO office / SOC, Vendor Risk Management, IT outsourcing committee, internal audit.
- How it works: passive OSINT only (CT logs, DNS/subdomains, exposed cloud buckets, leaked creds/code on GitHub, CVE + CISA KEV + EPSS on vendor-facing tech, SBOM for AU's own apps) -> vendor-to-AU dependency graph (which vendor touches which AU process and data class) -> risk scored by exploitability x data sensitivity x RBI materiality -> drafts the RBI/CERT-In incident notification and the due-diligence evidence pack, human approves.
- Measurable impact: time to detect third-party exposure (days/months -> hours); % of material vendors continuously monitored (target 100%); audit-evidence prep hours per vendor review (target -70%); CERT-In 6-hour reporting met.
- Not a wrapper: deterministic recon + graph + scoring do the work; LLM only for triage narrative and draft reports. The differentiator vs BitSight/SecurityScorecard/CloudSEK is the AU-specific "blast radius" (which customers/processes are hit) and RBI-clause mapping.
- Biggest risk: looks like a vendor product judges have seen. Mitigation: lead the demo with a replayed Nupay-style incident and show "vendor X leaked -> these AU flows/customer data -> drafted RBI notice in 4 minutes". Strictly passive scanning only (legal).

## Idea 2 (Statement 3) — Verified Action Lane: close the calls AU's existing voice bot can't
- Problem killed: ~75% of inbound calls still reach humans; bots answer FAQs but stall on actions that need identity (card block, cheque stop, loan foreclosure statement, FD details, EMI date).
- Users: retail, Swadesh (rural) and vehicle/MSME loan customers calling in Hindi/Hinglish/regional languages; contact-centre ops.
- How: risk-tiered actions; step-up auth via AU 0101 push / OTP + device binding (Vedant's Canara behavioural-auth pedigree); policy engine decides what the agent may do; maker-checker human handoff for consequential actions; full audit log.
- Impact: bot containment 25% -> 40%+; AHT and cost per call down; zero unauthorised actions.
- Not a wrapper: the value is the auth + permission policy layer, not the speech.
- Biggest risk: AU already has a voice vendor; real-time voice latency in demo; likely the most crowded statement.

## Recommendation: pick Statement 4
1. Fresh regulatory pull (RBI Nov 2025 outsourcing directions, universal-bank scrutiny) = a KPI the CISO is already measured on.
2. Less crowded than voice/search; AU has NOT publicly shipped anything here, unlike voice.
3. Plays to Vedant's record (4th/2000+ at Canara Bank cyber hackathon) and his TS/Node stack; demo is deterministic, no latency gamble.
4. Lands with AU's security/tech leadership, which helps his AU job goal.
Statement 3 is my fallback only if we pitch it as the secure-action layer, never as "a multilingual voice bot".
Kill list: Statement 1 (commodity RAG over a website, low KPI weight); Statement 2 (AU isn't an investment bank; IPO notes are a narrow internal user base, hard to prove impact).
