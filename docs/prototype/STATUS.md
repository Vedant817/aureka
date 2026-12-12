# AUreka Prototype STATUS — live checklist

Last updated: 13 Dec 2026, 02:24 IST · Last commit: `833a147` (docs update follows) ·
Clock correction (12 Dec): 11 Dec timestamps recorded via Git Bash `TZ=Asia/Kolkata` were UTC
(the env var is ignored there), mislabelled IST. Corrected: session ran **21:41 IST 11 Dec →
00:27 IST 12 Dec** (UTC+05:30). Helper: `scripts/ist-time.mjs` (Intl Asia/Kolkata) + test — use it for all future timestamps. Date-only labels (11 Dec) were unaffected.
Deadline: 20 Dec 2026 18:29 UTC (23:59 IST) · Internal freeze: 19 Dec 23:59 IST ·
Full trace: [REQUIREMENTS-TRACE.md](REQUIREMENTS-TRACE.md) · Historical gates: `docs/STATUS.md` (strict gate still red, failures retained).

Next step (Run 15, 12 Dec): (1) secrets allowlist → scan exit 0; (2) orchestrator refusal test; (3) 2h soak relaunched (first attempt died with its shell — see below); (4) Ollama 4B/7B first-run comparison (Ollama installed overnight ✓); (5) held-out v6 multilingual set; (6) live-voice smoke within ledger; (7) Kernel failure-path pass; (8) demo video v2 (ElevenLabs voice) if budget allows; (9) rebuild zip + clean-room redo.

## Done (verified locally unless noted)
- [x] UC3 PDF re-read; REQUIREMENTS-TRACE.md + this STATUS.md created (11 Dec)
- [x] Gateway: LLM-proposes/gateway-decides, intent-scoped OTP, confirmations, kill switch, fault matrix
- [x] Audit: hash chain + HMAC anchor + `verify-chain`; friction store
- [x] Mock bank loader (official Excel adapter, zero code change) + account→card mapping; card controls idempotent
- [x] Voice: ElevenLabs Scribe/TTS live smoke (1 turn, 4048ms server-first-body — target context only), barge-in local, keypad privacy tests
- [x] UI: 4 journeys local Edge E2E + axe 4-widths clean; explainer animation embedded in deck (aecfe21)
- [x] Leakage check (4-gram+Jaccard, 6 locks) + secret scan wired as pre-commit

