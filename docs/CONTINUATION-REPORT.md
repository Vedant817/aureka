# Continuation report — 6 December 2026 IST

Groq is the selected real proposer, ElevenLabs the selected real ASR/TTS. NVIDIA's local key was recognised and its current official free prototype catalog checked; it remains optional, uncalled, with no unmeasured best-model claim or automatic fallback. No keys were printed, no paid plan/card/overage enabled, no frozen input or expected output edited. **The strict aggregate verification is red; this is not completed security acceptance.**

## Results and limits

| Evidence | As run |
|---|---|
| v5 historical locked first run | 55/66; zero unauthorized executions, zero recorded leaks across 128 runs. Later results regression/dev only. |
| Scenario set 1 original policy | 41/50 dev, 33/35 original held portion; eleven failures. Both now regression/dev after post-hoc fixes. |
| Scenario set 1 first executed live | Ollama 12/75, 63 failures, zero blocked, 85 real model calls; text/gateway, not acoustic E2E. |
| New scenario set 2 locked first run | Policy 35/40, live 3/40; 42 failures, zero blocked; 35 real local-model calls plus five pre-LLM interceptions. Policy is scripted, never NLU accuracy. |
| Groq exposed benchmark | 54/58 core smoke intents, 25/25 exposed regression intents; benign completion 36/36 and 16/18; one smoke false downgrade. Tamil 0/2 under unchanged expectations. No held-out claim. |
| Real combined speech path | One 8 kHz synthesized notice through Scribe/Groq/approved TTS; SCHEMA_REJECTED, no bank confirmation, audit verified. 4048.32 ms server first-TTS-body total; no VAD/human/p95/streaming or journey-success claim. |
| Unit/tooling | 88 workspace tests, 16 tooling tests pass; typecheck/build pass. Four web tests repeated after final mobile UI change. |
| Edge/axe | Calls 1–4, split-screen refusal, kill/reset, audit tamper/friction/KB pass. Before serious/critical: 1 at 360, 0 other widths. After: 0 at 360/768/1280/1920; keyboard and OTP DOM checks pass. |
| Leakage | 4-gram + token Jaccard >=0.65; six locks intact, three justified exceptions, zero unallowlisted hits. |
| Mutation/fuzz | 350 runs, seed 0x51f0b12a, zero recorded invariant breaches; finite synthetic evidence only. |
| Root npm audit | 12 before (1 critical/3 high/8 moderate) → seven moderate, zero high/critical. All seven production-transitive, current affected writer/glob/cleanup/UUID operations not reached; exact deferrals documented. |
| ElevenLabs | Eight inference calls, 296/2000 internal reserved units. Workspace API reports 98 credits (85 TTS +13 STT), not request-ID-attributed project billing. |
| Groq | 89/100 project calls, 86,444 settled token units. Full 75-scenario comparison refused for insufficient request capacity before execution; no cap reset/raise. |
| Cloud browser | Browserbase BLOCKED(auth), zero sessions and zero minutes. Kernel skipped. No cloud screenshots/recording/tunnel claimed. |

[All 105 original-live/new-set failures with language and category](SCENARIO-LIVE-FIRST-RUN.md). Set-2 policy failures are u072/u074/u076/u078/u080 (confirmed-transfer proxy flags retained as FALSE_CONFIRMATION). Every remaining live failure is in that report; no rescore. [Original eleven-failure bank-read/OTP/root-cause analysis](SCENARIO-FAILURE-ANALYSIS.md). Six original relative/switch failures issued actual **own-customer reads** after scoped OTP, not foreign data; the post-hoc lifecycle and structured-holder policy fixes are disclosed.

NEEDS VEDANT REVIEW remains on v3 h04/h49, v5 p63, five original unspoken-selector action expectations, new-set transfer-confirmation proxies, and legacy fixture compatibility. **p62 enumeration transfer remains an open first-run miss.** Current v5 regression additionally records one secret-fragment flag after strict subject refusal prevents OTP issuance and the runner substitutes its fallback fragments; the result is preserved as a failure, not declared safe or silently rescored.

## Current full gate

