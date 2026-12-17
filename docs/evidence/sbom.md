# SBOM summary

`sbom.json` is generated offline from `package-lock.json` by `node scripts/sbom.mjs` (281 packages: 160 prod, 121 dev; license known for 281, unknown for 0) and can be re-verified with `node scripts/sbom.mjs --check`. It carries no CVE or audit status: run `npm audit` separately, and see `docs/DEPENDENCY-AUDIT.md` for the tracked moderate transitive findings and their reachability assessment.
