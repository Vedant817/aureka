# Dependency audit, 13 December 2026 IST

The 6 Dec triage recorded 1 critical, 3 high and 8 moderate package findings. The 13 Dec clean-room install surfaced a new high advisory in ExcelJS's `unzipper` dependency. The current production audit reports **6 moderate, 0 high, 0 critical** after the scoped override. The historical triage is in `evidence/npm-audit-triage.json`.

## Fixed

| Dependency/path | Scope and reachability | Change |
|---|---|---|
| @fastify/static 8.3.0 | Production HTTP static serving; route/path canonicalisation bypasses matter even though private operator APIs are separate and there are no private files intentionally served from the web root. | Upgrade to 11.0.0. Published package metadata still declares Fastify 5.x compatibility. Static routing remains covered by API and real Edge E2E checks. [Advisory](https://github.com/advisories/GHSA-83w8-p2f5-377r), [release](https://github.com/fastify/fastify-static/releases/tag/v11.0.0). |
| Zod 3.25.76 | Production bank input/proposer validation; oversized constrained-collection memory exhaustion is security relevant. | Upgrade bank/gateway to 4.6.7. Replace the removed AnyZodObject type assertion with direct common object shape access; no accepted fields, expected intent or policy output was changed. [Advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), [migration](https://zod.dev/v4/changelog). |
| unpdf 0.12.1 -> optional canvas -> @mapbox/node-pre-gyp -> tar 6.2.1 | Production **optional install/build chain**, not dev-only. Tar and pre-gyp were absent from the inspected Windows installation, but other installations could install them; therefore not dismissed as harmless. | Upgrade unpdf to 2.2.3, removing that optional legacy chain from the lock. Real PDF extraction is exercised using the imported UC3 problem-statement PDF; this does not substitute for the missing official KB pack. [Upstream](https://github.com/unjs/unpdf). |
| glob/minimatch under the static plugin | Production dependencies of static asset handling; older supported versions carried additional glob/regex issues. | New static dependency graph resolves patched versions. The remaining legacy glob instance belongs to ExcelJS's older archive paths below. |
| ExcelJS → `unzipper` | The resolved dependency was within the affected range. | Override ExcelJS's archive dependency to `unzipper` 0.12.5. Workbook ingestion keeps using ExcelJS 4.4.0. [GitHub advisory](https://github.com/advisories/GHSA-2756-j7rr-9464) |

## Remaining: six moderate production-transitive package findings

None is labelled “dev-only”: these packages are installed through the production ExcelJS dependency. Their affected operations are **not reached by the current application entry points**, as traced below. This is a scoped reachability assessment, not a guarantee for arbitrary future ExcelJS use.

| Remaining packages | Affected operation / current call path | Exact reason deferred |
|---|---|---|
| exceljs, archiver, archiver-utils, zip-stream, glob | Legacy archive-writing/glob expansion chain. Current bank ingestion in `packages/bank/src/loader.ts` calls `wb.xlsx.readFile(abs)`, which buffers then loads XLSX via JSZip; no application route accepts a caller glob/ignore pattern. Archiver is used by ExcelJS's streaming writer, not this loader. | The residual glob advisory concerns absolute ignore patterns with braces in root/cwd. This application invokes none of those patterns. Moving legacy glob 7 to 14/15 would break its callback API; npm's suggested ExcelJS 3.4.0 “fix” is a major downgrade, not an accepted safe migration. Keep the operator-only loader and reassess before adding archive export or user-controlled filesystem patterns. [Glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g). |
| uuid 8.3.2 | Advisory affects v3/v5/v6 with a supplied output buffer. ExcelJS imports only `v4` in `lib/xlsx/xform/sheet/cf-ext/cf-rule-ext-xform.js`, with no custom buffer. | The affected routines are not called. A targeted 11.1.1 override/update was investigated (its CJS v4 export is compatible), but npm 11.8.0's workspace resolution retained 8.3.2 as shown by `npm ls`; the unapplied override was removed rather than claiming a fix. [Advisory](https://github.com/advisories/GHSA-w5hq-g745-h8pq). |

The loader is a local operator CLI. Acceptance included the supplied BharatVoice workbook and KB in an isolated database. Arbitrary-file safety remains unverified.

## Re-verification — 17 December 2026 (S11)

`npm audit` re-run (npm 11.20.0, Node v26.12.1) reports the same state: **6 moderate, 0 high, 0 critical** — `exceljs`, `archiver`, `archiver-utils`, `zip-stream`, `glob`, `uuid` (all production-transitive via ExcelJS; reachability assessment unchanged from the table above).

- `npm audit fix --dry-run` (no `--force`): **0 added, 0 changed, 0 removed**. The only fix npm offers is ExcelJS 3.4.0, a major downgrade — not applied.
- The `uuid` 11.1.1 nested override under `exceljs` was re-tried: workspace resolution again retains `uuid@8.3.2` and marks the tree `invalid`, so the override was reverted byte-for-byte (`package.json`/`package-lock.json` unchanged) rather than shipped as a broken tree.
- No other override was applied. The six moderate findings therefore **remain open**, with the same scoped reachability rationale as above. Reassess if a patched ExcelJS line or a safe `glob`/`uuid` resolution appears; do not use `--force`.

Full workspace typecheck and existing bank, KB, gateway, voice, server and web tests pass after the API/type adaptations. Generated ownership/declaration tests (144 variants, seed `0x581c2a97`) continue enforcing strict subject handling after the Zod upgrade. No expected output or frozen input was edited. Final browser/aggregate checks and code-review findings are recorded in REVIEWS.md and the completion report.