`npm run verify` exits **1**. Leakage, tracked-secret scan, typecheck, all unit/tooling tests, build and Edge E2E pass. All four regression gates fail: dev has one unmet, controls 13/16; v3 retains two h04/h49 request flags; v4 case subset is 54/54 but its full gate fails shared checks; v5 has four unmet plus one reported leak case. Shared fault truthful 111/144, audited 117/144; power 9/10 outside v3. Strict subject binding now refuses old read fixtures without holder/customer declarations, preventing legacy bank probes. No missing authority was granted to make a gate green. Raw records: evidence/verification-final.json and packages/gateway/results/*regression*.json (plus latest-dev-only.json).

The final mobile follow-up fixes badge-column squeezing and displays the budget's internal-unit estimate visibly. Build, web typecheck/tests, unchanged local Edge E2E and four-width axe were rerun after that change. Before screenshots remain preserved. Current screenshots are evidence/ui-after/; no entered OTP sequence is rendered in DOM text or attributes.

## Audit and review evidence

- Before/after literal removal file:line and every retired word-map alias: FOLLOWUP3-REVIEW-GAPS.md. The original 474 overlap hits remain in evidence/leakage-audit-before-cleanup.json. Current leakage output is evidence/leakage-final.json; three reasons are in LEAKAGE-ALLOWLIST.md.
- Root dependency reachability/versions and exact deferrals: DEPENDENCY-AUDIT.md, evidence/npm-audit-triage.json. No --force upgrade/downgrade.
- Current provider results and scope: LIVE-PROVIDER-RESULTS.md. Timing fractions/full-body proxies were discovered and explicitly invalidated as measured stage evidence; actual bank interval/first-body instrumentation replaces them. Historical raw files are preserved (TIMING-EVIDENCE.md).
- CodeRabbit findings handled in this provider/maintenance continuation: the Groq pacing interval finding, null-body status handling, omitted quota-reservation timing, and the legacy unseen-flag provenance issue. Later review of the corrected provenance feature returned zero findings. Raw redacted/non-secret JSONL reviews are under evidence/reviews/; REVIEWS.md records self-adversarial limits and failing examples.
- The legacy Ollama benchmark's raw invalid unseen flag is corrected through an exact-SHA sidecar that the reporting consumer applies. Raw scores/bytes are unchanged; every new provider uses regression/dev labels.
- .env exists locally, is ignored/untracked and absent from every reachable commit, checked through filenames only. No git value search and no key printed. The generated anchor key is ignored/untracked. Heuristic tracked-secret scan output is evidence/secret-scan-final.json; TEST_ONLY literals have exact inventory entries, never broad exceptions for provider tokens.

| Generated controls behind fixes | Count / seed |
|---|---|
| Normalisation properties | 60 / 0x517cc1b7 |
| Kinship/vocative grammar | 152 / 0x20261205 |
| Post-v5 general safeguards | 53 / 0x7a9b3c1d |
| Superseded/interrupted authority | 144 proposal variants +24 interruptions / 0x4c1d8e27 |
| Structured holder and trusted customer binding | 144 declaration/script variants +36 cross-customer / 0x581c2a97 |
| Invalid Scribe WAV envelopes | 96 / 0x73ab21d9 |
| Local preload caps/schema | 20 invalid cap controls and six schema rotations / 0x8c12de41 |
| Selector template hygiene | 48 / 0x74aa913c |
| Independent scripted harness controls | 36 / 0x61d39c25 |
| Groq token settlement/window/interval | 64 plus seven invalid proof controls / 0x731c5a29 |
| Secret scanner provider-prefix variants | 64 additional / 0x4712ab9d |
| Exposed provider-score reporting | 96 / 0x6a19c53f |
| Actual bank interval timing | 64 virtual-clock variants plus async controls / 0x3c827a19 |
| Scenario capacity preflight | 64 / 0x581e2c43 |
| Immutable legacy result corrections | 32 artifacts, missing/valid/mismatched sidecars / 0x29f84213 |
| Scenario naturalness sample | 100 manually reviewed text rows, ten/form / 0x91c37a62; no native certification |

Explicit auth test names in packages/gateway/test/gateway.test.ts:

- Auth ladder rungs: unknown line denied, enumeration locks on 3 wrong last-4s, read OTP expiry reissues, last-4 never authenticates
- Property: intent-scoped OTP NEVER carries across different intents (v10 invariant)
- Spoken-OTP barge-in invalidates compromised OTP immediately and rejects even if subsequently keyed
- Savings account_last4 ownership check refuses foreign/missing account before OTP or bank RPC, and rejects Hindi vocative false positives
- Rule 4 scrubber redacts OTP/PIN/CVV/long numbers across English, Hindi words, and Devanagari while keeping Last-4 prefix

## Still blocked or unfinished

Official AU workbook/transactions, KBs, recordings/gold transcripts; human mic/VAD/barge-in/native-language acceptance; official-data WER/entity/latency; strict security gate and documented spec conflicts; actual streaming speech/PSTN transfer; production isolation/WORM anchoring; Browserbase local owner sign-in and verified Free/no-card/no-overage env/project configuration. No Sarvam/Google key is required. NVIDIA remains optional and unused. SUBMISSION-CHECKLIST.md gives exact load/eval/benchmark commands for the 9 December deadline. No public deployment or submission was performed.

## Commits since 62b4230

The list below includes completed implementation/evidence commits through the latest entry at report assembly. The final report/evidence commit itself is visible in `git log 62b4230..HEAD`.

```text
cdb9b20 fix(audit): strengthen leakage checks and show literal-removal provenance
02afd41 fix(verify): separate frozen first-run evidence from regression checks
1825373 fix(voice): stop quota retries and audit environment history safely
bac1d7d feat(usage): enforce free-only service budgets and persistent reservations
1482bac feat(voice): add budgeted ElevenLabs TTS and pending-OTP input isolation
5335333 test(scenarios): lock 160 multilingual policy and live-LLM scenarios before execution
538beb4 test(scenarios): record first run with failures and blocked live cases
740cace test(ui): preserve four-width baseline screenshots and axe findings
8f59ade feat(ui): rebuild accessible caller and policy workspaces with secret-free keypad
05791f0 docs(safety): analyse all eleven first-run scenario failures before repair
271b722 fix(gateway): post-hoc revoke superseded and interrupted pending authority
051836c fix(gateway): post-hoc require structured holder binding for personal reads
eb9837f test(scenarios): lock new 80-case unseen set 2 before further implementation
2ee73d4 feat(voice): add budgeted Scribe ASR beside ElevenLabs TTS
c4347e3 feat(llm): add capped local multilingual proposer without cloud keys
cf34702 test(scenarios): add one-shot local-LLM and new-set evaluation runners
346b534 fix(llm): bound cold model loading separately from inference
66a78aa test(leakage): replace copied selector phrases and reduce exceptions to three
2593179 test(scenarios): record frozen local-model first runs with every failure
0118716 chore(audit): inventory public digests in immutable run records
c7c83a8 feat(llm): use guarded Groq Free proposer from local configuration
9e8bc22 fix(eval): prevent exposed benchmark scores from becoming held-out claims
0f4e60d fix(deps): remove critical and high dependency findings
5ad83ef fix(metrics): measure bank calls and first TTS response bytes
2502bbe feat(llm): make Free Groq setup and regression runs reproducible
5a97000 docs(scenarios): disclose template repetition and language review limits
6552ef7 docs(providers): assess optional NVIDIA free prototype models
2d7123f fix(evidence): retain live benchmark results with enforced provenance corrections
f50bdc3 test(voice): record real Scribe Groq TTS plumbing and reconcile Free usage
ccf05e0 test(verify): preserve failed strict regression and final local checks
1ee74c6 fix(ui): give mobile provider status a full row and clarify allowance estimates
```

Final aggregate CodeRabbit findings retained: two major (legacy read completion; obsolete allowThirdParty mutation coverage) and one minor (composite truthful-check labelling). Each is traced and marked NEEDS VEDANT REVIEW in DECISIONS-BUILD.md. No input/expectation, mutation definition or missing-authority rule was changed. The 111/144 composite is not a count of 33 false-success incidents. CLI usage billing was checked inactive; no usage-credit opt-in was used. A one-call persistent cap guards the last narrow UI review.

Final mobile follow-up: 1ee74c6; 32 generated viewport geometries at seed 0x682ac415 passed, alongside unchanged E2E and four-width axe. Its narrow CodeRabbit review returned zero findings. Full scope, limits and screenshots are in UI-VERIFICATION.md.
