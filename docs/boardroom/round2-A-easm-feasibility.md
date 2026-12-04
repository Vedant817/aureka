# Candidate A re-scoped as full passive EASM — CTO feasibility note (4 Dec, 1:25 PM IST)
1. Verdict: solo-buildable in 3 weeks to a credible demo IF the build is a TypeScript orchestration + data layer over mature OSS recon tools; writing scanners ourselves is a no-go.
2. Discovery 15 + attribution 10: subfinder/amass passive, crt.sh CT, dnsx, RDAP/WHOIS, RIPEstat ASN; attribution = weighted evidence (cert org/SAN, WHOIS org, ASN, shared analytics IDs, favicon hash) + LLM tie-breaker with confidence. Low risk.
3. Infra/ports: Shodan InternetDB (free, passive) per IP, tlsx, cdncheck for CDN/WAF/DNS provider. No port scanning of AU or vendors.
4. Web/API inventory 10: httpx on public pages; passive API discovery from JS bundles, OpenAPI/GraphQL strings, Wayback/CommonCrawl URLs. THIN on au.bank.in by design → full depth shown on our own authorised lab domain (seeded UAT/dev hosts, Swagger, GraphQL).
5. Tech/version 10: httpx tech-detect (Wappalyzer fingerprints) + headers + InternetDB CPEs, normalised to CPE with evidence + confidence. Low risk.
6. CVE accuracy 10 + AI/ML 10: NVD CPE match + OSV, enriched CVSS/EPSS/KEV; LLM applicability judge (applies / not / unknown + evidence + confidence) scored on a hand-labelled eval set to prove false-positive reduction. Medium risk; this is the AI story.
7. Env classification 5: rules on hostname tokens, headers, titles, certs, robots + small classifier; LLM only for ambiguous cases. Low risk.
8. Third-party 10 + risk 10: CNAME/NS/MX/SPF, script srcs, CSP, app manifest SDKs → vendor nodes; synthetic register (research/synthetic-vendor-register.csv) adds journeys and customer counts; deterministic risk score + blast-radius = our differentiator.
9. Monitoring 5 + dashboard 5: BullMQ scheduled re-scans, snapshot diffs ("what changed"), Next.js + Cytoscape graph; Postgres for everything. Plan: W1 discovery/attribution/infra/diff, W2 tech/CVE judge/env/API, W3 third-party graph/risk/dashboard/demo snapshot.
10. Risks: W3 slips first solo (a second person owning dashboard + lab de-risks it); passive-only caps API depth on real AU assets; any real finding is reported privately and redacted per boardroom/rules.md.

CISO passive limits (accepted by CTO): dnsx resolves only passively discovered names (no wordlists/permutations); httpx = one rate-limited GET to each host's homepage with honest UA, no path guessing, nuclei/naabu off; JS/Wayback API endpoints listed, never called; UAT/dev hosts recorded, logins never touched. Active depth only on our lab domain.