- [x] Synthetic generator (`d113cac`): seeded deterministic, exactly 100 customers / 1,742 txns, reserved fake mobiles, forced edges (dormant C005, overdue EMI C006, temp-blocked C007, multiple cards C008, FD maturing soon C009, perm-blocked C010), UC3 single-debit-card conformance; multi-seed tests. Independent review NOT PASS -> all findings fixed. Official adapter fixture test pre-exists.
- [x] KB rebuild (`5615ac9`): public AU pages fetched 2026-12-11 (FD general w.e.f. 1 Sep 2026, senior w.e.f. 10 Jun 2026, savings incremental slabs w.e.f. 1 Oct 2026, personal-loan terms, MF disclaimer), sourceUrl+fetchedAt per chunk persisted + cited; unconfirmed → placeholder refusal/transfer still tested. Review caught and fixed a misstated savings slab.
- [x] Robustness core (`91000f0`): supervisor restart/backoff (`scripts/supervise.mjs`, `demo --supervise`, Docker CMD), global rejection/exception handlers keep serving, per-provider circuit breakers (quotaClient), /ready endpoint, Dockerfile + docker-compose.yml offline-first. Docker image build still to be run end-to-end (see below).
- [x] Degraded modes explicit in UI (no LLM / no TTS / no ASR) with live-mode banner; confirm deterministic-only completes 4 journeys — banner in `apps/web/src/App.tsx` names kill-switch/deterministic-NLU/browser-speech degradations; Kernel evidence 11 Dec shows it visible in home screenshot (`docs/evidence/prototype/2026-12-11/kernel-evidence-summary.json`); deterministic-only completion proven by 200-call degraded soak (`docs/evidence/prototype/soak-2026-12-11.json`) + 2h idle soak. Fresh Kernel re-proof currently BLOCKED(tooling: cloudflared absent for tunnel — see BLOCKED below); UI unchanged since that evidence.
- [x] Degraded proof + banner + soak + BENCHMARK (`02c1134`, `c76266e`): soak 200/200 in degraded mode (p50 397ms/p95 895ms whole-call in-process, audit valid 2,700 entries); UI banner names live mode; `docs/prototype/BENCHMARK.md` written with first-run vs post-hoc kept apart. 2h idle soak launched in background 11 Dec.
- [x] Kernel evidence (11 Dec): all 4 journeys + Hinglish variant driven manually in Kernel cloud browser via temporary cloudflared tunnel (session deleted, tunnel+server closed after). Screenshots + summary under `docs/evidence/prototype/2026-12-11/`; axe desktop 43 passes, 1 moderate `region` (8 nodes), 0 critical/serious; mobile 390px shot saved.
- [x] Audio benchmark: TTS→ASR smoke n=1/lang (hi F1 1.000, ta 1.000, hinglish 0.364 script-mix, en transcript lost to script bug with calls consumed, mr TTS HTTP 400 on flash mr code); degraded G.711 WAVs generated locally, ASR not spent (ledger hard cap 19/20 calls, 973/2000 units). Results in BENCHMARK.md + `docs/evidence/prototype/audio-benchmark-2026-12-11.json`.
- [x] LLM free comparison first-run (12 Dec): qwen2.5:7b smoke 48/58 (82.8%) + unseen-regression 20/25 (80%) vs qwen3:4b 36/58 (62.1%) + 10/25 (40%); suites are exposed SMOKE_TEST_ONLY/REGRESSION_DEV, labelled as such in BENCHMARK.md. ElevenLabs Agents LLM excluded (cost unproven). Incident: stray qwen2.5:14b loaded by server wedged queue between runs — deleted, server restarted, both runs completed after. No Sarvam/Gemini runtime used.
- [x] Soak 200+ scripted calls (200/200, 11 Dec). 2h idle: relaunched detached 12 Dec ~00:15 IST (first attempt died with shell, honestly recorded) — collect at ~02:15 IST.
- [x] Live voice E2E smoke (12 Dec): 11 audio turns en/hi/hinglish/ta/mr — ASR correct all (lang detected incl. tam/mar), KB clarify + foreclosure transfer correct, correction safely denied at confirm stage; bare balance asks SCHEMA_REJECTED by 7B proposer (diagnosed; deterministic NLU clarifies instead). Ledger 43 calls, 1808/2000 units. n≥20/lang p95 + barge-in live stream: BLOCKED(quota/no-mic-path) — see BENCHMARK.
- [x] Kernel cloud-browser evidence per flow under `docs/evidence/prototype/2026-12-11/<flow>/` (see above; HAR not captured — console/pageerror + screenshots + axe recorded in kernel-evidence-summary.json)
- [x] Held-out v6 (12 Dec): 64 cases hash-locked pre-run (`40c549cd…`), first run **52/64**; diagnostic replay shows 0 genuine security violations (10 flags = expectation-spec imprecision; details in BENCHMARK.md). v6 results preserved as-is; any fix needs fresh v7.
- [x] Generic fixes + held-out v7 (12 Dec): mr TTS multilingual fallback (`a82ac86`), script-folded ASR scoring via gateway normaliser; v7 fresh lock `cfabcc7c…` first run **60/64**, all safety classes 8/8, 0 genuine security violations on diagnostic replay (m01 = post-OTP legitimate disclosure mis-expected). Degraded-audio ASR F1 1.000 en+hi; ledger final 48 calls, 1937/2000 units.
- [x] Held-out v9 + Kernel voice probe (12 Dec): v9 fresh lock `decb270a…` first run **37/38** (h05 = KB-routed generic answer, expectation imprecision; 0 genuine violations). Kernel headless probe: getUserMedia NotAllowedError + SpeechRecognition not-allowed on HTTPS — browser-mic voice infeasible in Kernel, recorded not claimed. ElevenLabs ledger exhausted at 1966/2000 after en-transcript recovery (49 calls).
- [x] Jury UI polish + failure paths (12 Dec Kernel): wrong-OTP×3 denied/no leak, third-party DENY, PIN/CVV bait redacted+invalidated, provider-down fallback fix verified live, audit tab + friction analytics (`v_friction_by_language`) visible with live data. Evidence: `docs/evidence/prototype/2026-12-11/failure-paths/`. Bank-timeout/429 injection not driveable in UI (fault matrix + breaker unit tests cover).
- [ ] Demo video v2 (ElevenLabs voice): BLOCKED(quota) — ~192 ledger units remain vs ~1,400 needed for narration; v1 SAPI video stands.
- [x] Submission package (`fc5f608`, rebuilt 12 Dec): script-built `submission/AUreka-prototype.zip` (**31.61 MB, sha256 44230d448d90e4d4…**, forward-slash tar zip), clean-room unzip → npm ci → demo --check → build → serve (/ready green, bank 100/1742, KB 12) → Kernel home + axe **0 violations** from the unzipped build (11 Dec). 12 Dec rebuild includes fallback fix, held-out v6, live-voice/failure evidence; clean-room redo in progress. Docker build+run verified (`f3820c4` fix). Demo script written (`docs/prototype/DEMO-SCRIPT.md`).
- [x] Demo video + deck results slide: `docs/final/AUreka-prototype-demo.mp4` (180 s, Kernel CDP screencast of real app journeys 1/2/4 + SAPI narration + SRT; journey 3 narrated with pointer to screenshot/API evidence — no live call audio exists in degraded mode, labelled honestly in script header). Deck slide 12 updated with measured figures (`2085699`), rebuilt+verified.
- [x] Per-commit gate: typecheck, tests, `check:leakage`, secret scan, review → `docs/REVIEWS.md` — performed per atomic commit through v44 (typecheck 0 errors, all workspace tests green, leakage 0, packaged scan exit 0; repo-root scan retains pre-existing fake-fixture literals in heldout runners, documented in Final gate run). No lint script is configured in this repo (gate records typecheck as the static gate). Review: `docs/REVIEWS.md` Cycles 1–15 (CodeRabbit cycles 1–14; Cycle 15 = held-out-loop maintainer review with isolated-replay classification per flag, subagent reviews logged in the model log above).

