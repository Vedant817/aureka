# Innovation backlog readouts (I11, I12, I13, I15, I18)

Stand-alone scripts that read the existing audit/friction SQLite store **read-only**
(`apps/server/data/aureka.db` by default; override with `--db` or `AUREKA_DB_PATH`).
They do not change server or package source, and their outputs contain masked references only.

| Item | Script | Command | Output |
|---|---|---|---|
| I12 business-impact readout | `scripts/business-readout.mjs` | `node scripts/business-readout.mjs` | `docs/evidence/business-readout.{json,md}` |
| I13 fraud follow-up receipt | `scripts/fraud-followup-receipt.mjs` | `node scripts/fraud-followup-receipt.mjs [--session SID] [--all]` | `docs/evidence/fraud-followup-receipt.{json,md}` |
| I18 post-call receipt (en + hi) | `scripts/call-receipt.mjs` | `node scripts/call-receipt.mjs [--session SID] [--lang en\|hi\|both]` | `docs/evidence/post-call-receipt-sample.{json,md}` |
| I15 friction → KB proposals | `scripts/friction-kb-proposals.mjs` | `node scripts/friction-kb-proposals.mjs` | `docs/evidence/friction-kb-proposals.{json,md}` |
| I11 judge attack mode + hashes | `scripts/judge-attack-mode.mjs` | `node scripts/judge-attack-mode.mjs [--write-doc]` | `docs/final/JUDGE-ATTACK-MODE.md` |

Shared read-only helpers live in `scripts/lib/audit-store.mjs`. Tests are in
`scripts/test/{business-readout,fraud-followup-receipt,call-receipt,friction-kb-proposals,judge-attack-mode}.test.mjs`
and run with `npm run test:tooling`.

## What is measured vs. not

- **Measured from stored fields:** containment (no human transfer), transfer reasons,
  clarification turns, repeat contacts, completion, p95 latency spans, unresolved intents,
  fraud-report actions/references, and the KB-miss clusters.
- **Not derivable from the store:** cost per resolved call (no cost/price/INR field anywhere),
  scam-pause precision (no human-confirmed labels), handoff setup minutes (no accepted-handoff
  timestamps), callback/SMS delivery status (no delivery events), and formal dispute acceptance.
  Each report says so explicitly instead of estimating silently. The only cost figure is a
  clearly labelled **assumption memo** from `docs/final/BUSINESS-CASE.md`.
- **Pilot targets** in the I12 report are copied from the 90-day pilot design in
  `docs/final/BUSINESS-CASE.md`; the demo store has no matched baseline, so none is marked met.

## Human approval

`friction-kb-proposals.mjs` never applies a change. Every proposal is
`PENDING_HUMAN_APPROVAL` with `applied: false`. After approval, KB changes go through
`npm run kb:load -- <folder>` and a fresh regression run.
