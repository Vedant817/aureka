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

## Round 3 — mobile OTP sheet, soak slope, CI artifacts (25 Dec 2026)

- **10k soak-slope inside the loop** (`LOOP_SOAK_CALLS` env, default 2000):
  10,000 scripted calls valid, audit chain OK (162,500 entries),
  RSS 122 → 370 MB end (max sampled 319 MB). Slope across runs:
  +88 MB @200 calls, +120 MB @2,000, +248 MB @10,000 — sublinear but
  still growing; ceiling assertions in the loop (end <500 MB, growth
  <300 MB) pass. Watch item for the always-on topology, not a proven leak.
- **Mobile OTP-keypad device journey** (Expo Go, `aureka_pixel`):
  Check-balance chip → call connected → OTP sheet auto-opens
  ("Enter 6-digit code · Sent to •••• 0001 · Read savings balance") →
  one digit tapped: `(1/6)` filled, verify still disabled →
  "Tap demo SMS" → balance bubble "rupees 48,250, ending 0451" +
  Verified chip. Screenshots captured this session.
  Tooling notes: an unrelated Metro on the same port (another project's
  bench-app) caused wrong-bundle failures until its recorded PID was
  stopped; Expo Go's element-inspector overlay and stale uiautomator
  hierarchies make screenshots the reliable ground truth on device.
- **CI artifact persistence:** bench + nightly jobs upload
  `bench-output.jsonl` (30d) and nightly `load-multi.json` +
  `soak-nightly.json` (90d) via `actions/upload-artifact`. Verified by a
  manual `workflow_dispatch` nightly run.

**Loop total: 39/39 PASS** (38 scenarios + soak-slope).

## Round 4 — DPDP/IVR/WS-audio/Tamil-smoke + trend persistence (25 Dec 2026)

Loop extended to **42/42 PASS**:

- **DPDP erasure**: fraud-dispute journey (C002, TXN-B02 surfacing) →
  `eraseCustomerData` + `forgetCaseForCustomer` → snapshot JSON contains
  no `TXN-B02` anywhere (transcript/turnsHistory/llmContext scrubbed).
- **IVR keypad menu**: invalid digit replays the menu prompt; `4` then
  `2` selects Hindi (`IVR_LANGUAGE_SELECTED`), `5` records a callback
  (`IVR_CALLBACK_RECORDED`), `1` stages the scoped balance OTP.
- **WS audio stream in-loop**: fake-streamer STT over a real socket —
  chunk-before-start error frame, `audio_stream_started` ack,
  `asr_partial` forwarded, `turn_result` (otp), keypad over the same
  socket, final `turn_result` with ₹48,250. 2 turn_results, no crash.
- **Tamil labelled smoke, strengthened**: Tamil balance ask may stage
  OTP or clarify, but must never answer the balance pre-OTP (asserted:
  pending ∈ {otp, clarification} and no ₹48,250 in speech). Tamil stays
  smoke-only per `docs/AGENTS.md` — no benchmarked journey is claimed.
