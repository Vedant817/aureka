# Round 1 — AUR Banking Domain

## Ground truth about AU (sourced, use these, don't invent others)
- 1.28 cr+ live customers, ~61k employees, 3,103 touchpoints, 21 states + 4 UTs (au.bank.in/investors, as of 24 Oct 2026).
- FY26 (31 Mar 2026): 2,790 touchpoints = 703 branches, 1,206 asset centres, 881 BO/BC/unbanked outlets; 499 districts. Rajasthan 490 touchpoints, Gujarat 288, AP 265, MP 252, Maharashtra 237, Telangana 233, Bihar 181, TN 152, Karnataka 123, UP 120 (FY26 annual report). The Fincare merger (Apr 2024) is why the south and microfinance book are now big: unique customers jumped from 49.4 lakh to 113.4 lakh in FY25.
- Universal bank: RBI in-principle approval 7 Aug 2025 (first SFB ever); final licence applied Mar 2026, still pending. Strategy deck explicitly targets salaried, affluent, NRI, wealth, transaction banking.
- Service channels: AU 0101 app, video banking (350+ services incl. financial transactions), WhatsApp banking, chatbot, IVR. AU 0101 already does ASBA/IPO apply, bid revise, status. Wealth arm distributes MF, IPO/ASBA, 3-in-1 broking, PMS/AIF/bonds (referral).
- Domain moved to au.bank.in (RBI's .bank.in mandate). Old aubank.in links and lookalikes are live phishing bait.
Sources: https://www.au.bank.in/investors, FY26 annual report on NSE, Q4FY26 investor deck, RBI press release 7 Aug 2025, AU 0101 services list.

## Idea 1 (my pick) — "Bolo AU": vernacular voice desk for loan servicing and fraud-first actions (Statement 3)
**Problem it kills.** AU's book is vehicle, MSME, gold and (post-Fincare) microfinance borrowers across Rajasthan, MP, AP, Telangana, TN, Karnataka. Their inbound calls are dominated by a few intents: EMI due/amount, NACH/ECS bounce and charges, foreclosure quote, NOC/RC release after closure, statement/interest certificate, card or UPI block, and "I got a call asking for OTP". Today these need a human agent who speaks the caller's language, which is exactly the scarce, expensive part of a contact centre at this footprint.
**Who uses it.** Borrowers and depositors calling the toll-free line; contact-centre agents receive warm hand-offs with a filled summary; branch staff get callback tickets.
**Measurable impact (targets to validate, not AU data).** Containment rate on the top 8 intents; average handle time on handed-off calls; time from "my card was misused" to block; complaint tickets raised with RBI turnaround clock started; share of calls served in the caller's first language.
**What makes it not a wrapper.**
1. A permitted-actions ladder written as policy, not prompt: Tier 0 public info (rates, branch, EMI calculator) needs no auth; Tier 1 account info needs registered-mobile caller ID plus a second factor (OTP or DOB/loan last-4); Tier 2 protective actions (block card, block UPI, stop cheque) are allowed with *less* friction because delay costs the customer; Tier 3 money-moving or profile changes (mobile/address change, foreclosure payment) are never done by the bot, only queued for video banking or branch with a pre-filled ticket. This is the line judges from a bank will probe first.
2. Fraud-first flow tied to RBI's 2017 "limiting liability of customers" circular: zero liability if a third-party fraud is reported within 3 working days, so a 24x7 vernacular "report and block" path with a timestamped acknowledgement is real money and a real compliance obligation, not a feature.
3. Live social-engineering guard: if the caller says someone asked for OTP/remote app/KYC update, the agent stops, blocks on request, and logs it, the opposite of what a scammer's script wants.
4. Dialect-aware routing: Hindi with Marwari/Rajasthani mix, Telugu, Tamil, Kannada, Marathi, Gujarati, matched to AU's actual state footprint above, with code-mixed speech as the default case.
5. Every call ends with an audit record (intent, auth tier reached, action, consent, hand-off reason) for RBI FREE-AI and DPDP purposes; PII redacted before any model call; India-hosted.
**Biggest risk.** Wrong-auth: the bot reads out a balance or loan detail to someone who isn't the borrower (shared family phones are normal in rural India). Mitigation: Tier 1 needs two factors, never a single "registered number" check. Secondary risk: speech accuracy on low-quality rural calls; demo must use noisy, code-mixed audio honestly.

## Idea 2 — "Vendor Shield": third-party attack surface mapped to the outsourcing register (Statement 4)
**Problem it kills.** AU runs a large partner estate: BC agents and BC network managers (881 BO/BC/unbanked outlets), co-lending and fintech partners on API banking, PPI settlement partners, CMS/virtual-account clients, IPO/ASBA and broking partners, plus a fresh domain migration to au.bank.in. RBI's Master Direction on Outsourcing of IT Services (Apr 2023) makes the bank accountable for its vendors' security, and CERT-In needs incidents reported within 6 hours. Security teams typically see vendor risk as annual questionnaires, not live exposure.
**Who uses it.** CISO office/SOC, third-party risk management team, vendor owners in business units, IT audit.
**Measurable impact (targets).** Mean time to detect a new exposed asset or leaked credential linked to AU or a vendor; number of critical-vendor findings with an owner and SLA; lookalike/phishing domains found and taken down; time to produce a CERT-In-ready incident summary.
**What makes it not a wrapper.**
1. Starts from the bank's own vendor register (criticality, data shared, contract clauses) and joins it to external discovery (DNS, cert transparency, exposed services, leaked secrets on public code, CVE/KEV matches). A finding on a critical vendor that holds customer data outranks a CVSS 9 on a brochure site.
2. Brand-abuse module specific to AU right now: lookalikes of au.bank.in and the legacy domain, fake "AU KYC update" APKs, fake customer-care numbers, which feed straight back into Idea 1's scam guard.
3. Output is a regulator-shaped artifact: finding to contract clause to owner to SLA, with an evidence trail an auditor can follow.
**Biggest risk.** Scanning third parties without authorization is legally sensitive; the prototype must stick to passive OSINT and AU-owned assets, and the demo needs a synthetic vendor list. Also crowded: commercial EASM/TPRM vendors exist, so the regulatory mapping and BC/partner focus must be the visible difference.

## Quick domain reality check on the other two statements
- Statement 1 (website search assistant): lowest banking depth, closest to a generic RAG wrapper; AU already has a chatbot. Only worth it if it also handles product-suitability and grievance routing, which overlaps Idea 1.
- Statement 2 (IPO notes): AU is an ASBA/IPO distributor and wealth referrer, not (as far as I can verify) an IPO research house. A distributor giving advice runs into SEBI investment-adviser and research-analyst rules, so the honest user is the wealth/treasury analyst, not the retail customer. A good version would cite every number to the DRHP page and diff DRHP vs RHP. Unverified: whether AU has an in-house IPO research team at all; ask before betting on it.

## Which statement Vedant should pick
Statement 3. It hits AU's actual base (vernacular, rural and semi-urban, post-Fincare south), it's where "permitted actions, securely" lets banking knowledge beat a generic voice demo, and Vedant's Canara SuRaksha behavioural-auth work maps directly onto the auth ladder and scam guard. Statement 4 is the strong runner-up because of that same security record and because it's less crowded with student teams.

## Update after board discussion (4 Dec, 1:10 PM IST)
- Conceded S3 as the headline: AU already runs multilingual inbound voice AI (about 25% of inbound calls per Q3 FY26 deck, per Red Team/CEO). Now backing S4. The fraud report-and-block action layer survives only as an S3 fallback.
- Ownership answer for CTO (typical Indian bank, not verified for AU): outsourcing register and materiality sit with vendor management/TPRM under the CRO; vendor security assessment with the CISO office (questionnaires, audits); vendor-to-process mapping lives in BCP business impact analysis docs, refreshed yearly. No single team owns a live vendor-to-journey-to-customer map, so the pitch is "join register + BIA to live exposure", not a new inventory.
- Synthetic register drafted: research/synthetic-vendor-register.csv (15 fictional vendors on AU-like footprint; example data).

## Correction after reading official PS PDFs (4 Dec, 1:25 PM IST)
- I was wrong on S2. Per UC2, the user is AU's Debt Capital Markets (DCM) team appraising IPO investments for the BANK'S OWN BOOK and drafting an Investment Committee note, not retail advice. No SEBI adviser problem. The bank's Investment Policy has 7 mandatory checks (BBB- stable rating, Rs 2,000 cr post-issue mcap, 3 yrs profitability, 10% free float, bank holding <1%, Rs 50 cr industry/group concentration, 5% stop-loss). Reference case Tonbo Imaging RHP (554 pages) + anchor file + scanned policy extract all PROVIDED.
- S2 weights (extraction 20, numerical 20, traceability 15, policy 15, completeness 10, productivity 10, audit 10) reward deterministic engineering, not LLM fluency. No live voice/latency risk, no need for AU data. Strong fit for a TS/Java builder.
- S3 domain notes: the toggles (ECOM/POS/ATM) mirror RBI's Jan 2020 card-security circular, which requires banks to offer these controls 24x7 including via IVR. Permanent block = hotlist, irreversible, triggers reissue; agent should confirm, and offer temporary block when the customer is unsure (lost vs stolen/misused).
