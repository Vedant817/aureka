# Roadmap (EASM) gap analysis — honest status

Status: **analysis only, 18 Dec 2026**. No code was changed for this document, no
external system was scanned or probed, and no EASM capability is claimed.
Source for the roadmap side: the summary supplied with this task ("AU BANK
HACKATHON | PRODUCT ROADMAP": External Attack Surface Management / risk
intelligence, Phases 0–6, workstreams A–H, evaluation gates, guardrails).
No copy of that roadmap exists in this repo (no `*ROADMAP*` file), so phase
names below are paraphrased from that summary — verify against the source
roadmap text before using them for planning. Repo-side claims are cited.

## 1. Verdict

- **Different problem statement.** This repo is AUreka, AU Small Finance Bank ×
  HackerEarth Use Case 3 (UC3): a multilingual inbound voice banking agent —
  "The LLM proposes; a deterministic TypeScript gateway decides; the simulated
  bank confirms" (`README.md:3-7`). The built architecture is a voice pipeline
  (microphone → ASR → scrubber → typed proposal → gateway → simulated bank /
  BM25 KB → approved TTS), with no EASM subsystem in the diagram
  (`docs/ARCHITECTURE.md:5-29`).
- **AUreka does not implement EASM discovery, CVE mapping, or threat/dark-web
  intelligence.** There is no asset-discovery collector, no tech/version
  fingerprinting of external assets, no CVE/NVD/KEV matching, and no
  dark-web/threat-intel source in the built code. The architecture claim audit
  lists what is implemented/partial/not-built for the voice product; EASM
  items appear only as a documented alternative (next bullet), not as build
  evidence (`docs/ARCHITECTURE.md:33-105`).
- **This was a recorded decision, not an oversight.** EASM was considered as
  "Alternative A: UC4 external attack surface management (documented, then
  eliminated)" — passive CT/DNS, ASN/WHOIS attribution, tech fingerprinting
  and CVE mapping were described, then rejected because the differentiator
  covered only ~20–30% of UC4 weight, the rest was commodity recon, and
  passive-only legal limits cap CVE accuracy (`docs/final/AUreka-idea-doc.md:821-838`).
  The decision record picks the voice agent and marks EASM "documented and
  eliminated" (`docs/boardroom/ceo-decision.md:2`).
- **Rebuilding as EASM is out of scope for the current submission.** Deadline
  in repo docs: **20 Dec 2026 18:29 UTC (23:59 IST)**, internal freeze 19 Dec
  23:59 IST (`docs/prototype/STATUS.md:7`). Current acceptance is explicitly
  incomplete: "local browser workflows work, but strict regression gates
  remain red" (`README.md:5`). Spending the remaining window on a different
  problem statement would abandon the UC3 submission, not complete it.
- **Guardrail alignment already in repo:** no active scanning of AU or any
  third party (`docs/AGENTS.md`, Working agreements); prototype scope is
  simulated bank / synthetic data with no production integration
  (`docs/prototype/SECURITY.md:3-6`). Any future EASM effort inherits those
  limits (see §3).

## 2. Roadmap-to-repo mapping

Labels: **Already evidenced** = implemented in AUreka for its own problem;
**Partial analogue** = a related mechanism exists but is *not* an EASM
implementation — do not relabel it as one; **Net-new if pursued** = nothing
equivalent exists. No workstream below is "already evidenced" *as EASM*.

### 2.1 Phases 0–6 (grouping paraphrased from the supplied summary)