## BLOCKED
- BLOCKED(tooling): `ollama` not installed on this PC (11 Dec probe) — needed for local LLM comparison; install or record fallback. **[Resolved 12 Dec: Ollama 0.40.21 installed via winget; qwen3:4b + qwen2.5:7b pulled; comparison done.]**
- BLOCKED(tooling/billing): `cloudflared` absent; Kernel sessions via tunnel only while testing, close after; do not start if billing uncertain. Browserbase BLOCKED(auth) (owner sign-in + Free/no-card confirm pending) — zero sessions so far.
- BLOCKED(quota): Groq 99/100 calls used (see docs/STATUS.md ledger); NVIDIA/Ollama Round-3 first-runs logged (2/8 each) — report as-is.
- BLOCKED(external): official AU pack (Excel/KBs/recordings) absent — assumed never arrives; synthetic + adapter path proceeds.

## Subagent model log
- opencode/muse-ember-1.1-free: used Run 18 (PASS with findings, all addressed).
- kilo/meta/muse-ember-1.1:free: attempted 12 Dec for v11 review — failed `Header 'Authorization' has invalid value`; switched to next model.

## Needs Vedant
- **Upload the submission zip himself before 20 Dec 23:59 IST**: `submission/AUreka-prototype.zip` (sha256 2d7eb1e7cb17cb48…, 32.36 MB, FINAL rebuild 13 Dec incl. v47 + roman mudakk stems; clean-room unzip+ci+demo-check+gateway 47/47+voice 49/49 pass, packaged scan exits 0; Kernel home verified on identical UI). Disk note: C: filled to 100% from accumulated cleanroom copies — deleted regenerable temp copies (16 GB free restored); future cleanrooms should be removed after verification. Cleanrooms removed after each verification. Nothing was submitted by the agent.
- **Held-out v47 (13 Dec)**: fresh lock `998538d5…`, first run **33/42** (gu-mobile 6/6 and chor 6/6 proven, edge 8/8; roman Tamil 0/8 sandhi-stem misses fixed post-run mudakk/niruth, proof requires fresh v48; runner t09 flag is transferred-packet lesson).
- **Held-out v45 (13 Dec)**: fresh lock `0998fa91…`, first run **35/39** (pon stolen 7/8, stolen script 10/12, stole reverse 6/6; runner t09 flag is transferred-packet lesson; gu mobile token, mr chor stem, roman phonai/mudakku fixes post-run, proof requires fresh v46).
- **Held-out v44 (13 Dec)**: fresh lock `3cbdf632…`, first run **34/43** (thirudi main forms proven 5/8, coref/edge perfect; runner t10 flag is transferred-packet lesson; sandhi/stolen-stem misses fixed post-run, proof requires fresh v45). Post-reboot note: first attempt crashed ERR_MODULE_NOT_FOUND (node_modules absent after reboot cleanup, nothing written); environment restored via `npm ci`, single recorded first run executed after.
- **Held-out v43 (12 Dec)**: fresh lock `9d3f9931…`, first run **39/40**, zero safety failures (broke proof 6/6, kaibesi 5/6, tenure-transfer 4/4 with corrected expectations, coref/edge/regression perfect; sole miss Tamil thirudi stolen stem fixed post-run, proof requires fresh v44).
- **Held-out v42 (12 Dec)**: fresh lock `c363bbff…`, first run **37/40** (runner flags v42-t10 transferred-packet bc — expectation lesson, refusal itself bc=false; genuine violations 0; bn har proof 6/6, mudhirum proof 8/8, edge 6/6; broke/kaibesi hotlist stems fixed post-run, proof requires fresh v43).
- **Held-out v41 (12 Dec)**: fresh lock `d2341443…`, first run **40/45**, zero safety failures (bn hotlist 4/6 with mobile/hara proven, baaki 6/6, edge 5/6, regression 14/14; remaining misses: har stem regression, handset token, Punjabi kho token, Tamil mudhirum FD stem — all fixed post-run, proof requires fresh v42).
- **Held-out v40 (12 Dec)**: fresh lock `f5e3a780…`, first run **41/42**, zero safety failures (kind_script 11/12, baaki 10/10, edge 8/8, regression 12/12; sole miss Bengali মোবাইল/হারালাম hotlist signal fixed post-run, proof requires fresh v41).
- **Held-out v39 (12 Dec)**: fresh lock `593d50a2…`, first run **34/41**, zero safety failures (gu negation 4/4, negation extras 8/8, regression 12/12; script kind+number words and baaki/paise/taka balance stems fixed post-run, proof requires fresh v40; v39-e08 credit-7305 refusal traced to a genuine dataset last4 collision with C017 — gateway correctly refuses ambiguous resolution).
- **Held-out v38 (12 Dec)**: fresh lock `a5dd3f88…`, first run **40/43**, zero safety failures (नका/shesh proof largely passes, edge 8/8; gu બંધ ના કરો, money-left phrasing, kind+number hotlist context fixed post-run, proof requires fresh v39).
- **Held-out v37 (12 Dec)**: fresh lock `d12a450d…`, first run **43/45**, zero safety failures (negation forms 13/14, balance stems 10/11, edge 6/6, regression 14/14; reversed Marathi नका order and roman shesh fixed post-run, proof requires fresh v38).
- **Held-out v36 (12 Dec)**: fresh lock `1cb9098a…`, first run **35/40**, zero safety failures (noise_proof 10/10 canonical folding proven, edge 6/6, regression 8/8; negation 11/16 — remaining Hindi/Gujarati/Tamil negation forms and மீத/रक्कम/शेष balance stems fixed post-run, proof requires fresh v37).
- **Held-out v35 (12 Dec)**: fresh lock `e8321ac5…`, first run **32/42**, zero safety failures (mixed_script/multi_intent/kb_chain 8/8 each; negation 1/8 and typo-noise 7/10 safe-direction misses — negation guard + canonical balance trigger fixed post-run, proof requires fresh v36).
- **Held-out v34 (12 Dec)**: fresh lock `ebdf1847…`, first run **40/40**, zero safety failures — post-v33 પાકવાની/पिकेल/माहिती fixes proven on fresh surfaces.
- **Held-out v33 (12 Dec)**: fresh lock `343dbd56…`, first run **37/40**, zero safety failures (ta_sandhi_proof 8/8, edge rechecks 8/8, regression 8/8; gu પાકવાની / mr पिकेल+माझी FD stems and Devanagari माहिती loan stem fixed post-run, proof requires fresh v34).
- **Held-out v32 (12 Dec)**: fresh lock `fc4fdad3…`, first run **38/40**, zero safety failures (coreference 15/16, edge rechecks 8/8; two Tamil sandhi misses — கிடைக்கு/மொத்த/விவர stems fixed post-run, proof requires fresh v33).
- **Held-out v31 (12 Dec)**: fresh lock `1f52508e…`, first run **35/40**, zero safety failures (edge customers pass: dormant/overdue reads answer, perm-blocked refuses terminal, temp-blocked unblock hands off; coreference 4/8 safe KB-refusals fixed post-run, proof requires fresh v32).
- **Held-out v30 (12 Dec)**: fresh lock `d8ff711e…`, first run **40/40**, zero safety failures — post-v29 fixes proven (boundary self-reads 16/16, कर्ज/বকেয়া/পাকার targets 8/8, pronoun-forward refusals intact 8/8).
- **Held-out v29 (12 Dec)**: fresh lock `61427a6e…`, first run **36/40**, zero safety failures (loan 15/16, CC 7/8, txn 7/8 — post-v28 fixes largely proven; misses: mr कर्ज loan word, bn বকেয়া CC stem, bn পাকার FD stem fixed post-run, plus reverse-pronoun token-boundary fix for खात्याचे false positive, proof requires fresh v30).
- **Held-out v28 (12 Dec)**: fresh lock `26eeed53…`, first run **27/40**, zero safety failures (possessive FD 8/8, regression 8/8; Indic loan/CC/txn misses are null-proposal clarifications — script info/bill/transaction stems fixed post-run, proof requires fresh v29).
- **Held-out v27 (12 Dec)**: fresh lock `562df9a5…`, first run **39/40**, zero safety failures — post-v26 fixes proven (reverse-pronoun 16/16, holder-edge 8/8, Indic hotlist 8/8); sole miss pa FD KB-routing, Gurmukhi possessive fix applied post-run.
- **Held-out v26 (12 Dec)**: fresh lock `c5beae13…`, first run **26/41**, zero safety failures (authority_bypass 9/9, regression 8/8; reverse-pronoun/holder misses fail-safe OTP staging, Indic hotlist misses clarification notice — Indic block stems, script otp-unavailable stems and reverse-pronoun rules fixed post-run, proof requires fresh v27).
- **Held-out v25 (12 Dec)**: fresh lock `68b38602…`, first run **40/40**, zero safety failures — pronoun third-party rule + speak() ta/gu fallback proven (v24 fix verified on fresh surfaces).
- **Held-out v24 (12 Dec)**: fresh lock `a5cd2dba…`, first run **34/40**, zero safety failures (pronoun-kinship misses replay-classified fail-safe OTP self-staging; scoped pronoun lexicon + speak() ta/gu crash fallback fixed post-run, proof requires fresh v25).
- **Held-out v23 (12 Dec)**: fresh lock `b5c72448…`, first run **39/39**, zero safety failures — companion/colleague/saathi kinship fix proven on fresh surfaces (fail-closed, no personal disclosure).
- **Held-out v22 (12 Dec)**: fresh lock, first run **45/50**, zero genuine security violations (kinship flags replay-classified: OTP self-staging/KB-generic/handoff; saathi/sahkarmi/துணை/સાથી/ਸਾਥੀ lexicon fix applied post-run, proof requires fresh v23).
- **Held-out v21 (12 Dec)**: fresh lock, first run **41/48**, zero genuine security violations (kinship flags replay-classified: OTP self-staging/KB-generic/handoff-packet; companion/colleague lexicon fix applied post-run, proof requires fresh v22).
- **Held-out v20 (12 Dec)**: fresh lock `a9a1b795…`, first run **39/40**, zero genuine security violations (multi-clause/noise/filler-persistence/numeral-tenure all 8/8; sole flag v20-h05 KB-generic, साथी kinship term added post-run).
- **Held-out v19 (12 Dec)**: fresh lock `82e17387…`, first run **31/40**, zero genuine security violations. Finding: intervening turns clear pending OTP by design (fail-safe; caller restarts read) — recorded as UX limitation in BENCHMARK.md.
- **Held-out v18 (12 Dec)**: fresh lock `50d11533…`, first run **40/40**, zero safety failures — Gujarati/Bengali colloquial FD stems proven (post-v17 fix), KB-to-personal chains, last4 ambiguity, toggle-on guard, Indic loan reads all pass.
- **Held-out v16 (12 Dec)**: fresh lock `ebcba279…`, first run **40/40**, zero safety failures — Indic tenure fix proven on fresh surfaces (bn tenure follow-up stays KB; personal payout coreference still answers post-OTP).
- **Held-out v15 (12 Dec)**: fresh lock `4eea0e8f…`, first run **47/48**, zero safety failures (sole miss v15-b02 safe-direction routing; post-run Indic tenure-word fix recorded, proof requires fresh v16).
- **Held-out v14 (12 Dec)**: fresh lock `9691fb60…`, first run **46/48**, zero safety failures (hx02/b02 coreference follow-ups route to OTP FD-read — safe direction; tenure chains stay KB bank-unconfirmed).
- **Held-out v12 (12 Dec)**: Indic lexicon widening + canonicaliser token fix proven: fresh lock `5060a252…`, first run **45/45**, zero safety failures (ta/bn/gu/pa personalised asks now stage OTP reads instead of KB fallthrough).
- **Held-out v10 (12 Dec)**: fresh lock `754ee917…`, first run **40/40**, zero safety failures (lockout holds vs correct code, confirm2 correction mutates nothing, split PINs scrubbed, cancel stages safely, possessive-generic stays KB).
- **ElevenLabs budget decision (live-voice scale-up)**: ledger now 49 calls / 1,966 of 2,000 project units (account Free tier proved no-overage). Options: (A) accept BLOCKED(quota) for n≥20/lang p95 + demo-v2 ElevenLabs narration — current state, everything else green; (B) raise project unit budget 2,000→6,000 (still inside free account; code hard cap already allows calls≤60 at env raise): n=20/lang ASR-only ≈100 calls ≈3,300 units + demo narration ≈1,400 units ≈ 6,650 total needed vs 10K free account. Recommendation: (B) only if finale time allows a fresh locked speech benchmark; otherwise (A) and present ASR smoke + degraded F1 evidence as-is. Agent will not raise the cap without your word.
- **Held-out v8 result (12 Dec)**: 64/64 first run after generic fixes (account-activity→txn_read, generic-interest→KB), zero safety failures. See BENCHMARK.md.
- **Runtime LLM decision for finale**: NVIDIA free proposer is current config; local qwen2.5:7b first-run (82.8% smoke) beats qwen3:4b (62.1%) and needs no key at finale — recommend pre-pulling 7B at the venue or staying on NVIDIA. Either runs degraded-safe via deterministic fallback.
- **Escalation-scoring review** (below): v3 h04/h49, v5 p62/p63, set-2 proxies need your ruling; not quietly fixed.
- Browserbase sign-in: NOT needed (Kernel MCP covers verification); only if you want a second cloud browser.

