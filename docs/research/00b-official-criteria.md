# OFFICIAL evaluation criteria (from problem-statement PDFs, fetched 4 Dec 1:20 PM IST)
Full text: docs/research/packs/ (organizer pack extracted 19 Dec 2026; UC1-UC4 problem statements). These SUPERSEDE the inferred rubric in research/00.

Overview page: "Practical, secure, scalable and responsible"; finale = live testing, prototype demos, pitch, jury Q&A. Strong ideas may go to PoC/incubation.

## S3 Voice agent (UC3)
- Customer experience & conversation quality 30% (task completion, minimal effort, natural, recovery)
- Multilingual understanding & response 20% (intent/entity accuracy across langs + code-mixed)
- Banking outcome & journey completion 20% (correct info, controlled action completion, escalation)
- Security, controls & auditability 15%
- Latency, reliability & operational viability 10% (TTFR, turn latency, cost, scale)
- Innovation & demo quality 5%
Must-haves: real-time pipeline w/ barge-in; dialogue mgmt w/ clarification; KB QA grounded (CASA/TD, Assets, MF/HI/LI, Rates 23 Apr 2026); mock bank over PROVIDED data (100 customers, 1,742 txns) labelled simulated; card block temp/perm + ECOM/POS/ATM toggles; auth + explicit confirmation in a control layer AI can't bypass; never request PIN/password/CVV/OTP outside approved secure flow; masking. Good-to-have: escalation w/ context, per-interaction record, reporting DB of unresolved/high-friction journeys.
Demo MUST include: 1 informational, 1 personalised info, 1 controlled service action, 1 human transfer. "Not a voice-enabled FAQ." Reproducible benchmark across languages required.
NOTE: scope is card controls + reads; money movement is NOT asked for. **70%** of weight is CX + multilingual + journey completion (30 + 20 + 20; arithmetic corrected 7 Dec 2026); security is 15%.

## S4 EASM (UC4)
Discovery 15, Attribution 10, Web/API inventory 10, Env classification 5, Tech/version detection 10, CVE mapping accuracy 10, Third-party discovery 10, Risk prioritisation 10, AI/ML innovation 10, Continuous monitoring 5, Dashboard/graph 5.
NOTE: a vendor-register blast-radius tool covers ~20-30%. Must be a full EASM platform; third-party/blast-radius can only be the differentiator layer.

## S1 Search assistant (UC1)
No weights; benchmark required (correctness, citation accuracy, retrieval relevance, hallucination rate, refusal/escalation accuracy, latency, per-language, human eval). Hidden + adversarial tests, load spike.

## S2 IPO note (UC2)
Extraction 20 (>=95%), Numerical 20 (100%), Traceability 15 (100%), Policy compliance 15, Completeness 10 (>=90% sections), Productivity 10 (>=60% time cut), Usability/audit 10. Reference case Tonbo Imaging.
