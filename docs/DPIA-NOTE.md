# DPIA note — prototype only

This note records the privacy design of the hackathon prototype. It is not a completed Data Protection Impact Assessment, not legal advice, and not evidence that AU has approved the processing.

## What the prototype processes

Synthetic caller lines, synthetic account facts, and text or microphone audio the operator chooses to send. Official customer records are not loaded. The mock bank, OTP delivery, caller-ID match and AU 0101 approval are labelled simulated or mock.

## Purpose

Demonstrate a multilingual inbound voice agent whose proposals are checked by a deterministic policy gateway before any simulated bank action or spoken confirmation.

## Minimisation

- Keypad digits go to the gateway and are not written into transcripts, model context, or audit payloads.
- The model sees scrubbed text. It does not see the mock SMS code.
- Handoff packets carry last-4 and a masked summary, not a full card number, PIN, CVV or OTP.
- Raw audio is not stored by the prototype by default. Cloud ASR, when selected, receives the turn's audio before scrubbing can see a spoken secret. That residual risk is why a spoken code is invalidated.

## Consent and erasure

The call opens with a recording disclosure. If the caller withdraws consent or asks to stop recording, automated processing stops and the call is transferred to a person. An authenticated erasure endpoint removes transcript content and pseudonymous analytics. Masked security events needed to show that a refusal happened are kept with the local audit chain.

A minimal pre-call notice/consent surface also exists (`GET /api/privacy/notice`, `POST /api/privacy/consent`, web `ConsentNotice`): the caller can grant consent for named purposes or record a withdrawal before starting a call. Grants/withdrawals are written to the audit log only in pseudonymised, purpose-limited form (`dpdp_consent_recorded`). This is a prototype recording of the choice — not a certified DPDP consent-manager flow, the subject's identity is not verified on that channel, and the recorded choice does not programmatically gate call start (the in-call spoken disclosure and withdrawal handling remain the operative controls).

### Retention vs erasure rule (S13)

| Data | On validated erasure request | On 90-day TTL expiry | Retained |
|---|---|---|---|
| Masked interaction transcript | Wiped (`[ERASED_UNDER_DPDP]`) | Wiped (`[EXPIRED_BY_RETENTION_TTL]`) | — |
| Pseudonymous analytics link (`customer_pseudo_id`) | Nulled | Nulled | Anonymised interaction row (counts/outcome only) remains |
| Cross-call case records | Deleted | Deleted after 90 days | — |
| In-memory open-call surfaces (transcript, handoffs, `lastHeard`, turn history) | Scrubbed | n/a | — |
| Masked security audit events (e.g. `secret_spoken`, consent/erasure records) | **Retained** | **Retained** | Hash-chained entries + HMAC anchor kept for chain integrity over the deployment legal retention period |
| Latency spans (timings + hashed call ref at the API) | Retained (no transcript/customer link) | Retained | Operational telemetry |

The prototype keeps the local chain/anchor indefinitely; the actual legal retention period, and whether chain retention satisfies a given erasure request in a regulated deployment, are decisions for AU's DPO/counsel — this note is not legal advice. Backups made with `scripts/encrypted-backup.mjs` (AES-256-GCM, key from env) are point-in-time encrypted copies: restoring one re-introduces erased data as of the backup time, so restore must be followed by re-running erasure/TTL purge before use.

## What this prototype does not do

- It does not store a voiceprint.
- It does not move money, change KYC, or raise a limit on voice.
- It does not encrypt the live local SQLite files at rest. (An AES-256-GCM encrypted backup/export CLI exists — `scripts/encrypted-backup.mjs encrypt|decrypt`, key from the `AUREKA_BACKUP_KEY` env var; restore = stop server, decrypt, `npm run verify-chain`, re-run erasure/TTL purge, restart.)
- It does not pin logs to an India region.
- It does not notify a regulator. A real deployment would need AU's DPO, a vendor DPA, and a residency decision before any customer audio is sent to a speech vendor.
