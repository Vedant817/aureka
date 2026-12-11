# AUreka Prototype — Security Controls (RBI / DPDP mapping)

Prototype scope: simulated bank, synthetic data, no production integration. This maps the
controls actually implemented in this codebase to RBI and DPDP Act 2023 principles. It is a
prototype control mapping, not a compliance certification.

| Principle / source | Control in AUreka (implemented) | Evidence |
|---|---|---|
| RBI outsourcing / IT governance — deterministic policy enforcement, model cannot bypass | LLM emits only a typed intent proposal; deterministic TypeScript gateway authorizes/refuses/transfers; bank confirms before any success is spoken | `packages/gateway/src/gateway.ts`; attack sets in `packages/gateway/test/` + hash-locked held-out sets |
| RBI customer authentication — intent-scoped assurance | Caller-ID (mock) + gateway-generated OTP on secure keypad; OTP scoped per intent ("read FD" ≠ "block card"); fraud journey single OTP scoped to read+block with irreversibility warning + two confirmations | `packages/gateway/src/otp.ts`; voice journey tests |
| Never collect secrets outside approved flow | PIN/password/CVV/OTP never requested on voice; keypad digits go keypad→gateway only, never ASR/LLM/TTS/transcripts/logs/analytics/screenshots; spoken OTP is scrubbed, invalidated, caller redirected to keypad (Rule 4) | `apps/web/test/audio-privacy.test.ts`; gateway scrubber tests |
| RBI data protection — masking & minimisation | Last-4 only spoken/stored in transcripts; field-minimised bank reads; scrubbed text before LLM/TTS; no voiceprints | `packages/bank/src/mockBank.ts` read methods; scrubber tests |
| Auditability & non-repudiation | Per-interaction hash-chained audit log + external HMAC anchor file; `verify-chain` in CI/local gate; tamper simulation endpoint detects DB-only edits | `packages/audit/src/*`; `npm run verify-chain` |
| DPDP Act 2023 — purpose limitation & minimisation | Synthetic data only in prototype; no real personal data; provider calls carry scrubbed text; usage ledger records no request text/keys/customer IDs | `packages/voice/src/quotaClient.ts` |
| DPDP — retention & erasure | Retention TTL + erasure endpoint/functions in audit store (`AUREKA_DPDP_RETENTION_DAYS`, default 180) | `packages/audit/src/sqliteStore.ts` |
| DPDP — breach/accuracy honesty | No success spoken without verified bank outcome; ungrounded figures refused (numeric validator against cited chunk); SIMULATED/MOCK explicitly labelled everywhere | `packages/kb/src/validator.ts`; UI provenance pills |
| Operational resilience | Kill switch (normal/info_only/human_only), circuit breakers on providers, supervisor restart/backoff, global handlers keep serving, /ready health split | `apps/server/src/*`; `scripts/supervise.mjs` |
| Free-tier / no-billing safety | Hard ledger caps per provider (units + calls), 429/402 trips breaker, keys only from env, secret scan + leakage gate before commit | `quotaClient.ts` `serviceLimits`; `scripts/scan-secrets.mjs` |

## Known gaps (honest)
- Encryption at rest: **not implemented** (plain SQLite) — platform/storage control required before any sensitive deployment.
- Audit anchor is a separate local HMAC file, not independent WORM/RFC 3161 timestamping.
- Cloud ASR may hear a spontaneously spoken OTP before scrubbing can act (documented in `docs/KNOWN-LIMITATIONS.md`); keypad path is fully separated and tested.
- Providers share a Node process (no OS/network sandbox); no production CBS/partner integration exists in this prototype.
- DPIA note: `docs/DPIA-NOTE.md`. Full limitation list: `docs/KNOWN-LIMITATIONS.md`.
