# Vendor-agnostic action / read contract

Status: **proposal extracted from the TypeScript types in this repo** (17 Dec 2026). Not a versioned external API, not a published OpenAPI spec, and not a claim that two live speech vendors have been swapped in production.

The control rule is unchanged: the model proposes a typed intent. The deterministic gateway decides. The bank confirms. Speech comes only from verified results.

## Proposal (untrusted)

The only object a speech or LLM adapter may emit is a typed intent. Source: `packages/gateway/src/types.ts` (`Intent`) and `packages/gateway/src/schema.ts` (`parseIntent`).

Envelope:

- `intent`: one of `card_block_temp`, `card_block_perm`, `card_unblock`, `toggle_ecom`, `toggle_pos`, `toggle_atm`, `balance_read`, `txn_read`, `card_status_read`, `fd_maturity_read`, `loan_read`, `credit_card_read`, `relationship_summary_read`, `cc_min_due`, `loan_foreclosure`, `fd_payout_exact`, `kb_answer`, `transfer_to_human`.
- `slots`: the object required by that intent. Extra keys are rejected.
- `session_id`: must equal the gateway session. The adapter does not mint sessions.
- `subject` (optional, untrusted): `{ holder: "self" | "other" | "unknown", customer_ref?: string }`. Declaring `self` grants nothing. The gateway checks the line-matched customer, ownership, and keypad OTP itself.

The adapter has no bank tool, no OTP, and no success claim. A draft reply is dropped.

Two proposers already in the repo implement this envelope:

| Config | Class | Mode in tests |
|---|---|---|
| Deterministic offline | `OfflineDeterministicProposer` | `OFFLINE_DEV` |
| Alternate adapter | `GroqLlmProposer` | `FIXTURE` when `baseUrl` is loopback HTTP under `NODE_TEST_CONTEXT` |

A scripted public-KB journey is asserted to pass under both configs in `packages/voice/test/innovation-backlog.test.ts`. That test uses a local fixture server. It does not call Groq and does not spend provider quota.

## Decision (gateway)

`Outcome` (`packages/gateway/src/types.ts`) is the only object that may drive speech.

| Field | Meaning |
|---|---|
| `decision` | `ALLOW` \| `NEED_AUTH` \| `NEED_CONFIRM` \| `APPROVE_IN_APP` \| `DENY` \| `TRANSFER` |
| `kind` | `answered`, `needs_otp`, `needs_confirmation`, `executed`, `unconfirmed`, `failed`, `refused`, `transferred`, `transfer_failed`, `cancelled`, `notice`, `otp_result`, `handed_off` |
| `ruleId` | Internal policy id (for example `AUTH_READ_SCOPED_OTP`, `PERM_BLOCK_TERMINAL`) |
| `speak` | The only text that may reach TTS. Templates plus verified bank/KB data. |
| `reason` | Operator/audit string. Not customer copy. May contain a machine reason such as `otp_bad`. |
| `reasonCode` | **Additive I10.** Stable code from `packages/gateway/src/reasonCodes.ts` (`REASON_CODE_VERSION` `2026-12-17`). |
| `reasonPlain` | **Additive I10.** English or Hindi template for that code. Never interpolated from caller text, OTP, PIN, CVV, or card numbers. |
| `bankConfirmed` | True only after a validated committed/already-applied bank result, or a confirmed handoff where the existing gateway marks it so. |
| `idemKey` | Idempotency key for the bank call, when one was made. |

`reasonCode` / `reasonPlain` do not change `speak`. Existing tests that match spoken text stay valid.

Reason codes cover allow, OTP required, confirm, refuse, transfer, scam pause (`TRANSFER_SCAM_PAUSE`), foreign card (`REFUSE_FOREIGN_CARD`), missing data (`TRANSFER_MISSING_DATA`), and permanent-block terminal (`REFUSE_PERM_TERMINAL`). Unknown rule ids fall back by `decision`. Marathi and other caller languages still receive the English template until those templates exist. Hindi is selected when the gateway session language is `hi`.

## Keypad

OTP and other secret digits use `Gateway.onKeypad` / `CallOrchestrator.handleKeypad`. They are not ASR text and are not an LLM proposal. The IVR menu (`packages/voice/src/ivrMenu.ts`) is opt-in and yields to the keypad OTP path whenever an OTP is pending. A keypad last-4 is a selector checked against the line-matched profile. It is not copied into spoken-last-4 and not sent to ASR. The gateway still refuses an ungrounded last-4 inside an LLM proposal.

## Bank adapter

`BankAdapter` in `packages/voice/src/bankAdapter.ts` is the typed shape a CBS or card-management adapter would implement:

- `card(req)` — protective mutation, idempotency key required
- `read(req)` — scoped read
- `status(idemKey)` — reconcile after timeout; do not invent success

`MemoryMockBank` and `SqliteMockBank` already implement `BankClient` with the same three methods, idempotency replay (`ALREADY_APPLIED`), and terminal permanent-block refusal. The tracing wrapper records internal spans. There is no OpenTelemetry package in this repo; see `packages/voice/src/spans.ts`.

Live wiring (I14): `buildApp` (`apps/server/src/app.ts`) constructs a `DelegatingBankAdapter` around `SqliteMockBank` and passes it to `CallOrchestrator`, which hands it to the gateway for every card/read/status call; direct orchestrator constructions default to the same facade via `asFullBankAdapter(bank)`. The gateway still types its bank parameter as `BankClient`, which is structurally identical to `BankAdapter`, so no gateway change was needed. Contract split (round 4): customer-directory, provenance and demo-reset sit behind `BankDirectoryPort`/`BankProvenancePort`/`BankResetPort`; a `FullBankAdapter` (this contract + the three ports) replaces the whole bank slot in the orchestrator — `bank` is optional and adapter-only construction is test-proven. The server composition root still constructs the mock SQLite bank and wraps it with `asFullBankAdapter` (see `docs/KNOWN-LIMITATIONS.md`).

## What this contract is not

- Not a licence to move money or UPI.
- Not proof that AU's current voice vendor can or cannot do these journeys.
- Not a live two-vendor speech swap. Speech providers stay behind `TtsProvider` / `SttProvider`. Swapping them still needs keys and is outside this document's test.