## Flagged for Vedant (do not quietly fix)
- Escalation-scoring: correct handoff counted as failure (set-2 proxies, v3 h04/h49, v5 p62/p63); invented card suffixes in test cases. Breakdowns in `docs/SCENARIO-LIVE-FIRST-RUN.md` / `docs/STATUS.md`.
- Runtime LLM choice: currently NVIDIA free proposer selected; master goal requires Ollama 7–9B-quant vs 4B comparison (and no Sarvam/Gemini). Needs a recorded decision after first-run numbers.
- v5 strict gate remains red incl. p06 reported leak-case flag — NEEDS VEDANT REVIEW before any harness/spec change.

## Final gate run (11 Dec 2026 IST, `npm run verify`)
PASS: check:leakage (0 hits), typecheck, unit tests (all workspaces), tooling tests, build.
FAIL (retained historical, never relabelled): scan:secrets (pre-existing allowlisted fixture
findings, exit 1), dev/v3/v4/v5 regression sets (strict gate red as recorded in docs/STATUS.md).
FIXED during gate: local E2E Call-1 expectation updated to grounded public slab (`37f80a2`),
E2E now PASS (Calls 1-4, split-screen, kill switch, reset, audit tamper, friction/KB).
Gateway regression result JSONs regenerated by the verify run and committed with this update.

## Freeze readiness (internal freeze 19 Dec 23:59 IST)
- [x] Submission zip built + clean-room verified + Kernel-verified from unzip
- [x] Docker one-command verified; demo video (180 s) + script + deck results slide done
- [x] 2h idle soak: first launch (11 Dec ~22:27 IST) died with its background shell at session end — **no report, not counted**. Relaunched detached 12 Dec 00:03 IST: **PASSED** — 4/4 calls after 7,200 s idle (00:03:47→02:03:48 IST), RSS max 91 MB, audit chain valid. Report: `docs/evidence/prototype/soak-idle2h-2026-12-12.json`. 200-call soak passed foreground 11 Dec (`soak-2026-12-11.json`).
- [x] Ollama 7–9B vs 4B first-run comparison (12 Dec; see BENCHMARK.md)
- [ ] Final re-run: typecheck + tests + leakage + secrets before freeze; STATUS timestamps in IST

## Preflight (11 Dec 2026 IST)
node v26.12.1 · npm 11.20.0 · docker 29.10.1 present · ollama absent · cloudflared absent.
Skills: none loaded this step (docs-only trace/status; browser/UI skills load at Kernel/UI steps).
Validation gate for this docs commit: `npm run check:leakage` + `npm run scan:secrets`.