| Phase (supplied summary) | Status | Evidence / limit |
|---|---|---|
| 0 — Foundations: authorised scope, guardrails, evaluation baseline | **Partial analogue** | Honest-status and gate discipline exist for UC3: frozen first runs kept separate from regression (`README.md:55-67`), simulated/synthetic labelling (`docs/prototype/SECURITY.md:3-6`), no-active-scanning rule (`docs/AGENTS.md`). An authorised-scope register for external assets, and EASM evaluation metrics, do **not** exist — net-new (§3). |
| 1 — Asset discovery (A) | **Net-new if pursued** | No discovery collector in the built architecture (`docs/ARCHITECTURE.md:5-29`). Discovery appears only in design/research docs for the eliminated alternative (`docs/final/AUreka-idea-doc.md:825-830`). |
| 2 — Web/API + tech/vulnerability intel (B, C) | **Net-new if pursued** | AUreka serves its own web/API for calls; that is product serving, not external web/API inventory or fingerprinting. No CVE matching exists (see C below). |
| 3 — Supply-chain + vendor security (D, E) | **Partial analogue** | Own-dependency audit and provider-contract analogues only (D, E below). No vendor SBOM ingestion, questionnaire/SOC 2 intel, or vendor risk scoring. |
| 4 — Threat / dark-web intel (F) | **Net-new if pursued** | Nothing exists: no threat-intel or dark-web source, lawful or otherwise, in the built system. |
| 5 — Risk operations (G) | **Partial analogue** | Call-risk operations exist (gateway policy, kill switch, audit chain — G below). Asset/vulnerability remediation queues, ownership routing and CERT-In drafting *from EASM findings* do not. |
| 6 — AI explainability + evaluation gates / hardening (H) | **Partial analogue** | KB-answer provenance and reason codes exist (H below); locked-eval discipline exists (`README.md:55-67`). CVE-applicability explanation and EASM eval gates do not. |

### 2.2 Workstreams A–H

| Workstream | Status | Precise basis |
|---|---|---|
| A — Asset discovery | **Net-new** | No subdomain/DNS/CT/ASN enumeration code or data. Only the eliminated-alternative sketch (`docs/final/AUreka-idea-doc.md:825-830`). |
| B — Web/API intel | **Net-new** | No external web/API inventory, endpoint discovery or API fingerprinting. The repo's Fastify/Zod contracts are its own call APIs (`docs/ARCHITECTURE.md:51`). |
| C — Tech / vulnerability intel | **Net-new** | No tech/version fingerprinting of external assets and no CVE/NVD/KEV/EPSS matching. `npm audit` on *this repo's own* packages (D) is not asset vulnerability intel. |
| D — Supply-chain | **Partial analogue** | Evidenced for AUreka's own dependencies: production audit reports **6 moderate, 0 high, 0 critical**, with scoped overrides and a reachability rationale for the remaining ExcelJS-transitive findings (`docs/DEPENDENCY-AUDIT.md:3,15-24,26-34`); a root `package-lock.json` exists. **Limit:** no SBOM artefact or SBOM tooling is evidenced in the build — CycloneDX/Syft appear only as proposals in research docs (`docs/research/05-tech-options.md:40,60`). A lockfile is not an SBOM and neither is vendor supply-chain intel. |
| E — Vendor security | **Partial analogue** | Evidenced: a vendor-agnostic proposer/bank-adapter contract extracted from repo types (`docs/prototype/VENDOR-CONTRACT.md:1-6,53-63`), with the explicit limit that it is not a live two-vendor swap (`docs/prototype/VENDOR-CONTRACT.md:65-69`); provider quota/budget guards (`README.md:7`; `docs/prototype/SECURITY.md:22`). **Limit:** no vendor-risk scoring, questionnaires, SOC 2/SBOM ingestion or blast-radius graph — those remain design-doc material for the eliminated alternative. |
| F — Threat / dark-web intel | **Net-new** | None exists. No source, collector, or lawful-access arrangement is implemented or contracted in this repo. |
| G — Risk ops | **Partial analogue** | Evidenced for voice calls: gateway outcomes `ALLOW/NEED_AUTH/NEED_CONFIRM/APPROVE_IN_APP/DENY/TRANSFER` (`docs/ARCHITECTURE.md:52`; `docs/prototype/VENDOR-CONTRACT.md:33-44`), kill switch `normal/info_only/human_only` (`docs/ARCHITECTURE.md:65`), tamper-evident hash chain + local HMAC anchor (`docs/ARCHITECTURE.md:83-84`), and an incident-packaging **aid** that is explicitly "not a filing" (`docs/prototype/SECURITY.md:17,25`). **Limit:** this is call-risk ops, not asset/vulnerability risk ops; the anchor is a local file, not independent WORM/RFC 3161 (`docs/KNOWN-LIMITATIONS.md:10`). |
| H — AI explainability | **Partial analogue** | Evidenced for KB answers: "Why this answer?" panel with document/effective date/conditions/passage and conflicts flagged rather than guessed (`README.md:21-22`; `docs/prototype/SECURITY.md:19`), numeric/source grounding (`docs/ARCHITECTURE.md:49`), and stable gateway `reasonCode`/`reasonPlain` fields (`docs/prototype/VENDOR-CONTRACT.md:40-47`). **Limit:** explainability for denial paths is policy-panel text, not a formal reasons engine (`docs/prototype/SECURITY.md:19`), and none of it explains a CVE/risk score — that capability is net-new. |

