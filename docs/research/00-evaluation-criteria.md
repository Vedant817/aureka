# 00 — Official AUreka evaluation / judging criteria: what is (not) public

*Checked 4 Dec 2026 (IST).*

## Bottom line
**The official criteria and weights are NOT published anywhere we can reach.** No percentages, no marks, no named rubric for the idea phase, prototype phase or finale. Do not let any doc claim otherwise. Vedant must open the HackerEarth participant view while logged in (see "What Vedant must check").

## Evidence trail (what I actually checked)
1. **Public HackerEarth event page** https://www.hackerearth.com/community/challenges/competitive/aureka-find-the-insight-find-your-future/ (also /challenges/… canonical). I parsed the raw server payload (`raw/he_raw.html`): `"instructions":""` — the Instructions tab is **empty in the public payload** (renders only for logged-in/registered users, or is empty). Announcements = a single image ("Thank You Hackathon Announcement"). Overview has only: About, Objectives, What we are looking for, Who can participate, Themes, Company, FAQs (12 Qs). **No "Evaluation/Judging criteria" section, no linked PDFs/DOCs** (grep for .pdf/.doc/.ppt links = none).
2. Mirrors (hackmash.xyz, hackathonradar.com, hackathonfinder.in) copy the same About text and end with "Full details, rules and judging criteria on HackerEarth" — i.e. they point back to the login-gated page.
3. LinkedIn: AU Bank post (23 Nov 2026) and Deepanshu Wadhwa (AU talent acquisition) post — registration promos only; no criteria. No participant write-ups of the ideation round found (it only started 3 Dec). No Unstop listing.
4. Gmail (Vedant's inbox): shortlist email and registration email — contain no criteria; shortlist email says "Further details regarding the prototype phase, submission requirements and timelines will be communicated." Registration email says create your team on HackerEarth before submitting.
5. Web searches for "AUreka evaluation criteria / weightage / jury" return nothing specific.

## Everything public that signals what the jury will reward (verbatim)
- "**Practical, secure, scalable and responsible** solutions to AU Small Finance Bank's business problems across **customer experience, banking operations, risk management, process efficiency and digital innovation**. Strong ideas may be taken forward for **feasibility assessment, proof-of-concept development or incubation**."
- Ideation phase tasks (shortlist email): "Understand the business problem and identify the solution you intend to build. Develop your approach and submit your idea."
- Prototype phase (email): "Build a functional prototype addressing the chosen problem statement. **Demonstrate the feasibility, functionality and potential impact** of the proposed solution. Incorporate relevant feedback and mentoring support… Prepare for subsequent evaluation and presentation stages."
- Finale (FAQ): "**Live testing · Prototype demos · Pitching to the jury · Team-wise jury interaction and Q&A.**" Jury of "industry experts"; hiring opportunity for winners/top performers.
- Stages: … Problem Statement & Prototype Development → **Demo Day / Virtual Presentation** → Grand Finale. (So there is a virtual screening round between prototype and finale.)
- Themes: AI & GenAI; **Cyber Security & AI Governance**; Data & Analytics; Engineering & Application Development.
- AU leadership's own public rubric for AI (Q2FY27 call, 24 Oct 2026): "framework of responsible AI, **human-in-the-loop governance, model explainability, full auditability, zero-trust security with real-time risk monitoring**", and "deterministic" agentic orchestration with "end-to-end traceability and auditability" (Q4FY26 call). Source: raw/q2t.txt, raw/q4t.txt.

## Working (INFERRED, NOT OFFICIAL) rubric to design against
Derived from the "What we are looking for" sentence; weights are **our assumption, equal-ish**, for self-scoring only:
| Axis (from official wording) | Our proxy weight | What a jury will probe |
|---|---|---|
| Practical (real AU problem, measurable business impact) | 25 | Which AU team owns it? KPI moved? Fits AU's existing stack (Salesforce, Apigee, AWS, GreyLabs voice, Purple Fabric)? |
| Secure | 25 | Threat model, authN/AuthZ, PII handling, RBI/DPDP/CERT-In mapping |
| Scalable | 15 | 1.2 Cr customers, 11 languages, cost/call, latency |
| Responsible (AI governance) | 20 | HITL, explainability, audit trail, bias, kill switch, AI disclosure |
| Working prototype / live demo / pitch | 15 | "Live testing" at finale → must work on jury-chosen inputs |
Peer hackathons by banks use similar axes, e.g. Bank of Baroda Hackathon 2026: Innovation, Technical Feasibility, Business Potential, Scalability, User Experience (https://events.iitgn.ac.in/2026/bobhackathon/faq.html) — **a different event; analogy only**.

## What Vedant must check (bots cannot — needs his login)
1. HackerEarth → AUreka → **Instructions** tab and the participant **dashboard/“My submissions”** for: long-form problem statements, evaluation criteria + weights, idea-submission form fields (title/description/PPT/file limits), team-creation step.
2. Check the spam/updates folders for further emails from support@hackerearth.com or *@aubank.in (Gmail search by me found only 2 HackerEarth emails as of 4 Dec).
3. If still absent: ask HackerEarth support (support@hackerearth.com) or AU's talent team (the AUreka LinkedIn poster, Deepanshu Wadhwa) for the rubric and template. *(Drafting/sending such a message is for the parent/user to approve; I have sent nothing.)*

## NEEDS_BROWSER
NEEDS_BROWSER: https://www.hackerearth.com/community/challenges/competitive/aureka-find-the-insight-find-your-future/ (Instructions tab / participant dashboard is login-gated; open it in a signed-in browser)
