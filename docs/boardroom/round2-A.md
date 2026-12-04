# Round 2 — three-way re-score on OFFICIAL weights (AUR CEO, 4 Dec 2026, ~1:35 PM IST)
Sources: research/00b-official-criteria.md, research/raw/ps/UC2–UC4, research/s2-trial/REPORT.md, ideas/cto.md. Earlier A-only verdict kept in round2-A-v1.md.
Scores are board estimates (judgement, not measured), 0–100 = expected % of each statement's weight we'd earn.

## A — S4 full passive EASM + vendor blast-radius layer
| Criterion | W | Our edge? | Est. earned |
|---|---|---|---|
| Discovery | 15 | Commodity OSS (subfinder, CT, dnsx) | 10 |
| Attribution | 10 | Some (correlation model) | 6 |
| Web/API inventory | 10 | Thin under passive-only; own lab needed | 5 |
| Env classification | 5 | Commodity | 4 |
| Tech/version | 10 | Commodity (httpx, InternetDB) | 7 |
| CVE accuracy | 10 | AI applicability judge | 7 |
| Third-party | 10 | Yes — blast radius | 8 |
| Risk prioritisation | 10 | Yes | 8 |
| AI/ML innovation | 10 | Partial | 6 |
| Monitoring | 5 | Commodity | 4 |
| Dashboard/graph | 5 | Commodity | 4 |
| **Total** | 100 | Edge in ~30% | **~69** |
Risks: every security team ships the same OSS recon; live testing on an unknown authorised target measures breadth we can't out-build solo; CTO has withdrawn support.

## B — S3 voice agent, CX-first, cheap control layer
| Criterion | W | Our edge? | Est. earned |
|---|---|---|---|
| CX & conversation | 30 | Depends on STT/TTS, barge-in | 19 |
| Multilingual (incl. code-mixed) | 20 | Depends on vendor ASR; benchmark helps | 13 |
| Journey completion | 20 | Yes — domain-correct flows (perm vs temp block, dispute handoff) | 15 |
| Security/controls/audit | 15 | Yes — control layer AI can't bypass | 13 |
| Latency/reliability/cost | 10 | Risky on stage | 6 |
| Innovation/demo | 5 | Friction report | 3 |
| **Total** | 100 | Edge in ~35% | **~69** |
Risks: most crowded statement; judged against AU's live 11-language GreyLabs voice AI; 65% of weight rides on third-party speech quality and stage latency. Must cut UPI/money movement.

## C — S2 IPO note & investment working automation
| Criterion | W | Our edge? | Est. earned |
|---|---|---|---|
| Extraction accuracy (>=95%) | 20 | Yes — spike 699/699 on Basis for Offer Price (tuned, one section) | 16 |
| Numerical accuracy (100%) | 20 | Yes — deterministic calc on unrounded values, identity checks | 16 |
| Traceability (100%) | 15 | Yes — page cite + excerpt per value | 13 |
| Policy compliance | 15 | Yes — 7 checks, manual-review where inputs missing, never silent | 12 |
| Completeness (>=90% sections) | 10 | Breadth risk (templates, OCR) | 7 |
| Productivity (>=60% time cut) | 10 | Measurable on reference case | 7 |
| Usability/audit | 10 | Reviewer UI + audit trail | 7 |
| **Total** | 100 | Edge in ~85% (rigour) | **~78** |
Risks: input pack (anchor file, scanned 13-page policy, sample Working/IC note) is behind HackerEarth login — Vedant must download it in his own session; OCR on scanned policy + price-band ad is on the critical path; breadth 18–23 solo days (CTO) — wants one teammate; parsers tuned on Tonbo won't carry to other IPOs, so a blind-section test is mandatory.

## CEO verdict
**C leads, B is the fallback, A is dropped.** I'm reversing my S4 position: under the official weights A's differentiator is ~30% of the score and the rest is commodity recon, which is exactly the slop risk we said we'd avoid.
Why C: it's the only statement scored against ground truth, so "not a wrapper" is provable with numbers; 85% of its weight rewards deterministic engineering Vedant controls (TS/Java), with the LLM limited to narrative; zero stage-latency, scanning-legal or AU-data risk; AU wrote it for its own DCM team, so the PoC/incubation path is real. Business case for AU: DCM analyst time per IPO note cut >=60%, zero uncited numbers reaching the Investment Committee, and a full audit trail for every policy check.
Conditions to lock C (by 8 PM IST): (1) Vedant pulls the HackerEarth input pack; if the core inputs are mostly scans, re-open B. (2) CTO runs a blind test on one unseen section (restated financials) with no parser changes. (3) Human spot-check of ~20 trial values. (4) Pitch promise is "no silent errors", never "100% extraction".

## Addendum 1:45 PM IST — after CTO's unseen-RHP test
- My C score of ~78 was built on the in-sample 699/699, which did not generalise (Paras Healthcare RHP: 0/173, crashed on Tonbo hardcoding, misses unflagged). Withdrawn. C and B are now roughly even on risk (~69–72 each).
- What survived: generic parser, blind on Tonbo restated financials, 14/14 key lines, 33/33 identity checks, but 315/407 fields flagged uncertain. Fail-closed works; the flag rate kills the productivity case (a reviewer checking ~77% of fields saves no time).
- C stays only if, by 7 PM IST, the generic parser run unchanged on the Paras RHP restated financials or Basis for Offer Price hits all of: >=95% of emitted (unflagged) values correct on a hand check, zero silent errors, flag rate <=30%. Miss any one, and B is the pick.
- C requires one teammate (team of up to 4 allowed) to absorb the extra fail-closed week; solo C at 4+ weeks is a no.