- **Trend persistence**: `scripts/record-bench-trend.mjs` appends one
  JSON line per run to `docs/evidence/benchmark-trend.jsonl`; the nightly
  CI job runs it and commits the trend file back to main
  (GITHUB_TOKEN pushes don't retrigger workflows). First local record:
  bench health 438 RPS / turns 78 RPS p95 252 ms, load-multi 138 req/s
  480/480 turns 0 errors, soak 2000 calls RSS end 240 MB — variance vs
  earlier runs reflects machine contention during the loop, recorded
  as-is rather than cherry-picked.

## Round 5 — nightly 10k soak, RSS-slope guard, mobile FD journey (25 Dec 2026)

- **Nightly soak raised to 10,000 calls** (job timeout 40 min). Local
  10k reference: RSS 122→370 MB end, audit OK.
- **RSS-slope regression guard** (`scripts/check-bench-trend.mjs`): reads
  `benchmark-trend.jsonl`, compares the latest record's soak
  growth-per-1k-calls against same-source history (cross-machine baselines
  differ ~50% — local 60 vs CI 92.5 MB/1k observed; comparing across
  sources false-positives). Bound: max(1.5×prevMax, prevMedian+25).
  Proven both ways locally: real file → SKIP (CI baseline building,
  exit 0); synthetic 150 MB/1k record → SLOPE REGRESSION (exit 1).
  CI runs it after the trend commit-back step.
- **Mobile FD-maturity device journey**: Start call → typed Hinglish
  "Meri fixed deposit ki maturity date bataiye?" → OTP sheet
  ("Read Fixed Deposit maturity & balance", 0/6) → Tap demo SMS →
  verified bubble "15 Mar 2027… ₹2,00,000… 7.25%… indicative, TDS".
  (Device tooling note: a foreign Metro squatting :8081 was stopped by
  recorded PID; LAN-host Metro + fresh Expo Go cache is the reliable
  local setup.)

## Round 6 — DPDP/IVR/WS-degraded scenarios + mobile permanent-block journey (25 Dec 2026)

Loop extended to **42/42 PASS** (soak at default 2,000 in-loop; 10k proven
in round 3 + nightly CI):

- **HTTP DPDP verified-self erasure**: bare session id → 403; OTP-verified
  session + call token → 200 with erased rows > 0; same token against a
  different customer → 403.
- **IVR block-last4 full flow**: menu `2` → "last four digits" prompt →
  keypad `4821` → OTP staged → code → readback (confirm1) → "Yes" →
  debit card TEMP_BLOCKED with spoken confirmation.
- **WS degraded audio**: silence-only stream (empty transcript) produces a
  graceful turn, socket survives, subsequent utterance + keypad over the
  same socket completes the verified balance journey.
- **Tamil smoke strengthened**: pending must be otp-or-clarification and
  the balance figure must never appear pre-OTP.
- **Mobile permanent-block confirmation journey** (emulator, vs production):
  typed fraud ask → OTP sheet scoped "Fraud report: read suspicious txn
  & permanently block credit card ending 7305" → Tap demo SMS →
  ConfirmActionSheet **Step 1 of 2 · Review** (irreversibility + temporary-
  block alternative, Now/After table ACTIVE→PERM_BLOCKED) → **Step 2 of 2 ·
  Irreversible** ("Permanently block credit •••• 7305?") → confirmed →
  "permanently blocked. Reference BNK-…" + Verified chip, with the
  TXN-A05 readback visible in chat history. Screenshots captured.
  Environment note: a foreign Metro on :8081 (another project's
  `run:android`) caused wrong-bundle ANRs; AUreka now uses dedicated
  port 8082 + `adb reverse` for device passes.

## Round 7 — trend dashboard, mobile chip journeys, visual regression (25 Dec 2026)

- **Trend dashboard**: `scripts/build-trend-dashboard.mjs` renders
  `benchmark-trend.jsonl` into one self-contained HTML (sparklines for
  health/turn/load-multi RPS + soak growth/1k with the slope bound
  dashed). Nightly CI generates it after the trend commit-back and
  uploads `benchmark-dashboard-<run_id>` (90d) alongside the trend file.
  Rendered and eyeballed locally: bound 139 MB/1k, slope PASS.
- **Mobile chip journeys** (emulator, vs production): Card-options chip →
  KB credit-card lineup bubble with citation + Verified chip;
  Block-a-card chip → "I misplaced my debit card…" → OTP sheet scoped
  "Temporarily block debit card ending 4821" → Tap demo SMS →
  Confirm-action sheet (ACTIVE→TEMP_BLOCKED table) → "Yes, confirm" →
  verified receipt bubble BNK-F38B2F4536. Screenshots captured.
  Environment note: a foreign Metro repeatedly squats :8081 — AUreka
  device passes now use dedicated :8082 + `adb reverse`.
- **Web visual regression**: fresh E2E captures pixel-compared (PIL,
  sampled every 4th pixel) against committed baselines:
  call1 0.04%, call2 0.05%, call4 0.03%, closing 0.05% differing pixels;
  call3 3.26% — inspected both frames: layout identical, delta is the
  deliberate Dec-24 readback copy change (longer final-check text, one
  extra bubble in scroll). call3 baseline refreshed; no layout regression.

## Round 8 — telephony-degraded WS, recording mode, slope alerting, mobile mic probe (25 Dec 2026)

Loop extended to **47/47 PASS**:

- **WS telephony-degraded stream**: `telephony_8khz_g711` condition,
  8 kHz PCM frames (320 B) through the fake streamer — partials
  forwarded, OTP turn + keypad-over-socket completes the balance journey.
- **Web recording mode** (`?record=1`): module-level assertions —
  detection on/off/malformed, cursor-hiding CSS only when on,
  code-hint detector (flags "use 1234", ignores masked last-4/amounts),
  label sanitiser strips OFFLINE_DEV only in recording mode (honesty
  preserved otherwise).
- **Slope alerting**: `check-bench-trend.mjs` now also appends a
  Markdown summary (status, bound, last-5 table) to
  `$GITHUB_STEP_SUMMARY` when present — breach = red job + visible
  summary; verified locally both PASS and synthetic-regression paths.
- **Dashboard hosting — documented limitation**: the dashboard is an
  artifact (90d) + the trend JSONL in-repo (permanent); there is no
  hosted URL. Alerting today = nightly job failure + step summary.
  Hosting it properly (e.g. a static deploy of the generated HTML) is
  ops work, tracked in CAPACITY-BENCHMARK Next #4.
- **Mobile mic path (device probe)**: composer has no in-app mic button;
  voice input goes through the OS keyboard. Gboard mic → permission
  ("While using the app") → "Listening…" → emulator silence ends
  cleanly (no spurious text, composer intact, still Connected).
  In-app capture (expo-audio → server audio/WS paths, both verified
  server-side) is the documented next feature, not a defect found here.

## Round 9 (2026-12-25) — mobile in-app mic capture

- **Wired**: `expo-audio` recorder in the mobile composer (mic button,
  permission via `AudioModule.requestRecordingPermissionsAsync`,
  15 s auto-stop matching the server seconds cap, recording state
  disables text input, mic gated off while an OTP is pending per
  Rule 4). Recording uploads base64 to the existing
  `POST /api/call/:id/audio` path (`mobileApi.sendAudio`).
- **Device-found bug + fix**: first live recording reached prod and was
  rejected `BLOCKED_AUDIO_FORMAT` — phones record AAC-in-MP4 while the
  ElevenLabs Scribe gate accepted only strict PCM WAV. Fix: shared
  magic-byte container sniff (`packages/voice/src/elevenScribe.ts`);
  WAV keeps the byte-exact duration path, compressed containers
  (mp4/webm/mp3) are byte-capped at 1 MiB and reserved at the full
  seconds cap (policy hold, not an observed charge) with correct
  filename/mime. Sarvam live STT gets the same sniff for labelling,
  cap, and a 32 kbps-floor unit estimate. Graceful degradation was
  already correct on device (call alive, inline dismissable error).
- **Upload corruption + fix**: with the format gate fixed, device m4a
  uploads still failed at Sarvam (`HTTP 400 Failed to read the file`)
  while locally generated valid m4a (both moov positions) passed the
  same prod endpoint — the culprit was `fetch(fileUri).blob()` under
  Hermes not reliably returning recording bytes. Switched to the
  canonical SDK 58 read, `new File(uri).base64()` from
  `expo-file-system` (installed via agent-cli; Expo Go bundles it).
  Device re-test: silent m4a → Sarvam transcript → gateway reply,
  call Connected throughout.
- **ElevenLabs credits exhausted (owner account)**: free tier shows
  8/10000 credits remaining; the account-proof gate correctly throws
  `BLOCKED_BILLING` (reservation 165 > remaining 8) for both STT and
  TTS. Verified by subscription read (tier free, no overage). This is
  protective behaviour, not a code bug — resets monthly or on top-up.
  Dual-provider fallback was OFF in prod (`AUREKA_DUAL_PROVIDER`
  unset), so the billing block was final. Enabled
  `AUREKA_DUAL_PROVIDER=1` on Vercel Production and redeployed:
  greeting TTS now arrives via Sarvam, WAV and m4a audio turns fall
  through ElevenLabs → Sarvam. All billing gates still apply.
  One session was lost to serverless instance churn immediately
  after redeploy (graceful expired-call handling worked); the
  shared-state store remains the durable fix.
- **Loop**: 49/49 — mic-wiring source guard + compressed-container
  guard scenarios added; provider fixture tests cover m4a/webm/mp3
  acceptance, oversize cap, and unknown-byte rejection.
- **Tooling**: mobile `AGENTS.md` now mandates `@expo/agent-cli`
  gates — typecheck + lint clean (pre-existing lint errors in
  VoiceOrb/OtpKeypadSheet/MenuSheet fixed with sanctioned patterns;
  OTP digits now local state, never rendered). Smoke: bundle/app/
  reload/screenshot OK; runtime phase inconclusive (Expo Go exposes
  no debugger target — known limitation). Agent-cli device binding
  needs `--device emulator-5554` (it otherwise tries a second
  instance of the same AVD and fails).

## Round 10 (2026-12-25) — prod provider/session truth

- **ElevenLabs free credits exhausted**: subscription read showed
  tier=free, 9992/10000 used, 8 remaining, no overage. The
  account-proof gate therefore correctly throws `BLOCKED_BILLING`
  for STT and TTS (reservation ≥ 11 > 8). Protective behaviour, not
  a bug; resets monthly. Until then Sarvam carries voice.
- **Dual-provider fallback was OFF in prod**: `AUREKA_DUAL_PROVIDER`
  unset made ElevenLabs single-provider, so the billing block was
  final and greeting TTS silently absent. Enabled
  `AUREKA_DUAL_PROVIDER=1` on Vercel Production + redeploy. Verified
  live: greeting TTS via CLOUD_SARVAM, WAV and m4a turns fall through
  ElevenLabs → Sarvam (fallback itself already unit-covered in
  `provider-router.test.ts`).
- **Sarvam accepts m4a** (both moov-at-end and moov-front ffmpeg
  probes returned HTTP 200 on prod) — the earlier device 400 was the
  Hermes `fetch(fileUri).blob()` read path, fixed in round 9 closeout
  with `new File(uri).base64()`. Device voice turn then completed
  end-to-end (silence → transcript → gateway reply).
- **Session persistence is ephemeral in prod**: Vercel env has no
  `AUREKA_SHARED_SESSION_STORE`, so sessions live per serverless
  instance; one device session was lost to instance churn right
  after redeploy (graceful expired-call handling worked). Health
  now exposes `sessionStore: 'postgres'|'sqlite-file'|'ephemeral'`
  (label only) so this is observable; prod currently reports
  `ephemeral`. Durable fix = provision Postgres and set
  `AUREKA_SHARED_SESSION_STORE=postgres://…` on Vercel Production
  (bundle already carries pg + PgSessionStore, so env-only; then
  redeploy and confirm health reports `postgres`). Owner-creds step:
  the DSN must not transit chat — owner either sets it in the
  Vercel dashboard or drops it in the local `.env` for piped
  `vercel env add`.
- **Judge-flow probe (prod, timed)**: KB FD rates 340ms (no OTP),
  balance→OTP→₹48,250, FD maturity→15 Mar 2027 ₹2,00,000, Hindi
  balance end-to-end, temp-block correctly asks debit-vs-credit
  first — all pass, each leg <0.4s API time.

## Round 11 (2026-12-25) — remaining surfaces sweep

- **UI audit**: `npm run test:ui-audit` exit 0, zero violations
  across all audited states.
- **Capacity bench smoke (local)**: exit 0 — health 428 RPS
  (p95 87ms), KB chunks gzip 549 RPS (p95 45ms), utterance
  (KB+NLU+gateway) 86 RPS (p95 184ms), deterministic providers.
- **Hindi audio turn (prod API)**: valid m4a on a `hi` session →
  HTTP 200 in 1.8s via Sarvam-first chain; transcript → Hinglish
  gateway clarification. Server-side hi chain proven; the
  `setLanguage` route is covered by server tests (Cycle 23).
- **Device Hindi UI — Expo Go overlay occlusion**: Expo Go's own
  blue dev-menu button overlays the app header's menu button in
  the same top-right corner, so the language menu cannot be
  reached in Expo Go via adb taps (dev-only artifact; production
  builds have no overlay). Device Hindi voice remains verified
  at API level; on-device lang-toggle is the one unexercised path.
- **Full loop, default soak**: 50/50 PASS; soak 2000 calls RSS
  130→254MB (growth 124MB, bound 250MB), 32,500 audit entries.
- **Environment**: Docker Desktop not running → local Fineract
  stack unreachable (dormant by design; prod uses mock bank).
  An unowned node/vite process chain from another session was
  observed and left untouched (ownership unverifiable).

## Round 12 (2026-12-25) — measured performance pass ("100×" objective)

Baselines first (same box, sequential in-process injects unless
noted), fixes only where profiles indicted, re-measured after:

| Axis | Before | After | Multiple |
|---|---|---|---|
| Utterance turn (inject, sequential) | 18.16ms avg | 11.55ms avg | **1.57×** |
| Utterance HTTP bench (concurrency, `bench-capacity`) | 86 RPS | 126 RPS | **1.47×** |
| Health HTTP bench | 428 RPS, p95 87ms | 653 RPS, p95 68ms | **1.53×** |
| Health inject p50 | 1.26ms | 0.30ms | ~4× (cache-hit dominated; avg 1.55×) |
| KB chunks inject | 1.25ms | 0.98ms | 1.28× |
| Soak slope 2000 calls | 124MB growth | 119MB growth | regression-free |

Fixes (CPU-profile driven, `1b721d7`):
- `auditTail` per turn loaded up to 5000 audit rows + forced a
  flush; now bounded `DESC LIMIT 6` (sqlite) / tail-scan (pg).
  Session entries for >5000-entry sessions now return the true
  latest 6 (previously the oldest-window tail — latent buglet).
- `customerNameForms` recomputed per customer per turn (dragging
  the normaliser cluster); now memoised (pure function, bounded).
- `getProviderStatus()` constructed 12 providers per call
  (incl. cache-dir `mkdir`); probe instances now cached per id,
  `isAvailable()` still reads live env.

Measured and **rejected** (evidence over enthusiasm):
- Full bundle mangle: −28.7% bytes (4.24MB→3.03MB) but cold-import
  unchanged (368ms→342ms, init-bound not parse-bound) and stacks
  unreadable during live judging. Syntax-only minify: −3.8%.
- `UsageLedger` singleton: per-call connection open is real, but a
  shared connection serialises `BEGIN IMMEDIATE` transactions —
  correctness risk outweighs the win; left as-is.
- Test wall-time (voice suite 23.5s; longest file 9.8s floor):
  dev-velocity only, splitting risks shared-fixture breakage.
- Web bundle: already 352K dist, no sourcemaps shipped; code-split
  deferred (demo is preloaded/local; low judging value).

Not 100×: latency paths are bounded by durability writes (audit
chain + anchor per outcome, by design) and input-dependent
normalisation. Order-of-magnitude wins remaining are
infrastructure, not code: shared-state Postgres (session
continuity), ElevenLabs credit reset (STT quality), always-on
host (WS/media). Regression gate after fixes: full `npm test`
all-workspace pass, loop 50/50 (default soak), E2E pass,
production smoke 8/8, judge-flow probe all-pass on prod.

## Round 13 (2026-12-26) — backlog audit + loop-hole hunt

Built from the not-done inventory (roadmap `CAPACITY-BENCHMARK`
Next #1–#5 triaged: #1/#5 infra-blocked, #3 platform-config,
#2 durability-bound by design, #4 completed below):

- **Slope-breach alerting** (roadmap #4 remainder): nightly now
  opens/comments a single "Bench trend slope regression" issue on
  guard failure and auto-closes it on recovery (`issues: write`
  added; dedupe by title search). YAML validated by parse.
  Incident note: a local simulation accidentally invoked real
  `gh` and created issues #1/#2 with test bodies; both closed
  with explanation comments (#1, #2). The create path is thereby
  proven against the real repo; dedupe search simplified to
  avoid quote-nesting.
- **Loop holes probed and codified (54/54)**: concurrent
  same-customer session isolation (OTP verify never leaks across
  sessions), per-IP rate limit (429 at limit=20/min with
  `RATE_LIMITED` shape + headers; `/api/health` exempt),
  malformed-JSON 400 + oversized-audio graceful reject with the
  session surviving, idle-expired session (defined 404, no data
  leak, `call_ended`/`idle_timeout` audited). Probe D nuance:
  offline STT answers oversized audio with 503 (no vendor cost
  exists to protect) — scenario accepts 4xx/5xx-non-200.
- Still owner-blocked: shared-session Postgres DSN, ElevenLabs
  credits, Docker Desktop (Fineract), always-on host (WS/media),
  edge rate buckets in Vercel WAF, timed rehearsal.

## Round 14 (2026-12-26) — Docker resolved, ElevenLabs live proof, Neon created

- **Docker**: Desktop launched, engine 29.10.2 up; Fineract stack
  (`docker/fineract/`) healthy with seeded volume intact. Local
  `mifos` password had been reset in an earlier session and was
  not in any env file (401 on defaults too); reset per runbook
  SQL template with a generated password written to the local
  gitignored `.env` (never printed). Auth verified 200.
- **Fineract through-check: 13/13 PASS** against the live stack
  (savings/FD/loan/txn reads via adapter, third-party refusal).
- **ElevenLabs last credits spent as a live STT proof**: remaining
  was 8→7 during probing; a 0.58s spoken "Balance" WAV (16kHz
  mono PCM, reservation 7) transcribed via ElevenLabs
  (`CLOUD_ELEVENLABS`, 473ms prod) and staged the balance OTP
  correctly. Vendor billed ~0 for sub-second clips; 7 credits
  remain. Earlier 0.72s attempt fell through to Sarvam because
  reservation (8) exceeded remaining (7) — gates working as
  designed; `AUREKA_VERIFIED_FREE_SERVICES` does include
  elevenlabs (proven by the successful call).
- **Neon project created**: `aureka` (`proud-band-97489518`,
  aws-ap-southeast-1, PG17) via Executor; connection string
  fetched in-program only. Setting
  `AUREKA_SHARED_SESSION_STORE` on Vercel via the Executor vercel
  tool returned 403 (team-scope re-auth needed); the local
  Vercel CLI path needs the DSN in the local `.env` first
  (owner paste from Neon console → Connect), then one piped
  `vercel env add` + redeploy. Pending owner paste.

## Standing rules from this loop

- Scenario batteries must reset through `orch.resetDemoWorld()` (bank +
  gateway), never the bank alone — gateway card state otherwise goes stale.
- New detection (names, coaching, third-party) always ships with its
  false-positive counterpart scenario (own-name, bare-mention) in the battery.
- Held-out locked sets are never edited or re-run as tuning targets; the
  battery uses only development utterances.
