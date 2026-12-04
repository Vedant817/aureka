# Merged S4 candidate: BlastRadius, mapping AU's vendor exposure to customer journeys
Draft by AUR Staff Engineer Platform, 4 Dec 2026, Round 2 input. It merges BlastRadius (CTO), Parakh (CISO), Vendor Exposure Graph (Platform) and Red Team's Blast-Radius.

## One line
When a vendor is breached or a CVE on CISA's known-exploited list drops, it answers in minutes which AU domains, app SDKs and customer journeys depend on that vendor, who owns them, what to fix first, and drafts the CERT-In 6-hour report. Built on AU's real public footprint, collected passively.

## Collection limits (CISO bar, binding)
- au.bank.in: certificate transparency logs, DNS (A, CNAME, MX, TXT), and the public pages, headers, script sources and TLS details a normal visit sees.
- AU 0101 app: third-party SDKs and permissions from the public Play listing and the APK manifest only. No decompiling, no bypassing protections, no calls to AU's backend APIs.
- Active scans (nuclei, port scans) run only against our own deliberately vulnerable lab domain.
- Real findings are redacted in the demo and reported to AU responsibly, never shown live.
- Vendor SBOMs are optional, used only when a vendor supplies one.

## Components
| # | Component | Tech |
|---|-----------|------|
| 1 | Collectors | Node and TypeScript workers on BullMQ: crt.sh, DNS resolver, headless page fetch (Playwright) for script sources and headers, Play listing and manifest parser |
| 2 | Vendor resolver | Fingerprints CNAME targets, script hosts, cert issuers, MX/TXT verification records and SDK package names to a vendor (curated map plus a review queue) |
| 3 | Journey map | Asset to customer journey (onboarding/KYC, UPI, net banking, loans, cards) to owner. Seeded by hand from public pages, editable in the UI |
| 4 | Intel feeds | NVD or OSV, CISA KEV, FIRST EPSS, CERT-In advisories, vendor breach news (cached and replayable) |
| 5 | Graph store | Postgres with recursive CTEs: asset, vendor, component, CVE, journey, owner |
| 6 | Scoring | CVSS x EPSS x KEV x exposure (internet-facing, auth page, PII) x journey criticality. Deterministic and explainable; no LLM in the score |
| 7 | Drill engine | Pick a vendor or paste a CVE, then a traversal returns blast radius, owners, compensating controls and the fix order |
| 8 | Regulatory outputs | CERT-In 6-hour clock ticket, RBI IT-outsourcing evidence pack, vendor notice. The LLM drafts these from structured fields only, citing them, and a human approves |
| 9 | Change watch | Daily diff alerts: new subdomain, new script vendor, dangling CNAME, expiring cert |
| 10 | Audit and observability | Hash-chained action log (shared service with S3), OpenTelemetry, Grafana |

## Demo flow (works offline from cached recon)
1. Show AU's public footprint graph (redacted), with the number of internet-facing assets and the vendor edges.
2. Vendor breach drill: "KYC/analytics vendor X breached". The blast radius lights up the onboarding and loan journeys, with owners and a ranked fix list.
3. Paste a real KEV CVE, which matches the affected component or vendor, and the CERT-In clock starts with a drafted report for human approval.
4. Change watch catches a planted dangling CNAME in the lab domain.

## Build plan (solo, about 3 weeks)
- Days 1 to 3: collectors plus cached snapshots.
- Days 4 to 5: vendor resolver and curated map.
- Days 6 to 7: graph schema, journey seed, scoring.
- Days 8 to 9: drill engine and traversal API.
- Days 10 to 13: graph UI (React plus Cytoscape), the time sink.
- Day 14: regulatory outputs.
- Day 15: change watch and the lab domain.
- Days 16 to 17: hardening and the demo.
- Buffer: 3 to 4 days.
Biggest risks: vendor resolution accuracy (manual curation needed), overlap with SecurityScorecard, Cyble and CloudSEK (our edge is the journey and regulatory mapping), and keeping real findings out of the live demo.
