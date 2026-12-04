# Round 2 — Candidate A verdict (AUR CEO, 4 Dec 2026, re-scored on OFFICIAL UC4 weights)
Source: research/00b-official-criteria.md, research/raw/ps/UC4*.txt

## Verdict: CONDITIONAL GO — only as a re-scoped full passive EASM platform, with vendor blast-radius as the differentiating layer.
Condition: AUR CTO confirms the breadth (Tasks 1–3, 5, 6) is solo-buildable in ~3 weeks by orchestrating open-source passive tooling. If not, A is NO-GO and B leads.

## Why the original A fails the rubric
The vendor blast-radius / response engine as pitched maps mainly to Third-party discovery (10) + Risk prioritisation (10) + part of Dashboard (5) + part of AI/ML innovation (10) = ~20–30% of the weight. The rubric is an EASM rubric (discovery 15, attribution 10, web/API inventory 10, tech detection 10, CVE accuracy 10, env classification 5). A niche tool loses to any team that ships the breadth.

## Re-scoped A ("AUreka EASM" — working name), coverage estimate
| Criterion (weight) | How we cover it | Confidence |
|---|---|---|
| Discovery (15) | CT logs, passive DNS, subdomain enum, historical domains, ASN/IP, CDN/WAF/DNS provider, legacy/admin portal detection — passive only, authorised targets | High (OSS tooling) |
| Attribution (10) | ML/rules correlation: cert SANs, WHOIS/registrant, ASN, favicon/HTML similarity, naming → confidence score; shadow-asset flag vs known inventory | Medium |
| Web/API inventory (10) | Passive collection of OpenAPI/Swagger/GraphQL endpoints from crawled pages, JS bundles and archives; auth mechanism inferred from headers | Medium |
| Env classification (5) | Classifier on hostnames, headers, page content (uat/dev/qa/sandbox) with evidence | High |
| Tech/version detection (10) | Fingerprinting (headers, banners, JS libs) with evidence + confidence | High |
| CVE accuracy (10) | NVD/OSV + CVSS + EPSS + CISA KEV; LLM applicability judge with evidence to cut false positives — this is where we must measure precision | Medium |
| Third-party discovery (10) | Third-party scripts, SaaS/CRM/payment/analytics providers, connected apps as graph edges; joined to a labelled synthetic vendor register | High — our differentiator |
| Risk prioritisation (10) | Deterministic, explainable score: exposure x criticality x severity x exploitability x business importance (journey + customer count) x confidence | High — our differentiator |
| AI/ML innovation (10) | Attribution model, CVE applicability judge, attack-path narration, response drafting (RBI/CERT-In notice, human-approved) | Medium-High |
| Continuous monitoring (5) | Scheduled rescans + diff ("what changed since last scan") | High |
| Dashboard/graph (5) | Exec overview + inventories + interactive graph org→asset→tech→CVE→vendor→journey | High |
Estimated coverable weight: ~85–90% if breadth ships; differentiation concentrated in ~25–30% (third-party, prioritisation, AI).

## Locked framing (from Round 2 critique)
- Response/blast-radius, never "would have detected it". Trigger = any first signal (scan finding, vendor notice, threat-intel, actor claim).
- AU's Oct 2026 incident is NEVER named on stage. Replay "a SaaS onboarding platform at an Indian lender" on synthetic vendor V01. No hacker-claimed data lists. No "days→15 min" claim; metric = time from first signal to Scope/Contain/Notify done, measured on the replay.
- Connected apps (OAuth into SaaS) are a graph edge type, not an SSPM product we build.
- Responsible disclosure + passive-only per boardroom/rules.md. Stage demo runs on a scrubbed snapshot.
- Product Head's SOC-lead-at-2AM flow (Scope → Contain [human-approved] → Notify) is the demo spine.

## Biggest risks
1. Breadth: solo build of 11 components; mitigate by orchestrating OSS (and being honest that discovery primitives are OSS — our IP is attribution, CVE applicability, prioritisation, blast radius).
2. "Wrapper of ProjectDiscovery-style tools" critique; answer with measured attribution and CVE-applicability precision on a labelled set.
3. Live testing at finale on an unknown target — must be robust, fast, and passive.

## One-paragraph re-score of B (S3 voice action gateway) on official UC3 weights
B is scope-aligned: the required demo (1 informational, 1 personalised, 1 controlled card action, 1 human transfer) over PROVIDED mock data (100 customers, 1,742 txns) is exactly the gateway design, with no data we lack, and the UPI/money-movement tier must be cut. But 65% of the weight is CX (30) + multilingual accuracy (20) + journey completion (20), i.e. speech quality, code-mixed intent accuracy, barge-in and latency — where our "policy engine outside the LLM" edge only earns Security (15) and part of Innovation (5). The judges benchmark against AU's live 11-language GreyLabs voice AI, and we'd need a reproducible multilingual benchmark. Estimated coverable weight ~80–85%, but differentiation sits in only ~20% and the rest depends on third-party STT/TTS quality and stage latency. B remains the fallback: lower build breadth, higher demo risk, weaker moat.

## CEO position
Stay on S4 if CTO says the breadth is solo-buildable; it rewards engineering breadth Vedant can control, it's deterministic to demo, and our differentiator is weighted. Otherwise switch to B with the guardrail framing and Bolo AU as the demo journey.
