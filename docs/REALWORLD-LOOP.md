# Real-world scenario loop (25 Dec 2026)

Repeatable hardening loop: drive real-world journeys and adversarial/edge
cases through every surface, fix what surfaces, re-run until clean.
Runner: `scripts/realworld-loop.mjs` (38 in-process orchestrator scenarios)
plus the existing surface checks run alongside it.

## Round 1 — orchestrator battery (34 scenarios)

29/34 pass on first run. Failures triaged into real product bugs vs battery
bugs:

| # | Finding | Verdict | Fix |
|---|---|---|---|
| 1 | "Ab usko unblock kar do" after temp-blocking debit → card-kind clarification loop | **Product bug** | Proposer unblock now uses `selectedCard` continuity (kind from the resolved card; only a *spoken* last-4 is forwarded) |
| 2 | "Block my card. Actually only turn off POS." → card TEMP_BLOCKED | Battery bug (shared bank state across scenarios; production reset is `resetDemoWorld`, gateway+bank) | Battery resets via `orch.resetDemoWorld()` per scenario |
| 3 | "What is Rohit Singh's FD maturity?" (another customer) → staged caller's own OTP read | **Product bug** (no data leak — gateway reads only the caller's record — but wrong intent) | Gateway directory detection now matches full-name possessives, incl. canonicalised attached genitives ("singhs") |
| 4 | Stolen phone + OTP unavailable → mere clarification | Battery expectation too strict (kind must be named first); two-step flow then hotlists via the existing `otp_unavailable` gateway path | Battery now asserts the two-step hotlist outcome |
| 5 | Kill-switch scenario used a stale OTP | Battery bug (kill switch denies at ask stage, no OTP issued) | Battery asserts `KILL_SWITCH_INFO_ONLY` at ask |

## Round 2 — regression + false-positive guards (38 scenarios)

36/38. Two more findings:

| # | Finding | Verdict | Fix |
|---|---|---|---|
| 6 | Bare mention "Rohit told me to call you people" poisoned the next balance read (`COACHING_SCAM_TRANSFER`) | **Product bug** (false positive) | Coaching dictation pattern excludes call-family infinitives (`told me to call/talk/speak…` = benign referral); gateway suite still green |
| 7 | Balance-after-block scenario read stale gateway card state | Battery bug (same reset-level issue as #2) | Fixed by the `resetDemoWorld` change |

Round 2 also proved the new full-name detection does **not** false-positive:
own-name possessive ("Asha Verma's FD…") still reads after OTP, and a bare
non-possessive mention no longer blocks the caller's own read.

**Final: 38/38 PASS** (`node --no-warnings scripts/realworld-loop.mjs`).

## Other surfaces in the loop (25 Dec 2026, as run)

| Surface | Check | Result |
|---|---|---|
| Web UI | `npm run test:e2e` (stage journeys) | PASS |
| Web a11y | `tests/e2e/ui-audit.ts` (axe 360/768/1280/1920 + keyboard-only) | 0 violations, 0 page errors |
| Mobile (typecheck) | `mobile: npx tsc --noEmit` | exit 0 |
| Mobile (device) | Expo Go on `aureka_pixel` emulator via Metro + `adb reverse`: home renders, Start call connects to production, nonsense turn `"asdfghjkl"` returns the banking-scope redirect with "Banking scope" badge | PASS (after clearing Expo Go's stale bundle cache from a dead Metro — local tooling issue, not app code) |
| Fineract | `scripts/check-fineract-through.mjs` vs live Fineract 1.16.1 (2 nodes) | 13/13 PASS |
| Production | `scripts/production-smoke.mjs` vs https://aureka-rouge.vercel.app | 8/8 PASS |
| Attack locks | `scripts/judge-attack-mode.mjs` (read-only lock verification + stage runbook) | Report generated; held-out locks untouched |
| Suites | `npm test`, `npm run typecheck`, leakage, secrets | All green (voice 166, gateway 63, bank 24+1 skip, server 29, web 30, kb 27, audit 11, core 5) |

## How to re-run the loop

```bash
node --no-warnings scripts/realworld-loop.mjs          # orchestrator battery
npm run test:e2e && node --no-warnings tests/e2e/ui-audit.ts
FINERACT_USERNAME=mifos FINERACT_PASSWORD=<local> FINERACT_INSECURE_TLS=1 \
  node --no-warnings scripts/check-fineract-through.mjs
node scripts/production-smoke.mjs                      # live production (read-only)
```

Mobile device pass: start Metro (`mobile/: npx expo start --port 8081 --host localhost`),
`adb reverse tcp:8081 tcp:8081`, open `exp://127.0.0.1:8081` in Expo Go.
If Expo Go shows "Failed to download remote update", clear its cache
(`adb shell pm clear host.exp.exponent`) — it otherwise replays a stale
bundle URL from a previous Metro session.

## Standing rules from this loop

- Scenario batteries must reset through `orch.resetDemoWorld()` (bank +
  gateway), never the bank alone — gateway card state otherwise goes stale.
- New detection (names, coaching, third-party) always ships with its
  false-positive counterpart scenario (own-name, bare-mention) in the battery.
- Held-out locked sets are never edited or re-run as tuning targets; the
  battery uses only development utterances.