Auditability/provenance analogues (hash chain, source citations with
`sourceUrl+fetchedAt` per KB chunk in `docs/prototype/STATUS.md:55`) are
transferable *discipline* for an EASM evidence schema. They are not EASM
evidence records and must not be cited as such.

## 3. If EASM were pursued as a separate effort — Phase 0 only

Phase 0 below is a **foundations plan using synthetic/passive material only**.
It deliberately contains no live-collection design. Anything requiring real
targets is listed under "requires written authorisation" and stays blocked
until that authorisation exists.

### 3.1 Authorised-scope register (format first, no real entries)

A register *template* (no real domains/IPs entered) with, per scope entry:

- [ ] `scope_id` and `asset_identifier` (domain/IP/ASN/app — to be filled only post-authorisation)
- [ ] `owner_org` and `owning_team`
- [ ] `authorisation_ref` (written instrument allowing collection; date + signatory role)
- [ ] `collection_mode_allowed` (`passive_public_source_only` default; anything active is out unless explicitly authorised)
- [ ] `exclusions` (assets explicitly out of scope)
- [ ] `data_handling` (retention, PII/leaked-credential stop-and-escalate rule, who may view raw findings)
- [ ] `valid_from` / `valid_to` (no open-ended scope)
- [ ] `status` (`draft` until signed; `draft` entries authorise nothing)

### 3.2 Synthetic seed asset data

- [ ] A small, clearly labelled synthetic estate (invented domains/vendors/
      components, e.g. `example-bank.invalid` style fixtures) with ground-truth
      labels: which assets exist, which vendor owns each, which component
      versions are "installed", which seeded findings are true/false positives.
- [ ] Seeded "CVE-like" records invented for the fixture (not real CVE IDs
      presented as real), so matching logic can be tested offline without
      touching any live feed target.
- [ ] The seed set is hash-locked before any evaluation run, mirroring this
      repo's frozen-set discipline (`README.md:57-67`) — first-run results are
      kept, fixes are not silently re-scored.

### 3.3 Asset identity + evidence schema (source / timestamp / confidence)

Minimum fields for every asset and every finding, so no claim can exist
without provenance:

- [ ] `asset_id` (stable, internal) + `asset_type` (domain/host/IP range/app/vendor/component)
- [ ] `identity_basis` (why this asset is believed to belong to the scope owner)
- [ ] `evidence[].source` (named source + retrieval reference; `synthetic_seed` in Phase 0)
- [ ] `evidence[].observed_at` (timestamp, with timezone; IST per repo convention)
- [ ] `evidence[].confidence` (bounded scale + one-line rationale; `unknown` is a valid value)
- [ ] `evidence[].raw_ref` (pointer to the retained raw record, not a paraphrase)
- [ ] `finding[].type` / `finding[].severity_basis` (why this severity, from which evidence)
- [ ] `finding[].applicability` (`applies` / `not_applies` / `unknown` — `unknown` must be reportable, never forced)
- [ ] `status` + `review_state` (unreviewed findings are labelled as such)

### 3.4 Evaluation baseline metrics (roadmap §4/§5 — thresholds TBD)

The supplied summary references evaluation gates in roadmap §4/§5; the numeric
thresholds are **not** in this repo and are not invented here. Baseline
metrics to define *before* any build, then measure only on the synthetic seed:

- [ ] Discovery precision/recall vs synthetic ground truth (found assets ÷ truth; false assets invented)
- [ ] Attribution accuracy (asset → owner/vendor) on labelled seed assets
- [ ] Tech/version detection precision, with `version_unknown` reported honestly
- [ ] CVE-applicability precision/recall and false-positive rate on seeded records (`applies` judgements only)
- [ ] Evidence completeness: % of findings carrying source + timestamp + confidence + raw reference (target definition is a Phase-0 decision, not a result)
- [ ] Analyst-agreement check: overlap between system top-N fix order and a human-ranked seed order
- [ ] Every metric reported as **Target / Estimate / As run**, per repo evidence rules — no metric may be reported from a design doc as a measurement

### 3.5 Requires written authorisation before any live collection

Nothing in this list is designed or started by this document. Each item needs
prior written authorisation naming the assets and the collection mode:

- [ ] Entering any real AU (or any third-party) domain, IP range, ASN or app identifier into the scope register
- [ ] Any passive collection against real assets (e.g. certificate-transparency,
      DNS, WHOIS or public-index queries *about* a real target's footprint)
- [ ] Any active probing of any kind (port/banner/version/vulnerability) — and
      exploitation is excluded by the roadmap guardrails outright, not merely
      gated: **no exploitation, ever, under this roadmap**
- [ ] Accessing any dark-web/threat-intel source (lawful sources only, with
      credentials/access terms agreed in writing; handling rules for real
      leaked credentials/PII agreed before first access)
- [ ] Ingesting real vendor material (SBOMs, questionnaires, SOC 2 reports)
      supplied under NDA/contract terms
- [ ] Retaining or sharing real findings outside the authorised owners
      (including any CERT-In/RBI filing — packaging aids are not filings,
      per `docs/prototype/SECURITY.md:25`)

## 4. Recommendation

- **Keep the AUreka submission as-is.** It is a UC3 voice-agent submission
  against a 20 Dec 2026 deadline (`docs/prototype/STATUS.md:7`) with strict
  gates still red (`README.md:5`); it must not be re-scoped, relabelled, or
  padded with EASM claims. The EASM alternative was already documented and
  eliminated on recorded grounds (`docs/final/AUreka-idea-doc.md:821-838`;
  `docs/boardroom/ceo-decision.md:2`).
- **Treat EASM as a separate future build**, starting from Phase 0 (§3) with
  synthetic data only. The transferable assets are discipline, not code:
  frozen/hash-locked evaluation sets, source+timestamp provenance, honest
  `unknown` states, and Target/Estimate/As-run labelling.
- **Minimal first artefacts if started** (checklists, nothing implemented):

  Scope register template fields:
  - [ ] `scope_id`, `asset_identifier`, `owner_org`, `owning_team`
  - [ ] `authorisation_ref`, `collection_mode_allowed`, `exclusions`
  - [ ] `data_handling`, `valid_from`, `valid_to`, `status` (default `draft`)

  Evidence schema fields:
  - [ ] `asset_id`, `asset_type`, `identity_basis`
  - [ ] `evidence[].source`, `evidence[].observed_at`, `evidence[].confidence`, `evidence[].raw_ref`
  - [ ] `finding[].type`, `finding[].severity_basis`, `finding[].applicability`
  - [ ] `status`, `review_state`

- **Explicit non-claims:** AUreka has no asset discovery, no web/API intel, no
  tech/CVE mapping, no dark-web intel, and no SBOM generation evidenced in the
  build. Partial analogues in §2 (own-dependency audit, vendor-agnostic
  adapters, gateway/audit ops, KB provenance) must not be presented as EASM
  implementations in any submission or demo.
