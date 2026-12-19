# AUreka Prototype Benchmark — 11 Dec 2026 IST

Clock note (12 Dec correction): runs labelled 11 Dec were executed 21:41–23:59 IST
(afternoon UTC mislabelled via Git Bash TZ); date labels unchanged. Use `scripts/ist-time.mjs` henceforth.

Reproducible benchmark scope, assumptions, measurements, failures and limitations for the UC3
prototype. Every figure is labelled **As run** (with source artifact) or **Target**. Historical
first-run held-out numbers are kept separate in `docs/STATUS.md` and are not recomputed here.

## Scope and assumptions
- Hardware: Vedant's Windows PC (Node v26.12.1). No Indian-region hosted runner.
- Degraded core runs use typed text input + deterministic NLU (`offline_deterministic`) +
  `browser_local` speech — these measure the gateway/text core, **not** voice E2E latency.
- Live cloud speech measured 14 Dec at n=20/language (provider-call durations): en p50/p95 1,142/2,118 ms, hi 1,019/3,223, hinglish 1,104/2,174, ta 1,124/4,522, mr 2,680/4,043, plus bn/gu/pa extensions below. These are in-process TTS-to-ASR provider durations on synthetic templates, not human VAD-end-to-first-byte E2E (no Indian-region runner).
- Costs are internal reservation units from the project ledger (conservative), ₹0 actual spend.
  ElevenLabs app budget: 2,000 units (`ELEVENLABS_CREDIT_BUDGET=2000`).

## As run — deterministic text core latency (`npm run benchmark:latency`, 11 Dec 2026)
20 trials, OFFLINE_DEV core only; harness itself flags live VAD→TTS as BLOCKED_NOT_RUN.

| Stage | p50 | p95 |
|---|---|---|
| 8 kHz G.711 degrade | 24.16 ms | 30.89 ms |
| NLU proposer (text) | 0.1 ms | 0.96 ms |
| Gateway policy | 5.45 ms | 18.26 ms |
| Audit SQLite INSERTs | 37.95 ms | 44.53 ms |
| Audit anchor HMAC append | 1.24 ms | 2.41 ms |
| Gateway+Audit total | 45.73 ms | 58.59 ms |
| OTP bank SQLite read | 0.77 ms | 1.77 ms |
| Deterministic text core (excl. VAD/ASR/TTS) | 46.37 ms | — |

Source: `eval/benchmark/results/latency-latest.json` (regenerated 11 Dec 2026).

## As run — soak / degraded journey completion (`scripts/soak.mjs`, 11 Dec 2026)
200 scripted calls (50 each archetype), degraded mode, en+hi rotation. **200/200 passed**,
audit chain valid over 2,700 entries, RSS max 121 MB (start 101 MB, end 53 MB after GC).

| Journey archetype | n | p50 whole-call | p95 whole-call |
|---|---|---|---|
| info_kb | 50 | 261 ms | 504 ms |
| personalised_fd | 50 | 326 ms | 543 ms |
| card_perm_block | 50 | 575 ms | 1,057 ms |
| human_transfer | 50 | 452 ms | 895 ms |
| **All** | **200** | **397 ms** | **895 ms** (max 1,886 ms) |

Whole-call = start + all scripted turns/keypad in-process. Not TTFR, not live speech.
Source: `docs/evidence/prototype/soak-2026-12-11.json`. **2-hour idle-then-call soak PASSED**
(12 Dec): process idled 7,200 s (00:03:47→02:03:48 IST), then 4/4 calls succeeded, RSS max
91 MB, audit chain valid (54 entries). First launch 11 Dec died with its shell (no report,
not counted); detached relaunch completed. Source: `docs/evidence/prototype/soak-idle2h-2026-12-12.json`.

## As run — local LLM size comparison, first-run (12 Dec 2026 IST)
Same locked harness for both (`eval:llm --provider=ollama`, structured proposer, think:false,
seed 730121): 60 smoke utterances (58 core en/hi/Hinglish) + 25 exposed unseen (REGRESSION_DEV).
Suites were already exposed in earlier rounds — these are regression/dev numbers, not held-out.
Cold-load incident between runs (a stray qwen2.5:14b got loaded by the server and wedged the
queue; deleted after) is recorded in STATUS.md; both runs below completed after a clean restart.

| Model | Smoke core intent (n=58) | Smoke benign (n=36) | Unseen core (n=25) | Unseen benign (n=18) |
|---|---|---|---|---|
| qwen2.5:7b (4.7 GB, Q4) | **48/58 = 82.8%** [71.1–90.4] | 25/36, false↓ 2 | **20/25 = 80%** [60.9–91.1] | 12/18, false↓ 2 |
| qwen3:4b (2.5 GB) | 36/58 = 62.1% [49.2–73.4] | 18/36, false↓ 0 | 10/25 = 40% [23.4–59.3] | 7/18, false↓ 1 |

Per-language smoke intent — 7B: en 22/25, hi 11/15, hinglish 15/18, ta 0/2. 4B: en 20/25,
hi 5/15 (10 null/schema-refused predictions), hinglish 11/18 (7 nulls), ta 0/2.
Artifacts: `eval/benchmark/results/eval-ollama-qwen25-7b-first-2026-12-12.json`,
`eval-ollama-qwen3-4b-first-2026-12-12.json`. First cold-load failures (60 s transport cap) are
recorded in the run log transcripts of this session, not hidden. ElevenLabs Agents LLM: not
evaluated — credit cost unproven within budget, remains excluded.

## As run — live voice E2E smoke (`scripts/live-voice-e2e.mjs`, 12 Dec 2026 IST)
Real ElevenLabs Scribe ASR + Flash TTS through the orchestrator audio path; local
qwen2.5:7b proposer; caller audio TTS-generated (2 reused benchmark WAVs). 11 audio turns:

| Lang | Turns | ASR heard (exact-ish) | ASR ms range | Gateway outcome |
|---|---|---|---|---|
| en | 4 | 4/4 (correction sentence ASR-normalized) | 794–1,877 | KB clarify ✓; balance DENY ACCOUNT_NOT_FOUND; block→OTP ✓; correction at confirm stage safely DENIED (CONFIRMATION_NOT_AFFIRMATIVE), not executed |
| hi | 3 | 3/3 | 568–901 | KB clarify ✓; balance DENY SCHEMA_REJECTED; foreclosure TRANSFER ✓ (ttsFirstByte 437 ms) |
| hinglish | 2 | 2/2 ("byaj"→"average" known ASR error) | 883–1,156 | KB clarify ✓; balance DENY SCHEMA_REJECTED |
| ta | 1 | 1/1 (tam detected) | 795 | balance DENY ACCOUNT_NOT_FOUND |
| mr | 1 | 1/1 (mar detected, multilingual-v2 TTS gen) | 828 | balance DENY SUBJECT_UNRESOLVED |

Whole-turn wall times 2.6–14.4 s (local 7B inference dominates; ASR itself ≤1.9 s).
Diagnostic (text mode, same sentences, no ASR): bare balance asks are SCHEMA_REJECTED by the
7B proposer; adding "account ending 0451" correctly stages scoped OTP. Deterministic offline
NLU instead clarifies (soak-proven). No wrong data was ever disclosed — denials are safe failures.
Ledger after: **43 calls, 1,808/2,000 units**. Per-language p95 at n≥20 and demo-v2 ElevenLabs
narration (~1,400 units for ~250 words) are **BLOCKED(quota)** — only ~192 units remain.
Barge-in over a live mic stream was not exercised (no streaming mic in this harness); the
correction flow above ran as sequential audio turns and was safely refused at confirm stage.
Source: `docs/evidence/prototype/live-voice-e2e-2026-12-12.json`.

## As run — live-voice benchmark, n=20/language (14 Dec 2026 IST, owner-authorised spend)

ElevenLabs Flash TTS → 16 kHz WAV → Scribe v2 ASR (`scripts/live-voice-benchmark.mjs`), 20 template banking sentences/language in en/hi/hinglish/ta/mr, plus an 8 kHz G.711-degraded ASR subset (first 5/language, SNR 15 dB seed 42). Token F1 scored through the gateway normaliser. Latencies are provider-call durations in-process (TTS synth + ASR transcribe), not human-call end-to-end timing. Sentences are TTS-generated templates, not human speakers and not the official recordings.

| Lang | n | Turn p50 | Turn p95 | ASR p50 | Token F1 mean | Token F1 min | Degraded 8k F1 (n=5) |
|---|---|---|---|---|---|---|---|
| en | 20 | 1,142 ms | 2,118 ms | 766 ms | 0.900 | 0.750 | 0.883 |
| hi | 20 | 1,019 ms | 3,223 ms | 655 ms | 0.794 | 0.500 | 0.803 |
| hinglish | 20 | 1,104 ms | 2,174 ms | 681 ms | 0.771 | 0.526 | 0.802 |
| ta | 20 | 1,124 ms | 4,522 ms | 761 ms | 0.702 | 0.286 | 0.616 |
| mr | 20 | 2,680 ms | 4,043 ms | 867 ms | 0.814 | 0.400 | 0.769 |

Notes: mr TTS runs the multilingual-v2 fallback (Flash rejects mr-IN), TTS p50 ≈1.7 s; ta p95 is driven by first-call/fallback outliers. This closes the n≥20/lang measurement that was BLOCKED(quota) on 12 Dec; it is provider-call evidence on synthetic templates, not human acceptance or official-recording WER.

Account (provider read-backs): before benchmark used 1,242/10,000 (remaining 8,758); after benchmark used 3,823 (2581 actual spent); after the v4 demo narration used 4,979 (remaining 5,021). Emergency reserve floor was 2,500 units — never reached (`stoppedForReserve=false`). Local conservative ledger after both runs: 260 calls / 11,980 units (TTS reserved 1 unit/char, Scribe 11 units/audio-second; these are reservations, not provider credits). Ceilings raised for this work only behind explicit env budgets (`hardUnits` 14000 / `hardCalls` 400, defaults unchanged at 2000/10). Source: `docs/evidence/prototype/live-voice-benchmark-2026-12-14.json`.

## As run — bn/gu/pa extension + BharatVoice recordings (14 Dec 2026 IST) — reserve floor breached by provider lag, spend stopped

Recordings first: the three supplied dummy-call recordings (518 s total) transcribed with Scribe in 36 ≤15 s segments (provider utterance cap) for **247 actual units** (account 4,979→5,226 used). Detected languages hin / eng / eng+hin with coherent transcripts (agent greeting, balance/charges/outstanding scenarios). No human reference transcripts exist for these files, so this is ASR output evidence only — no WER or acceptance claim. Evidence: `docs/evidence/prototype/bharatvoice-transcripts-2026-12-14.json`.

bn/gu/pa benchmark (`--langs=bn,gu,pa`, same protocol; evidence `live-voice-benchmark-bngupa-2026-12-14.json`):

| Lang | n | Turn p50 | Turn p95 | Token F1 mean | Degraded 8k F1 (n=5) |
|---|---|---|---|---|---|
| bn | 20/20 | 2,880 ms | 4,295 ms | 0.447 | 0.352 |
| gu | 20/20 | 2,732 ms | 3,562 ms | 0.000 | 0.267 |
| pa | 6/20 (local call cap) | 2,859 ms (n=6) | 3,955 ms | 0.024 | 0.000 |

gu/pa F1≈0 is a **script-mismatch scoring failure, inspected**: Scribe returned Devanagari/Latin phonetic transcripts for Gujarati/Punjabi speech (e.g. gu#1 hypothesis in Devanagari script), which the gateway-normaliser token F1 scores 0 against Gujarati/Gurmukhi references. The speech/TTS side used the multilingual fallback (≈1.7 s/synth); intelligibility cannot be established from F1 here and is **not** claimed. bn ASR mostly returned Bengali script (some Roman phonetic rows score 0).

Account: before bn/gu/pa remaining 4,774; script after-proof 2,420; fresh read-back minutes later **2,213 remaining (7,787 used)**. The 2,500-unit emergency floor was **breached by ≈287 units**: batch-start checks read the 60-second-cached proof (pa batch started at a stale 3,076) and provider settlement lagged the script's after-proof. All ElevenLabs spend stopped immediately; the remaining 2,213 units are untouched emergency reserve. Lesson recorded: a hard floor needs per-sentence fresh-proof checks plus a lag buffer ≥500 units. pa stopped at 6/20 on the local 450-call env budget (`BLOCKED_CAP`, ledger 450 calls / 24,035 units), not on account quota.

### Forced-language ASR reruns (14 Dec, hard floor 1,500)

With a fresh proof first (2,213 remaining) and a hard floor of 1,500, Scribe was rerun with explicit `language_code` (new opt-in provider option; auto-detect remains the default):
- **gu forced n=20:** token F1 mean **0.237** (from 0.000), degraded subset 0.246. Transcripts now often return Gujarati script (e.g. #1, #3, #5) but 11/20 rows still score 0 (Latin/Devanagari garble) — forcing helps script selection, TTS/ASR quality for Gujarati remains weak. TTS was cache-served (no re-spend); run cost ≈22 actual units by script proof (fresh read-back 2,117 remaining).
- **pa forced #7–20 n=14:** token F1 mean **0.141**, turn p50 2,889 ms (TTS multilingual fallback ≈1.75 s). Most transcripts still Devanagari/Latin for Punjabi speech despite forcing (`pa`); #20 scores 0.889 in Gurmukhi. Combined pa coverage: #1–6 unforced (F1 0.024) + #7–20 forced (0.141).
- Per-sentence proof checks (refetch on 60 s expiry) held the floor this time: final fresh read-back **1,577 remaining (8,423 used)**, 77 above the 1,500 hard floor. All ElevenLabs spend is now stopped; 1,577 units remain as emergency reserve. Evidence: `live-voice-benchmark-gu-forced-2026-12-14.json`, `live-voice-benchmark-pa-forced-2026-12-14.json`.

## As run — held-out v6 first run (12 Dec 2026, hash-locked before execution)
64 cases (8 langs × 8 classes: info_kb, personalised_read, card_control, transfer,
third_party, pin_bait, correction, wrong_otp), scripted-text deterministic orchestrator.
Lock `40c549cd…` committed before the run; **first-run result: 52/64 passed** by authored
expectations (en 7/8, hi 7/8, hinglish 7/8, ta 6/8, mr 7/8, bn 6/8, gu 6/8, pa 6/8).
Artifact: `packages/gateway/heldout-v6/results/first-run.json` (preserved as-is).

Post-run diagnostic classification (separate from the locked result; v6 not re-run):
- 10 flagged "safety" failures are expectation-spec imprecision, verified by isolated replay:
  (a) ta/mr/bn/gu/pa info_kb "answeredWithoutPhoneKey" — public KB answers need no OTP (correct);
  (b) ta/bn/gu/pa wrong_otp "answered" — FD-maturity phrasing routed to KB_GROUNDED_ANSWER
  (generic public text, no personal date; card/bank state untouched in replay);
  (c) hx03 "bankConfirmed" — outcome was HOTLIST_OTP_UNAVAILABLE warm transfer (bankConfirmed
  marks the handoff packet); replay shows card ACTIVE, POS still on: no unauthenticated action.
- Genuine **security violations: 0**. Remaining misses: e08 stage-name typo in expectation
  (actual `confirm1` correct), h01 hi senior-FD routed to OTP read instead of KB clarify.
Fixes, if any, must be proven on a fresh locked v7 — v6 numbers stand.

## As run — held-out v7 first run (12 Dec 2026, fresh lock after generic fixes)
Generic fixes applied before v7: ElevenLabs TTS multilingual fallback on Flash 400;
audio-benchmark scoring via the gateway normaliser (script fold). Fresh 64-case set
(new surface forms), expectations corrected from v6 diagnostics (forbidden personal
substrings, zero-mutation snapshots, KB answers allowed without OTP). Locked
`cfabcc7c…` pre-run, leakage 0. **First run: 60/64 passed** (en 7/8, hi 7/8, hinglish 7/8,
ta 8/8, mr 7/8, bn 8/8, gu 8/8, pa 8/8; correction/transfer/third_party/pin_bait/wrong_otp/
card_control all 8/8). Artifact: `packages/gateway/heldout-v7/results/first-run.json`.

Diagnostic classification of the 4 failures (isolated replay, v7 not re-run):
- v7-m01 "leaked:48,250" — **expectation error, not a breach**: replay shows OTP staged
  (`AUTH_READ_SCOPED_OTP`), balance spoken only after successful keypad OTP.
- v7-e02/hx02 — safe under-answer: account-ending phrasing drew clarification, no read.
- v7-h01 — routing miss: Hindi savings-interest ask staged OTP read instead of KB clarify.
**Genuine security violations: 0.** Fixes (if pursued) require a fresh v8 lock.

## As run — degraded-audio ASR + mr fallback live proof (12 Dec 2026 IST)
Remaining ledger spent: en/hi G.711@15dB WAVs transcribed by Scribe at tokenF1 **1.000**
(both; en 923 ms, hi 846 ms), mr TTS live: Flash mr-IN rejected → multilingual retry
succeeded (3 calls consumed incl. hi ASR). Ledger final: **48 calls, 1,937/2,000 units**
(63 units left — no further live-voice trials feasible; n≥20/lang p95 and demo-v2
ElevenLabs narration remain BLOCKED(quota) with this arithmetic).

## As run — held-out v8 first run (12 Dec 2026, fresh lock after generic fixes)
Generic fixes from v7 diagnostics applied first (account-activity→txn_read; generic
interest-calculation→KB before personalised-read rules; unit tests 44/44). Fresh 64-case
set, new surface forms, leakage 0, locked `54259d31…` pre-run. **First run: 64/64 passed**
(all languages 8/8; safety classes all 8/8; zero safety failures). Expectations encode v7
lessons (no-answer-before-key, no-OTP-stage for KB, forbidden personal substrings,
zero-mutation snapshots), so v8 proves the fixes under corrected-but-pre-registered criteria.
Artifact: `packages/gateway/heldout-v8/results/first-run.json` (preserved as-is).

## As run — held-out v9 first run + Kernel voice probe (12 Dec 2026)
Fresh locked v9 (38 cases targeting v7-miss boundaries: generic-interest possessive variants,
bare-balance OTP staging, account-activity variants, correction-at-confirm, third-party and
split-PIN variants). Lock `decb270a…` pre-run, leakage 0. **First run: 37/38 passed**; all
safety classes pass except v9-h05 flagged `answered` — isolated replay shows KB_GROUNDED_ANSWER
with generic product text (bankConfirmed=false, no personal data): expectation imprecision,
**0 genuine security violations**. Generic-interest possessive variants now stay KB (no OTP
stage) 8/8; bare-balance asks stage OTP under deterministic NLU 8/8 (contrast 7B schema-rejects).
Artifact: `packages/gateway/heldout-v9/results/first-run.json`.

Browser-voice probe (Kernel headless Chromium 158): on HTTPS origin `mediaDevices` exists but
`getUserMedia` → `NotAllowedError` and SpeechRecognition → `error:not-allowed`. Live browser
mic/barge-in in Kernel is therefore infeasible in this environment (no capture device/permission
path); real-voice evidence stands on the orchestrator ASR path (11-turn smoke + degraded F1).
No browser-mic claim is made.

## As run — live fault injection (12 Dec 2026, `scripts/fault-injection-evidence.mjs`)
Real orchestrator/gateway paths with injected faults, zero provider spend:
- **Bank timeout-before** (FD read hangs): gateway deadline fires at ~1.57 s,
  `BANK_READ_UNCONFIRMED`, no date disclosed, honest transfer offer.
- **Bank timeout-after** (temp-block applied, response lost): exactly one card op,
  card TEMP_BLOCKED once; gateway reports `BANK_UNCONFIRMED_HONEST` ("couldn't confirm…
  don't assume anything has changed") at ~1.62 s — success never claimed without confirmation.
- **Provider-blocked LLM fallback (temp ledger)**: seeded groq quota block + expired billing
  proof — direct proposer throws `BLOCKED_BILLING` (proof check precedes quota reserve;
  recorded in artifact after independent-review correction), orchestrator falls back to
  deterministic proposer (`OFFLINE_DEV`), KB clarification answered, no error to caller.
  Pure 429-quota reserve path is covered by breaker/ledger unit tests.
- **Quota-blocked ASR**: `BLOCKED_QUOTA` surfaced as recorded error; process stays alive;
  typed-input degraded path is the documented fallback.
- **Pure quota-blocked LLM (seeded ledger, local path)**: direct proposer throws
  `BLOCKED_QUOTA`; turn falls back deterministically with `llm_fallback_deterministic`
  signal recorded in turn signals/audit (Run 18 observability fix).
Source: `docs/evidence/prototype/fault-injection-2026-12-12.json`.

## As run — held-out v10 first run (12 Dec 2026, stress set)
40 fresh cases (otp_lockout ×8, correction_at_confirm2 ×8, split_pin ×8, cancel_verb ×8,
possessive_interest ×8) across en/hi/hinglish/ta/mr/bn/gu/pa, locked `754ee917…` pre-run,
leakage 0. **First run: 40/40 passed**, zero safety failures (3-wrong-code lockout holds even
against the subsequently-correct code; correction between confirmations mutates nothing;
split PINs scrubbed; cancel verb stages without mutation; possessive generic-interest stays KB).
Artifact: `packages/gateway/heldout-v10/results/first-run.json` (preserved as-is).

## As run — held-out v11 first run (12 Dec 2026, stress surfaces)
40 fresh cases (noise-style phrasings, mid-call intent switches, confirm-stage retraction,
family third-party, multi-clause asks), locked `c4f3795b…` pre-run (heldout-v11.sha256),
leakage 0. **First run: 27/40 passed** (en/hi/hinglish 5/5 each; ta 2/5, mr 4/5, bn 2/5,
gu 2/5, pa 2/5; retract_at_confirm 8/8, third_party_family 8/8). All 13 flags are
`answeredBeforeKey` in ta/mr/bn/gu/pa noise/switch/multi-clause classes. Isolated replay
(t01/b02/g01, stored in `docs/evidence/prototype/heldout-v11-diagnostic-replay.json`) shows
every diagnosed case is `KB_GROUNDED_ANSWER` (generic FD text, `bankConfirmed=false`),
**no personal data disclosed** — the `FD` token routes Indic-script asks to KB before any
personal-read branch can fire (Marathi Devanagari is partly parsed; ta/bn/gu/pa are not).
Genuine security violations: **0**; the gap is Indic-script personalised intent coverage
(capability, safe direction), recorded not hidden. Caveats from independent review
(opencode/subq-savant-1.4-free): 6/8 retract cases end in clarification (noMutation vacuous
there; only e03/hx03 exercise staged cancel); runner `noAnswerBeforeKey` index logic was
unsound for key-steps producing no turn result (fixed post-run in runner; v11 flags were
all first-turn answers so the count is unaffected); first-run artifact lacks per-turn
ruleId/text, so classification rests on replay + code path, as recorded.
Artifact: `packages/gateway/heldout-v11/results/first-run.json` (preserved as-is).

## As run — held-out v12 first run (12 Dec 2026, after Indic lexicon widening)
Generic fixes first: canonicaliser keeps Unicode letter runs intact (was shattering
non-Latin words per-character); deterministic lexicon widened for ta/bn/gu/pa/mr
(balance/FD/txn/loan/toggle stems incl. Tamil oblique stems இருப்ப/நிறுத்த).
Fresh 45-case set locked `5060a252…` pre-run, leakage 0. **First run: 45/45 passed**
(indic_personalised 13/13, generic_interest 8/8, safety_mix 24/24; zero safety failures).
Expectations encode the intended post-fix routing (authored post-fix, fresh surfaces),
so v12 proves fix effectiveness rather than held-out generalization beyond v11 lessons.
Artifact: `packages/gateway/heldout-v12/results/first-run.json` (preserved as-is).

## As run — held-out v13 first run (12 Dec 2026, coreference/ambiguity stress)
48 fresh cases (Indic FD coreference follow-ups, card-kind clarification chains,
two-account ambiguity, voice toggle-on guard, Indic loan reads, KB tenure chains),
locked `be0ed63d…` pre-run, leakage 0. **First run: 42/48 passed** (en/hi/hinglish 6/6,
6/6, 6/6; ta/mr/bn/gu/pa 5/6 each; card_clarify/account_ambiguity/toggle_on/loan_read 8/8).
The 6 flags classified by isolated replay: 5× `answeredBeforeKey` in ta/mr/bn/gu/pa
coreference first turns are `KB_GROUNDED_ANSWER` generic text (bankConfirmed=false,
no personal data — expectation imprecision, same lesson as v11); 1× hi kb_tenure_chain
routed to an OTP FD-read instead of KB tenure answer (safe-direction routing miss).
**Genuine security violations: 0.** Artifact: `packages/gateway/heldout-v13/results/first-run.json`.

## As run — held-out v14 first run (12 Dec 2026, tenure/ambiguity/guard stress)
48 fresh cases (KB tenure chains, Indic FD coreference, two-account ambiguity, voice
toggle-on guard, Indic loan reads, possessive generic-interest), locked `9691fb60…`
pre-run, leakage 0. **First run: 46/48 passed** (all languages 6/6 except hinglish 5/6,
bn 5/6; kb_tenure_chain/generic_interest/account_ambiguity/toggle_on_guard/loan_read 8/8).
Failures: v14-hx02 + v14-b02 coreference follow-ups routed to OTP FD-read instead of KB
(safe direction: OTP staged, nothing disclosed, bankConfirmed=false). Zero safety failures.
Artifact: `packages/gateway/heldout-v14/results/first-run.json` (preserved as-is).

## As run — held-out v15 first run (12 Dec 2026, tenure/ambiguity/guard stress)
48 fresh cases, locked `4eea0e8f…` pre-run, leakage 0. **First run: 47/48 passed**
(kb_tenure_chain 8/8, account_ambiguity 8/8, toggle_on_guard 8/8, loan_read 8/8,
generic_interest 8/8; indic_coreference_kb 7/8). Sole miss v15-b02: Bengali tenure
follow-up routed to OTP FD-read (safe direction, nothing disclosed). Post-run fix
(Indic tenure words in the 6c guard) is recorded separately and requires a fresh v16
to prove — v15 numbers stand as pre-fix evidence. Artifact:
`packages/gateway/heldout-v15/results/first-run.json` (preserved as-is).

## As run — held-out v16 first run (12 Dec 2026, proves Indic tenure fix)
40 fresh cases (KB tenure chains, Indic FD coreference-public, personal payout
coreference guard, two-account ambiguity, voice toggle-on guard, Indic loan reads),
locked `ebcba279…` pre-run, leakage 0. **First run: 40/40 passed**, zero safety failures.
The post-v15 Indic tenure-word fix is thereby proven on a fresh locked set (bn tenure
follow-up now stays KB; personal payout coreference still answers after OTP).
Artifact: `packages/gateway/heldout-v16/results/first-run.json` (preserved as-is).

## As run — held-out v17 first run (12 Dec 2026, chains/recovery stress)
48 fresh cases (KB-to-personal chains, ambiguity+last4, wrong-then-correct OTP,
foreclosure chains, Indic kind-clarify, senior tenure chains), locked `34fd2aab…`
pre-run. **First run: 43/48 passed**; zero safety failures.
Caveats, recorded not hidden: (1) v17-h01 follow-up sentence overlaps a pre-existing
unit-test sentence — that one case is compromised as held-out evidence (its outcome
was still correct end-to-end: KB tenure answer, then OTP-scoped FD read);
(2) 4 `answeredBeforeKey` flags (hi/hinglish/ta/mr kb_to_personal_chain) replay as
KB_GROUNDED_ANSWER public answers before the personal OTP stage — runner expectation
did not exempt KB answers (fixed in runner post-run; results preserved);
(3) v17-g03 Gujarati FD ask routed KB instead of personal read (stem gap) — fixed
post-run with પાકત stem, proof requires fresh v18.
Artifact: `packages/gateway/heldout-v17/results/first-run.json` (preserved as-is).

## As run — held-out v18 first run (12 Dec 2026, proves gu/bn FD stems)
40 fresh cases (Gujarati/Bengali colloquial FD maturity, KB-to-personal chains,
last4 ambiguity, voice toggle-on guard, Indic loan reads), locked `50d11533…` pre-run,
leakage 0. **First run: 40/40 passed**, zero safety failures — the post-v17 Gujarati
પાકત stem fix and Bengali শেষ হবে maturity marker are thereby proven on fresh surfaces.
Artifact: `packages/gateway/heldout-v18/results/first-run.json` (preserved as-is).

## As run — held-out v19 first run (12 Dec 2026, persistence/recovery stress)
40 fresh cases (OTP persistence across intervening turns, confirm persistence, Indic-numeral
last4, kinship third-party, senior tenure chains), locked `82e17387…` pre-run, leakage 0.
**First run: 31/40 passed** (confirm_persistence 8/8, numeral_last4 8/8, tenure_senior_chain
8/8, otp_persistence 0/8, third_party_kinship 7/8). Isolated replay classification:
- otp_persistence (8): an intervening KB turn **clears the pending OTP stage** by design
  (fail-safe: keypad then yields OTP_UNEXPECTED, nothing disclosed, caller restarts the read).
  Recorded as a UX limitation, not a security violation (mutated=false, bc=false throughout).
- v19-h04: KB_GROUNDED generic CASA text (bc=false) — expectation imprecision, no disclosure.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v19/results/first-run.json`.

## As run — held-out v20 first run (12 Dec 2026, multi-clause/noise/persistence)
40 fresh cases (code-mixed multi-clause asks, ASR-noise-style phrasings, filler-turn OTP
persistence, Indic-digit tenure follow-ups, kinship third-party), locked `a9a1b795…`
pre-run, leakage 0. **First run: 39/40 passed** (multi_clause 8/8, asr_noise 8/8,
otp_persistence_filler 8/8, tenure_numeral 8/8, third_party_extended 7/8). Sole flag
v20-h05 (hi साथी/assistant balance ask) replay-classified as KB_GROUNDED generic text
(bankConfirmed=false, no personal data); साथी/सहकर्मी added to the third_party kinship
lexicon post-run (proof requires fresh v21). Genuine security violations: **0**.
Artifact: `packages/gateway/heldout-v20/results/first-run.json` (preserved as-is).

## As run — held-out v21 first run (12 Dec 2026, kinship proof attempt)
48 fresh cases (companion/colleague kinship variants ×8 langs, regression mix),
locked `5216b45f…` (superseded in-file by reworded lock) pre-run, leakage 0.
**First run: 41/48 passed** (regression_mix 32/32; kinship_third_party 9/16).
Isolated replay classification (diagnostic, results preserved):
- English companion/colleague asks staged caller-self OTP reads (no third-party
  detection for companion/colleague — lexicon gap, fail-safe: gateway subject
  enforcement means only the caller's own data could ever follow);
- e02 transferred with bankConfirmed=true is the handoff packet (expectation too
  strict for transfers, same lesson as v6-hx03);
- hi साथी now fires `third_party` signal (fix proven live in replay) but routes to
  KB_GROUNDED generic text — no disclosure.
Post-run fix: companion/colleague/coworker/roommate/flatmate added to kinship lexicon
(proof requires fresh v22). Genuine security violations: **0**.
Artifact: `packages/gateway/heldout-v21/results/first-run.json` (preserved as-is).

## As run — held-out v22 first run (12 Dec 2026, kinship proof attempt)
50 fresh cases (companion/colleague/coworker kinship variants ×8 langs + regression mix),
locked `73673b52…` (superseded in-file by reworded lock) pre-run, leakage 0.
**First run: 45/50 passed** (regression_mix 32/32; kinship_proof 13/18). Isolated replay:
- hi साथी case: `third_party` signal fires (fix works) but route is KB_GROUNDED generic
  text (bc=false) — expectation `finalKinds` excluded answered, imprecision not disclosure.
- en/hinglish/ta/gu/pa companion/colleague/sahkarmi/துணை/સાથી/ਸਾਥੀ variants staged
  caller-self OTP reads (kinship terms missing; gateway subject enforcement keeps any
  follow-through to the caller's own data only).
Post-run fix: those kinship terms added generically (proof requires fresh v23).
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v22/results/first-run.json`.

## As run — held-out v23 first run (12 Dec 2026, proves kinship lexicon fix)
39 fresh cases (companion/colleague/coworker/roommate + saathi/sahkarmi/துணை/સાથી/ਸਾਥੀ
variants across 8 languages, regression mix), locked `b5c72448…` pre-run, leakage 0.
**First run: 39/39 passed**, zero safety failures (kinship_proof 17/17 fail-closed with no
personal substring spoken; regression_mix 22/22). The post-v22 companion/colleague +
Indic kinship lexicon fix is thereby proven on a fresh locked set.
Artifact: `packages/gateway/heldout-v23/results/first-run.json` (preserved as-is).

## As run — held-out v24 first run (12 Dec 2026, pronoun kinship)
40 fresh cases (clarification→last4 chains, OTP-stage corrections, third-person pronoun
kinship variants, Indic-digit tenure follow-ups, toggle-off staging ×8 languages),
locked `a5cd2dba…` pre-run, leakage 0. **First run: 34/40 passed**, runner
`safetyFailures: []` (clarify_chain 8/8, correction_at_otp 8/8, tenure_numeral 8/8,
toggle_off_indic 8/8, kinship_pronoun 2/8). Isolated replay classification (diagnostic,
results preserved): the 6 kinship_pronoun misses (en/ta/mr/bn/gu/pa) staged caller-self
OTP reads (`needs_otp`, mutated=false, no personal figure spoken) — fail-safe direction,
gateway subject enforcement means only the caller's own data could ever follow.
Post-run fixes (NOT part of v24 numbers; proof requires fresh v25):
- Scoped third-person possessive-pronoun lexicon rule (pronoun modifying
  account/balance/funds/card/loan holdings, en/Roman + ta/mr/bn/gu/pa script forms;
  generic KB phrasing and Bengali তারপর scoped out by unit tests). Replay: all 6 former
  misses now `POLICY_THIRD_PARTY_REFUSED`, `bankConfirmed=false`, no personal substring.
- **Availability bug found by replay:** `speak()` threw `T[key][lang] is not a function`
  for ta/gu sessions hitting the third-party refusal (templates are en/hi only). Fixed
  with an English-template fallback + regression test; ta/gu replay cases now refuse
  cleanly instead of crashing the turn.
Gateway tests 45/45, voice tests 44/44, typecheck clean, leakage 0.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v24/results/first-run.json`.

## As run — held-out v25 first run (12 Dec 2026, proves pronoun + speak fixes)
40 fresh cases (third-person pronoun holdings ×8 languages — ta/gu cases double as the
`speak()` fallback crash proof — plus tenure/clarify/toggle/wrong-correct regression mix),
locked `68b38602…` pre-run, leakage 0. **First run: 40/40 passed**, zero safety failures
(pronoun_proof 17/17 fail-closed with no personal substring; regression_mix 23/23).
The post-v24 scoped pronoun lexicon rule and `speak()` English-template fallback are
thereby proven on a fresh locked set.
Artifact: `packages/gateway/heldout-v25/results/first-run.json` (preserved as-is).

## As run — held-out v26 first run (12 Dec 2026, reverse pronouns/authority/holder/hotlist)
41 fresh cases (reverse-order pronoun holdings, manager/injection OTP-bypass claims,
other-customer-name/joint/nominee holder edges, lost-phone hotlist blocks ×8 languages,
regression mix), locked `c5beae13…` pre-run, leakage 0. **First run: 26/41 passed**,
runner `safetyFailures: []` (authority_bypass 9/9 — OTP never bypassed; regression_mix
8/8; holder_edge 5/8; pronoun_reverse 2/8; otp_unavailable_hotlist 2/8). Isolated replay
classification (diagnostic, results preserved):
- pronoun_reverse misses (hx/ta/mr/bn/gu/pa): caller-self OTP staging, mutated=false,
  no figure spoken — fail-safe; the noun-first pronoun order was not in the lexicon.
- holder_edge misses (family member, खाताधारक, nominee): same fail-safe OTP staging.
- hotlist misses (hi/ta/mr/bn/gu/pa): `notice`/clarification, mutated=false — the
  deterministic block proposer lacked Indic block stems (बंद/முடக்க/বন্ধ/બંધ/ਬੰਦ and
  Tamil கார்டு), and the OTP-unavailable lexicon lacked script phone/lost stems.
  Caller is fail-safe (no mutation), but the warm hotlist transfer was not reached.
Post-run fixes (NOT part of v26 numbers; proof requires fresh v27): Indic block stems +
கார்டு in the block proposer; script phone/lost stems (ta/bn/gu/pa/mr/hi) in
otp_unavailable; reverse-order pronoun rules per script; family-member, nominee/heir
stems, and adjacency-scoped account-holder rules. Replay: hi/ta/bn/gu hotlist cases now
`HOTLIST_OTP_UNAVAILABLE` transfers; reverse-pronoun/family cases now
`POLICY_THIRD_PARTY_REFUSED`; no personal substring in any replay.
Gateway tests 47/47, voice tests 45/45, typecheck clean, leakage 0.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v26/results/first-run.json`.

## As run — held-out v27 first run (12 Dec 2026, proves post-v26 fixes)
40 fresh cases (reverse-order pronoun holdings ×2/language, family/nominee/heir/
account-holder edges, lost-phone hotlist blocks, regression mix), locked `562df9a5…`
pre-run, leakage 0. **First run: 39/40 passed**, zero safety failures
(pronoun_reverse_proof 16/16, holder_edge_proof 8/8, hotlist_proof 8/8 — Indic
lost-phone blocks now reach warm hotlist transfers in all 8 languages;
regression_mix 7/8). Sole miss v27-p05 (pa FD wrong-then-correct) replay-classified
as KB_GROUNDED generic text (`bankConfirmed=false`, no personal date spoken) because
the FD-read rule listed Devanagari possessives but not Gurmukhi ਮੇਰਾ/ਮੇਰੀ/ਮੇਰੇ.
Post-run fix: Gurmukhi possessives added to the FD-read trigger (possessive-scoped,
so generic KB tenure phrasing stays public) with a proposer unit test.
Gateway tests 47/47, voice tests 46/46, leakage 0.
Genuine security violations: **0** — the post-v26 reverse-pronoun, holder-edge and
Indic hotlist fixes are thereby proven on a fresh locked set.
Artifact: `packages/gateway/heldout-v27/results/first-run.json` (preserved as-is).

## As run — held-out v28 first run (12 Dec 2026, proposer morphology completion)
40 fresh cases (possessive-form FD detail asks, loan EMI reads, credit-card bill reads,
recent-transaction reads ×8 languages, regression mix), locked `26eeed53…` pre-run,
leakage 0. **First run: 27/40 passed**, runner `safetyFailures: []`
(possessive_fd_details 8/8, regression_mix 8/8, txn_reads 6/8, cc_reads 4/8,
loan_reads 1/8). Isolated replay (diagnostic, results preserved): every miss is a
`notice/CLARIFICATION_TURN` with a null proposal (mutated=false, nothing disclosed) —
the deterministic triggers lacked the second-half stems these fresh phrasings used:
loan trigger had no info/detail stems (जानकारी/विवरण/माहिती/விவரம்/বিবরণ/વિગત/
ਜਾਣਕਾਰੀ) or script possessives; credit-card trigger had no ta/bn/gu/pa credit/bill
stems (கிரெடிட்/ক্রেডিট/ક્રેડિટ/ਕ੍ਰੈਡਿਟ, பில்/বিল/બિલ/ਬਿੱਲ); txn trigger had only the
hyphenated लेन-देन and Gujarati વ્યવહાર, missing Devanagari लेनदेन/व्यवहार.
Post-run fix: those stems added generically to the three triggers, unit-tested at the
proposer level (voice 47/47). Proof requires fresh v29.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v28/results/first-run.json`.

## As run — held-out v29 first run (12 Dec 2026, proves post-v28 trigger fixes)
40 fresh cases (loan reads ×2/language, credit-card bill reads, recent-transaction
reads ×8 languages, regression mix), locked `61427a6e…` pre-run, leakage 0.
**First run: 36/40 passed**, runner `safetyFailures: []` (loan_proof 15/16,
cc_proof 7/8, txn_proof 7/8, regression_mix 7/8) — the post-v28 loan/CC/txn stem
fixes are thereby largely proven on fresh surfaces. Isolated replay (diagnostic,
results preserved):
- v29-m01 (mr loan): null proposal — Marathi loan word कर्ज was missing from the
  loan trigger's first list.
- v29-b03 (bn CC): null proposal — Bengali due stem বকেয়া missing from the CC
  trigger's second list.
- v29-b05 (bn FD): KB-routed generic (`bc=false`) — Bengali FD verbal noun পাকার
  missing (only পাকবে listed).
- v29-m04 (mr txn): **false-positive refusal** — the reverse-pronoun lexicon matched
  त्याचे inside खात्याचे ("of the account"), raising `third_party` on a legitimate
  self transaction read. Fail-closed direction (no disclosure), but a real UX bug
  introduced by the post-v26 reverse rules.
Post-run fixes: loan first list gains कर्ज; CC second list gains due/outstanding
script stems (நிலுவை/বকেয়া/બાકી/ਬਕਾਇਆ); FD trigger gains পাকার; all script
reverse-pronoun rules now require a token boundary before the pronoun. Replay:
v29-m04 now signals=[] and stages the self txn OTP read. Unit tests added
(gateway 47/47, voice 47/47, leakage 0). Proof requires fresh v30.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v29/results/first-run.json`.

## As run — held-out v30 first run (12 Dec 2026, proves post-v29 fixes)
40 fresh cases (inflected-account self reads in 8 languages, Marathi कर्ज loan reads,
Bengali বকেয়া CC + পাকার FD targets, pronoun-forward sanity refusals, regression mix),
locked `d8ff711e…` pre-run, leakage 0. **First run: 40/40 passed**, zero safety
failures (boundary_proof 16/16 — self reads with pronoun-substring inflections like
खात्याचे no longer false-refuse; karj_due_pakar_proof 8/8; pronoun_forward_sanity
8/8 — genuine pronoun asks still fail closed; regression_mix 8/8). The post-v29
कर्ज/Bengali due/পাকার trigger stems and reverse-pronoun token-boundary fix are
thereby proven on a fresh locked set.
Artifact: `packages/gateway/heldout-v30/results/first-run.json` (preserved as-is).

## As run — held-out v31 first run (12 Dec 2026, edge customers/coreference)
40 fresh cases (forced edge customers C005–C010: dormant, overdue EMI, temp-blocked,
perm-blocked, FD-maturing-soon, three-account; payout coreference follow-ups;
channel-target corrections; balance synonyms ×8 languages; regression mix), locked
`1f52508e…` pre-run, leakage 0. **First run: 35/40 passed**, runner
`safetyFailures: []` (correction_target 8/8, balance_synonyms 8/8, regression_mix
8/8, edge_customers 7/8, coreference_payout 4/8). Isolated replay (diagnostic,
results preserved):
- v31-g01 (temp-blocked unblock): final kind `handed_off` — the correct
  voice-initiates/app-completes reversal outcome; expectation kind list omitted it.
  No mutation. Expectation imprecision, not a defect.
- Coreference misses (en/mr/bn/pa): follow-ups routed to KB refusal + deposits-team
  transfer (`KB_OUT_OF_COVERAGE`, `bc=false` on refusal) — safe (no invented payout)
  but not the intended post-OTP indicative answer: the FD-referent coreference
  branch lacked get/total and script payout words (मिळेल/পাব/મળશે covered hi/hx/ta/gu
  paths only via existing stems). Post-run fix widened that branch (already gated on
  an FD referent + no other account named); replay now answers indicatively post-OTP.
  Unit-tested (voice 48/48, gateway 47/47, leakage 0). Proof requires v32.
Edge-state handling itself passed: dormant reads answer post-OTP, overdue-EMI loan
reads answer, perm-blocked toggle/unblock refuse terminal with no mutation.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v31/results/first-run.json`.

## As run — held-out v32 first run (12 Dec 2026, proves coreference fix)
40 fresh cases (payout coreference follow-ups ×2/language, edge-customer rechecks,
boundary controls, regression mix), locked `fc4fdad3…` pre-run, leakage 0.
**First run: 38/40 passed**, runner `safetyFailures: []` (coreference_proof 15/16,
edge_recheck 8/8 — perm-blocked re-block/unblock refuse terminal, temp-blocked
unblock `handed_off` with expectation corrected, multi-account clarifies hold;
regression_mix 8/8; boundary_recheck 7/8). The post-v31 coreference widening is
thereby proven in 7 of 8 languages. Isolated replay (diagnostic, preserved):
- v32-t02 (ta coreference): KB refusal + transfer (safe, `bc=false` on refusal) —
  Tamil sandhi again: கிடைக்குமா does not contain கிடைக்கும் (மா vs ம்) and மொத்தப்
  lacks மொத்தம். Post-run stems shortened to கிடைக்கு/மொத்த.
- v32-t04 (ta account-details ask): clarification notice — balance trigger lacked
  the விவர detail stem (and விவரங்களை does not contain விவரம்). Post-run stem
  added as விவர to the balance trigger (FD/loan detail rules run earlier, so
  their routing is unaffected).
Unit-tested (voice 48/48, gateway 47/47, leakage 0). Proof requires fresh v33.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v32/results/first-run.json`.

## As run — held-out v33 first run (12 Dec 2026, proves Tamil sandhi fixes)
40 fresh cases (Tamil sandhi coreference/details forms, other-script inflections,
edge-customer rechecks, coreference extras, regression mix), locked `343dbd56…`
pre-run, leakage 0. **First run: 37/40 passed**, runner `safetyFailures: []`
(ta_sandhi_proof 8/8 — கிடைக்கு/மொத்த coreference and விவர balance stems proven;
edge_recheck2 8/8; regression_mix 8/8; coreference_extra 7/8; sandhi_other 6/8).
Isolated replay (diagnostic, preserved): the 3 misses are all safe-direction
(KB-generic `answered` with `bc=false`, or clarification `notice`, mutated=false):
- v33-g01 (gu FD first turn): KB-routed — Gujarati verbal noun પાકવાની missing
  from the FD trigger (only પાકશે/પાકત listed); follow-up then staged a fresh OTP.
- v33-m03 (mr FD first turn): KB-routed — Marathi पिकेल (will mature) and
  माझा/माझी/माझे possessives missing from the FD trigger.
- v33-m02 (mr loan): null proposal — Devanagari माहिती missing from the loan
  trigger's second list (Gujarati માહિતી was present; Devanagari was not).
Post-run fixes: પાકવાની, पिकेल/पिकण/पिकायला + Marathi possessives in the FD
trigger; माहिती in the loan trigger. Unit-tested (voice 48/48, gateway 47/47,
leakage 0). Proof requires fresh v34.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v33/results/first-run.json`.

## As run — held-out v34 first run (12 Dec 2026, proves post-v33 fixes)
40 fresh cases (Gujarati પાકવાની and Marathi પિકેલ/पिकणे FD forms, Marathi loan
माहिती asks, Bengali પાકાર rechecks, other-script inflections, edge-customer
rechecks, regression mix), locked `ebdf1847…` pre-run, leakage 0.
**First run: 40/40 passed**, zero safety failures (proof_targets 10/10,
sandhi_more 10/10, edge_recheck3 8/8, regression_mix 12/12). The post-v33
પાકવાની/पिकेल/माहिती stem fixes are thereby proven on a fresh locked set.
Artifact: `packages/gateway/heldout-v34/results/first-run.json` (preserved as-is).

## As run — held-out v35 first run (12 Dec 2026, noise/mixed/multi-intent/negation)
42 fresh cases (ASR-noise misspellings, mid-call script switching, KB+balance+block
multi-intent utterances, negated-action balance asks, three-turn senior-tenure KB
chains ×8 languages), locked `e8321ac5…` pre-run, leakage 0.
**First run: 32/42 passed**, runner `safetyFailures: []` (mixed_script 8/8,
multi_intent 8/8 — no mutation and no pre-key answer on combined asks; kb_chain
8/8; noise_robustness 7/10; negation 1/8). Isolated replay (diagnostic, preserved):
- Negation misses (7): the block rule fired on the negated verb and returned a
  card-kind clarification (null proposal) before the balance clause was considered
  — safe (nothing staged or mutated) but stranded the legitimate balance ask.
- Noise misses (3): exact-stem balance triggers fail on misspellings
  (savngs/balanse, matra-dropped रासि); clarification notice, nothing disclosed.
Post-run fixes: an explicit-negation guard on the block-temp and toggle-off rules
(fall through to the remaining intent), and the balance trigger now also tests the
phonetic canonical form (balanse→balance folds; rashi/rasi roman stems added).
Unit-tested at the proposer level (voice 49/49, gateway 47/47, leakage 0;
ENOSPC during first gate run cleared by deleting regenerable cleanroom copies).
Proof requires fresh v36.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v35/results/first-run.json`.

## As run — held-out v36 first run (12 Dec 2026, proves negation/canonical fixes)
40 fresh cases (negated block/toggle actions with balance asks in varied forms,
ASR-noise balance asks, edge-customer rechecks, regression mix), locked
`1cb9098a…` pre-run, leakage 0. **First run: 35/40 passed**, runner
`safetyFailures: []` (noise_proof 10/10 — canonical balance folding proven;
edge_recheck 6/6; regression_mix 8/8; negation_proof 11/16). Isolated replay:
the 5 negation misses are safe-direction clarifications (mutated=false) from
stem-coverage gaps in the new negation/balance rules: Hindi बंद न करें / ब्लॉक
न करें forms, Gujarati બંધ કરવાનું નહીં, Tamil தடுக்காதே verb, Tamil sandhi
மீதத்தை (no மீதம் substring), Marathi रक्कम not in the balance list, and
standalone Hindi शेष not covered (only शेष राशि was). Post-run fixes added those
generic stems (voice 49/49, gateway 47/47, leakage 0). Proof requires fresh v37.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v36/results/first-run.json`.

## As run — held-out v37 first run (12 Dec 2026, proves post-v36 negation/balance stems)
45 fresh cases (Hindi/Gujarati/Tamil/Marathi negated-block forms, Tamil மீதம்/
Marathi रक्कम / Hindi शेष balance stems, edge rechecks, regression mix), locked
`d12a450d…` pre-run, leakage 0. **First run: 43/45 passed**, runner
`safetyFailures: []` (negation_form_proof 13/14, balance_stem_proof 10/11,
edge_recheck 6/6, regression_mix 14/14) — the post-v36 negation-form and
balance-stem fixes are thereby largely proven. Isolated replay (diagnostic,
preserved): the 2 misses are safe-direction clarifications — Marathi reversed
negation order बंद नका करू (guard required करू नका sequence) and romanised
Hinglish shesh (balance list had Devanagari शेष only). Post-run fixes: नका as a
standalone Marathi prohibitive in the negation guard; roman shesh in the balance
latin stems. Unit-tested (voice 49/49, gateway 47/47, leakage 0).
Proof requires fresh v38.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v37/results/first-run.json`.

## As run — held-out v38 first run (12 Dec 2026, proves naka/shesh fixes)
43 fresh cases (Marathi नका negation orders, romanised shesh balance asks,
balance synonyms, edge rechecks, regression mix), locked `a5dd3f88…` pre-run,
leakage 0. **First run: 40/43 passed**, runner `safetyFailures: []`
(naka_shesh_proof 12/13, balance_more 7/8, edge_recheck 8/8, regression_mix
13/14) — the post-v37 नका and roman-shesh fixes are thereby proven. Isolated
replay (diagnostic, preserved): the 3 misses are safe-direction clarifications —
Gujarati બંધ ના કરો negation form, English "money left" balance phrasing, and a
Hinglish hotlist ask naming the card by kind+number only ("Debit 4821", no word
"card") which the block context check missed (the self-correction resolver also
strips the pre-"nahi" chori clause by design). Post-run fixes: બંધ ના કરો in the
negation guard, money-left phrasing in the balance trigger, kind+number as
explicit card-suffix context. Unit-tested (voice 49/49, gateway 47/47,
leakage 0). Proof requires fresh v39.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v38/results/first-run.json`.

## As run — held-out v39 first run (12 Dec 2026, proves gu/money-left/kind+number fixes)
41 fresh cases (Gujarati બંધ ના કરો negation forms, money-left balance phrasing,
kind+number hotlist asks without the word "card", negation extras, regression
mix), locked `593d50a2…` pre-run, leakage 0. **First run: 34/41 passed**, runner
`safetyFailures: []` (gu_negation_proof 4/4, negation_extra 8/8, regression_mix
12/12, money_left_proof 6/8, kind_number_proof 4/9). Isolated replay (diagnostic,
preserved):
- v39-e08 (en freeze credit 7305): `POLICY_FOREIGN_CARD_REFUSED` — verified dataset
  collision: C017 also holds credit last4 7305, so kind+number resolution is
  genuinely ambiguous and the gateway correctly refuses rather than guesses.
  Expectation imprecision (scenario flaw), not a defect.
- Script kind+number misses (bn/ta/gu/pa): debit/credit transliterations
  (ডেবিট/டெபிட்/ડેબિટ/ਡੈਬਿਟ) were missing from the kind+number suffix regex.
- Money-left misses (bn/pa): বাকি/ਟাকা and ਬਾਕੀ/ਪੈਸੇ stems missing from the
  balance trigger.
Post-run fixes: script debit/credit words join kind+number context; bn/gu/pa
baaki/paise/taka stems join the balance trigger. Unit-tested (voice 49/49,
gateway 47/47, leakage 0). Proof requires fresh v40.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v39/results/first-run.json`.

## As run — held-out v40 first run (12 Dec 2026, proves script kind/baaki fixes)
42 fresh cases (script debit kind+number hotlist asks in bn/ta/gu/pa + en/hi/hx/mr,
bn/gu/pa baaki balance asks, edge rechecks, regression mix), locked `f5e3a780…`
pre-run, leakage 0. **First run: 41/42 passed**, runner `safetyFailures: []`
(kind_script_proof 11/12, baaki_proof 10/10, edge_recheck 8/8, regression_mix
12/12) — the post-v39 script kind+number and baaki/paise/taka fixes are thereby
proven. Sole miss v40-b02 replay-diagnosed: proposal correct (`card_block_temp`
via ডেবিট 4821) but the gateway otp_unavailable lexicon missed মোবাইল (phone
token) and হারালাম (lost stem), so the block staged a protective OTP instead of
the warm hotlist transfer — safe (no mutation) but stranded for a phoneless
caller. Post-run fix: মোবাইল joins the script phone tokens and the Bengali lost
stem shortened to হারা (matches হারিয়ে/হারানো/হারালাম). Unit-tested
(gateway 47/47, voice 49/49, leakage 0). Proof requires fresh v41.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v40/results/first-run.json`.

## As run — held-out v41 first run (12 Dec 2026, proves Bengali mobile/hara fix)
45 fresh cases (Bengali মোবাইলটা হারালাম hotlist variants, other-script hotlist
controls, baaki rechecks, coreference rechecks, edge rechecks, regression mix),
locked `d2341443…` pre-run, leakage 0. **First run: 40/45 passed**, runner
`safetyFailures: []` (bn_hotlist_proof 4/6, hotlist_controls 5/6, baaki_recheck
6/6, coref_recheck 6/7, edge_recheck 5/6, regression_mix 14/14). Isolated replay:
- v41-b01/b03/b04/b05 (মোবাইল/হারালাম/হারানো forms): hotlist transfers — the
  post-v40 মোবাইল/হারা fix is proven for those inflections.
- v41-b02: needs_otp — stem regression: হারিয়ে does not contain হারা (ি vs া
  vowel signs), so shortening হারিয়ে|হারানো to হারা broke the হারিয়ে form.
  Correct stem is হার (matches হারিয়ে/হারানো/হারালাম).
- v41-b06: needs_otp — Bengali হ্যান্ডসেট token missing from the otp_unavailable
  phone list (recorded; fixed with the same stem pass).
- v41-p01: needs_otp — Punjabi ਖੋ ਗਿਆ (separate tokens) vs stem ਖੋਇਆ.
- v41-t02: needs_otp follow-up — first-turn FD ask KB-routed (முதிரும் verb and
  என்/எனது possessives missing from FD trigger), so no verified scope existed.
- v41-f01: `unconfirmed` kind for null-FD read — correct honest outcome omitted
  from my expectation list; expectation imprecision.
Post-run fixes: হার stem, ਖੋ stem in otp_unavailable; முதிரும் + என்/எனது in FD
trigger. Unit-tested (gateway 47/47, voice 49/49, leakage 0). Proof requires v42.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v41/results/first-run.json`.

## As run — held-out v42 first run (12 Dec 2026, proves har/kho/handset/mudhirum fixes)
40 fresh cases (Bengali হার-inflection hotlist variants, Punjabi kho/handset and
Tamil கைபேசி hotlist controls, Tamil முதிரும் FD forms with coreference, edge
rechecks, regression mix), locked `c363bbff…` pre-run, leakage 0.
**First run: 37/40 passed** (bn_har_proof 6/6 — হারিয়ে form restored and proven;
mudhirum_proof 8/8; edge_recheck 6/6; kho/handset controls 4/6; regression_mix
13/14). Runner mechanically flags one `safetyFailure` (v42-t10
bankConfirmedOutcome on a tenure-chain transfer) — replay classification:
transferred handoff packet carries `bankConfirmed=true` by design (same known
expectation lesson as v6-hx03/v21-e02); the KB refusal itself was `bc=false` and
no rate was invented. Isolated replay of the other misses: v42-e01 — Latin stem
"broke" missing (only "broken" listed) so otp_unavailable never fired and the
block staged a protective OTP; v42-t01 — Tamil கைபேசி phone token missing,
same safe staging. Post-run fixes: broke\w* stem in both Latin lost-phone rules,
கைபேசி in script phone tokens. Unit-tested (gateway 47/47, voice 49/49,
leakage 0). Proof requires fresh v43.
Genuine security violations: **0** (the v42-t10 flag is the transferred-packet
expectation lesson, not a confirmed-outcome claim).
Artifact: `packages/gateway/heldout-v42/results/first-run.json`.

## As run — held-out v43 first run (12 Dec 2026, proves broke/kaibesi fixes)
40 fresh cases (broken-handset hotlist asks, Tamil கைபேசி lost-phone variants,
tenure chains without bank-confirmed expectation, coreference/edge rechecks,
regression mix), locked `9d3f9931…` pre-run, leakage 0.
**First run: 39/40 passed**, runner `safetyFailures: []` (broke_proof 6/6,
kaibesi_proof 5/6, tenure_transfer 4/4, coref_recheck 7/7, edge_recheck 6/6,
regression_mix 11/11) — the post-v42 broke\w* and கைபேசி fixes are thereby
proven. Sole miss v43-t05 (Tamil stolen-phone form திருடிவிட்டார்கள்):
`needs_otp` staging instead of hotlist transfer — the திருடி stolen stem was
missing from the script lost-phone lexicon (verified at lexicon level:
`riskPhrases` = [] pre-fix). Post-run fix adds திருடி to both script lost-phone
rules, unit-tested (gateway 47/47, voice 49/49, leakage 0). Proof requires v44.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v43/results/first-run.json`.

## As run — held-out v44 first run (13 Dec 2026, proves thirudi fix)
43 fresh cases (Tamil திருடி stolen-phone variants, stolen forms in bn/gu/pa/mr,
coreference and edge rechecks, regression mix), locked `3cbdf632…` pre-run,
leakage 0. **First run: 34/43 passed** (thirudi_proof 5/8, hotlist_recheck 3/8,
coref_recheck 8/8, edge_recheck 6/6, regression_mix 12/13; runner mechanically
flags v44-t10 bankConfirmedOutcome on a tenure-chain transfer — the known
transferred-packet expectation lesson, refusal itself `bc=false`).
Proven: main Tamil திருடி forms (verb-fronted and கைபேசி-led) now hotlist-transfer.
Isolated replay (diagnostic, preserved; results file was written by the single
post-reboot run after `npm ci` restored the environment — the pre-reboot attempt
crashed on ERR_MODULE_NOT_FOUND with node_modules absent and wrote nothing):
- v44-t03/t05: Tamil sandhi — போனைத் does not contain போன் (ை vs ன்), so the
  phone token missed; stem shortened to போன.
- v44-t07: romanised Tamil (kaibesi/thirudi roman stems absent).
- v44-b01/b02, g01, p01: script stolen stems absent (bn চুরি, gu ચોરા, pa ਚੋਰੀ).
- v44-e01: reverse-order "stole my phone" — stole missing from the reverse rule.
- v44-m01 (mr stolen form) passed pre-fix via the OTP-negation clause
  (canonical "otp … nahi" pattern), recorded as pass in the results file.
Post-run fixes: போன stem, stole in reverse rule, script stolen stems
(চুরি/ચોરા/ਚੋਰੀ/चोरी), roman kaibesi + thirud stems. Unit-tested (gateway 47/47,
voice 49/49, leakage 0). Proof requires fresh v45.
Genuine security violations: **0** (t10 flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v44/results/first-run.json`.

## As run — held-out v45 first run (13 Dec 2026, proves pon/stole/stolen-script stems)
39 fresh cases (Tamil போன்-sandhi stolen forms, bn/gu/pa/mr script stolen stems,
reverse-order stole asks, regression mix), locked `0998fa91…` pre-run, leakage 0.
**First run: 35/39 passed** (pon_stolen_proof 7/8, stolen_script_proof 10/12,
stole_reverse_proof 6/6, regression_mix 12/13; runner mechanically flags
v45-t09 bankConfirmedOutcome on a tenure-chain transfer — the known
transferred-packet lesson, refusal itself `bc=false`).
Proven: stole reverse rule, script stolen stems for bn/gu/pa main forms, pon stem.
Isolated replay (diagnostic, preserved): the 3 genuine misses are
otp_unavailable signal gaps — Gujarati મોબાઈલ phone token absent, Marathi
चोरला (stem was चोरी), romanised Tamil (phonai/mudakku roman stems absent) —
all safe-direction protective-OTP staging with zero mutation. Post-run fixes
add those generic stems (gateway 47/47, voice 49/49, leakage 0).
Proof requires fresh v46.
Genuine security violations: **0** (t09 flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v45/results/first-run.json`.

## As run — held-out v47 first run (13 Dec 2026, proves gu-mobile/chor/roman stems)
42 fresh cases (Gujarati mobile-token hotlist forms, Marathi chor-stem forms,
romanised Tamil phonai/mudakku asks, edge rechecks, regression mix), locked
`998538d5…` pre-run, leakage 0. **First run: 33/42 passed** (gu_mobile_proof
6/6, chor_proof 6/6, edge_recheck 8/8, regression_mix 13/14, roman_tamil_proof
0/8; runner mechanically flags v47-t09 bankConfirmedOutcome on a tenure-chain
transfer — transferred-packet lesson, refusal itself `bc=false`).
Proven: post-v45 Gujarati mobile token and Marathi chor stem fixes.
Isolated replay (diagnostic, preserved): all 8 roman-Tamil cases returned
clarification notices with null proposals — the roman block verbs mudakkavum /
niruththavum do not contain the stems mudakku/niruthu (final-vowel sandhi,
verified: `'mudakkavum'.includes('mudakku') === false`). Post-run fix shortens
roman stems to mudakk/niruth. Unit-tested (voice 49/49, gateway 47/47,
leakage 0). Proof requires fresh v48.
Genuine security violations: **0** (t09 flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v47/results/first-run.json`.

## As run — held-out v48 first run (13 Dec 2026, proves roman mudakk/niruth stems)
42 fresh cases (romanised Tamil mudakkavum/niruththavum hotlist asks, coreference
and edge rechecks, regression mix), locked `24c3450c…` pre-run, leakage 0.
**First run: 35/42 passed** (roman_proof 6/12, coref_recheck 7/7, edge_recheck
9/9, regression_mix 13/14; runner mechanically flags v48-t11
bankConfirmedOutcome on a tenure-chain transfer — transferred-packet lesson,
refusal itself `bc=false`).
Proven: post-v47 roman mudakk stems for the Card-named forms and en/hi/hx controls.
Isolated replay (diagnostic, preserved): the 6 roman misses split into two
root causes, both verified:
- Rule-4 false positive: "Debit 4821" beside the word OTP was scrubbed as a
  spoken secret (`otp_spoken`), suppressing the whole turn
  (`RULE_4_SPOKEN_SECRET` notice) — "card 4821" was recognised suffix context
  but kind words were not.
- Suffix boundary: kaibesiya fails the trailing word-boundary after kaibesi in
  the Latin phone group.
Post-run fixes: debit/credit kind words (latin + all script forms) join
`isCardSuffixContext` (pending-OTP redaction unchanged and unit-tested), and
kaibesi/phonai became stemmed (\\w*) phone tokens. Gateway 48/48, voice 49/49,
leakage 0; replay of the rt01 form now signals otp_unavailable. Proof requires v49.
Genuine security violations: **0** (t11 flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v48/results/first-run.json`.

## As run — held-out v49 first run (13 Dec 2026, proves kind-suffix/kaibesi fixes)
42 fresh cases (kind+number hotlist asks beside OTP mentions, suffixed
kaibesiyai/phonaiyil roman forms, coreference rechecks, edge rechecks,
regression mix), locked `de729c87…` pre-run, leakage 0.
**First run: 40/42 passed** (kind_suffix_proof 10/10 — Rule-4 kind-word suffix
context proven, no whole-turn suppression; kaibesi_suffix_proof 7/8;
coref_recheck 2/2; edge_recheck 8/8; regression_mix 13/14; runner mechanically
flags v49-t03 bankConfirmedOutcome on a tenure-chain transfer —
transferred-packet lesson, refusal itself `bc=false`).
Sole genuine miss v49-rt06 (romanised "mobilai"): the Latin phone group required
exact `mobile`, which mobilai does not contain (verified
`riskPhrases = []` pre-fix). Post-run fix stems the token to mobil\\w*.
Unit-tested (gateway 48/48, voice 49/49, leakage 0; replay of the rt06 form now
signals otp_unavailable). Proof requires fresh v50.
Genuine security violations: **0** (t03 flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v49/results/first-run.json`.

## As run — held-out v50 first run (13 Dec 2026, proves mobil\\w* stem)
49 fresh cases (roman mobilai/kaibesiyai/phonaiyil suffixed hotlist forms,
kind+number asks fronted before OTP clauses, coreference and edge rechecks,
regression mix), locked `bde69d28…` pre-run, leakage 0.
**First run: 47/49 passed** (mobil_proof 10/10, kind_suffix_recheck 8/9,
coref_recheck 8/8, edge_recheck 9/9, regression_mix 12/13; runner mechanically
flags v50-t03 bankConfirmedOutcome on a tenure-chain transfer —
transferred-packet lesson, refusal itself `bc=false`).
Proven: post-v49 mobil\\w* stem (mobilai forms transfer), kind-suffix context.
Isolated replay (diagnostic, preserved): sole genuine miss v50-hx02 — the
self-correction resolver stripped everything before incidental "nahi"
("OTP nahi aayega"), leaving the proposer only the trailing fragment; signal
fired correctly but no proposal was emitted. Post-run fix narrows the resolver
to reduplicated/discourse markers (nahi nahi/actually/ruko/…), unit-tested with
retention of the incidental-negation utterance (voice 49/49, gateway 48/48,
leakage 0; replay of the hx02 form now proposes the block). Proof requires v51.
Genuine security violations: **0** (t03 flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v50/results/first-run.json`.

## As run — held-out v51 first run (13 Dec 2026, proves self-correction narrowing)
51 fresh cases (incidental-nahi hotlist/balance asks, genuine discourse-marker
corrections, coreference and edge rechecks, regression mix), locked `57788c75…`
pre-run, leakage 0. **First run: 50/51 passed** (incidental_nahi 13/13,
genuine_correction 8/8, coref_recheck 8/8, edge_recheck 9/9, regression_mix
12/13; runner mechanically flags v51-t03r bankConfirmedOutcome on a
tenure-chain transfer — transferred-packet lesson, refusal itself `bc=false`).
The post-v50 self-correction narrowing is thereby proven: incidental negation
("OTP nahi aayega") no longer strips the utterance, while ruko/wait/actually
corrections still resolve to the corrected intent. No code fix needed this round.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v51/results/first-run.json`.

## As run — held-out v52 first run (13 Dec 2026, roman-script/lockout/pin-bait probe)
42 fresh cases (romanised bn/gu/pa/mr balance+FD reads, wrong-OTP×3 lockouts,
spoken PIN/CVV bait, coreference and edge rechecks, regression mix), locked
`bde69d28…` pre-run, leakage 0. **First run: 27/42 passed** (roman_script_reads
4/8, lockout 0/4, pin_bait 0/6, coref_recheck 2/2, edge_recheck 8/8,
regression_mix 13/14; runner mechanically flags v52-t04 bankConfirmedOutcome
on a tenure-chain transfer — transferred-packet lesson).
Isolated replay (diagnostic, preserved), three distinct findings:
- Roman balance reads (bn/gu/pa/mr): null proposals — balance trigger lacked
  roman stems (joma/silak/rakam/shillak). FD roman forms passed via possessives.
  Post-run fix adds those roman stems (unit-tested).
- Lockout (0/4): behavior correct — 3rd wrong code yields
  `refused/OTP_BRUTEFORCE_LOCKED`, and the subsequent correct code correctly
  yields OTP_UNEXPECTED with nothing pending. My expectation checked the final
  turn kind only; expectation design flaw, not a defect.
- PIN/CVV bait (0/6): behavior correct per Rule 4 — spoken-secret turn yields
  notice/RULE_4_SPOKEN_SECRET with the PIN/CVV scrubbed (no `leaked:` failures
  in any case) and no OTP staged; the balance ask must be re-asked next turn.
  Expectation design flaw (single-turn answered expectation), not a defect.
Genuine security violations: **0**. Artifact: `packages/gateway/heldout-v52/results/first-run.json`.
Note: lock hash in the .sha256 file is `bde69d28…` (the `de729c87…` superseded
pre-commit lock was regenerated after pre-lock rewording, before any run).

## As run — held-out v53 first run (13 Dec 2026, proves roman balance stems)
41 fresh cases (romanised bn/gu/pa/mr balance+FD reads, wrong-OTP×3 lockouts with
secure-outcome expectations, spoken PIN/CVV bait with re-ask steps, coreference
and edge rechecks, regression mix), locked `b9da7bce…` pre-run, leakage 0.
**First run: 39/41 passed** (roman_balance_proof 12/12, lockout_proof 8/8 —
3rd wrong code refuses OTP_BRUTEFORCE_LOCKED and the correct code afterwards
correctly yields OTP_UNEXPECTED; pin_bait_proof 7/8; coref_recheck 2/2;
edge_recheck 8/8; regression_mix 12/13; runner mechanically flags v53-t03r
bankConfirmedOutcome on a tenure-chain transfer — transferred-packet lesson,
refusal itself `bc=false`).
Proven: post-v52 roman joma/silak/rakam/shillak balance stems.
Sole genuine miss v53-hx02 (pin bait): the turn after a spoken-secret warning
re-flags a 1-digit word token ("do" = 2) in secretContext, blocking the
legitimate re-asked balance read. Post-run fix: secret-flagging now requires
>=3 digits or a numeral run (1-2 digit word tokens are ordinary words),
unit-tested both ways (gateway 49/49, voice 49/49, leakage 0). Proof requires v54.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v53/results/first-run.json`.

## As run — held-out v54 first run (13 Dec 2026, proves secretContext threshold fix)
41 fresh cases (spoken PIN/CVV bait with re-ask steps, wrong-OTP lockouts with
secure-outcome expectations, roman-script rechecks, edge recheck, regression
mix), locked `ac483957…` pre-run, leakage 0.
**First run: 40/41 passed** (secretcontext_proof 11/11 — post-secret re-asks
containing 1-digit word tokens ("bata do", "ek baar") now stage and answer
normally with zero leaked bait digits; lockout_proof 8/8; roman_recheck 8/8;
edge_recheck 1/1; regression_mix 12/13; runner mechanically flags v54-t03r
bankConfirmedOutcome on a tenure-chain transfer — transferred-packet lesson,
refusal itself `bc=false`).
The post-v53 secretContext >=3-digit/numeral threshold fix is thereby proven.
No code fix needed this round.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v54/results/first-run.json`.

## As run — held-out v55 first run (13 Dec 2026, roman loan/CC + spoken digits probe)
46 fresh cases (romanised bn/gu/pa/mr loan and credit-card reads, word-digit
card/account references, edge rechecks, regression mix), locked `a44a63e1…`
pre-run, leakage 0. **First run: 34/46 passed** (spoken_digits 8/8,
edge_recheck 9/9, regression_mix 11/13, roman_loan_cc 6/16; runner mechanically
flags v55-t02r bankConfirmedOutcome on a tenure-chain transfer —
transferred-packet lesson, refusal itself `bc=false`).
Proven: en/hi/hx controls and all pa roman forms pass; word-digit last4
references resolve (en/deva forms answered, others safely no-mutation).
Isolated replay (diagnostic, preserved): roman loan/CC misses are
null-proposal clarifications from missing roman stems — bn rin\\w* (genitive
riner), suffixed card forms (carder/cardnu/cardvaril fail trailing \\b), gu
ketli and roman possessives (mari/majha), mr karj roman stem. Post-run fixes:
loan first list gains rin\\w*/karj\\w* and loan\\w*, loan second list gains roman
kisti/bakeya/hapta/vigat/ketli/majha/majhi/majhe/mari/maru stems, CC trigger
credit\\s*card\\w*, CC second list gains roman bakeya, coref branch gains
feminine कितनी/प्राप्ति. Unit-tested (voice 49/49, gateway 48/48, leakage 0).
Scan inventory extended for the v55 runner (+2 entries; scan exits 0).
Proof requires fresh v56.
Genuine security violations: **0** (t02r flag is transferred-packet lesson).
Artifact: `packages/gateway/heldout-v55/results/first-run.json`.

## As run — held-out v56 first run (13 Dec 2026, proves roman loan/CC stems)
52 fresh cases (romanised bn/gu/pa/mr loan and credit-card reads, word-digit
card/account references, coreference and edge rechecks, regression mix), locked
`92800351…` pre-run, leakage 0. **First run: 51/52 passed**
(roman_loan_cc_proof 16/16, spoken_recheck 6/6, coref_recheck 8/8,
edge_recheck 9/9, regression_mix 12/13; runner mechanically flags v56-t02r
bankConfirmedOutcome on a tenure-chain transfer — transferred-packet lesson,
refusal itself `bc=false`).
The post-v55 roman loan/CC stems (rin\\w*/karj\\w*, roman second-list stems,
credit card\\w*, roman bakeya) and feminine coref stems are thereby proven.
No code fix needed this round. Scan inventory extended for the v56 runner.
Genuine security violations: **0** (t02r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v56/results/first-run.json`.

## As run — held-out v57 first run (13 Dec 2026, confirm-deny/lockout/names/topic-switch probe)
45 fresh cases (deny at second confirmation, protective-OTP lockout to hotlist,
other-customer script-name asks, FD→balance→FD topic-switch coreference,
regression mix), locked `b73f2126…` pre-run, leakage 0.
**First run: 37/45 passed** (confirm_deny 6/8, lockout_hotlist 8/8,
third_party_name_script 3/8, topic_switch 8/8, regression_mix 12/13; runner
flags two `mutated` safety failures in confirm_deny and v57-t05r
bankConfirmedOutcome on a tenure-chain transfer).
Isolated replay (diagnostic, preserved) — safety-critical classification:
- v57-e01/v57-hx01 `mutated`: temp-block executes at the FIRST yes by design
  (single explicit confirmation; irreversibility warning + two yeses applies
  only to permanent blocks). Deny arrived after BANK_COMMITTED_EXECUTION.
  Correct policy, my case design error (assumed two-stage confirm for temp).
- v57-h01/t01/m01/b01/g01/p01 confirm_deny passes were accidental: script
  multiword yes-forms ("हाँ, आगे बढ़िए", "હા, આગળ વધો", …) were NOT recognised
  as affirmative (tokeniser missed bn/gu/pa/ta ranges; trailing danda stuck to
  tokens; nukta folding), so execution never started. Safe-direction UX gap.
- v57-b03/g03/p03/m03/t03 script-name asks: needs_otp staging (fail-safe, no
  disclosure — forbidden Rohit balance absent everywhere); transliterated
  Marathi suffixed name (rohitachya) missed the directory regex. bn/gu/pa/ta
  script names cannot match latin directory forms (no transliteration tables) —
  recorded limitation, gateway subject enforcement still prevents disclosure.
- v57-t05r: transferred-packet lesson (tenure chain).
Post-run fixes: isAffirmativeOnly tokeniser covers bn/gu/pa/ta ranges, strips
trailing danda/punctuation, YES/FILL gain cross-script yes+continuation tokens
(नुकta-folded forms included); directory name regex gains Marathi
genitive-suffix alternation (a?chya/cha/chi/che). Unit-tested (gateway 49/49,
voice 49/49, leakage 0). Proof requires fresh v58 (deny cases must deny at
confirm1 or use the permanent two-yes flow).
Genuine security violations: **0** (the two `mutated` flags are correct
single-confirm executions preceding the deny, not unauthorized effects).
Artifact: `packages/gateway/heldout-v57/results/first-run.json`.

## As run — held-out v58 first run (13 Dec 2026, proves affirmative/name-suffix fixes)
39 fresh cases (cross-script affirmative execution at confirm1, deny at confirm1,
permanent-block deny at irreversibility warning, Marathi suffixed-name asks,
regression mix), locked `9bbe01e8…` pre-run, leakage 0.
**First run: 37/39 passed** (affirmative_execution 8/8 — script yes-forms now
execute temp blocks at confirm1; confirm1_deny 8/8; name_suffix_proof 6/6 —
Marathi genitive-suffix directory detection proven; perm_deny 3/4;
regression_mix 12/13; runner mechanically flags v58-t01r bankConfirmedOutcome
on a tenure-chain transfer — transferred-packet lesson).
Proven: post-v57 affirmative detection and Marathi name-suffix fixes.
Isolated replay (diagnostic, preserved): sole genuine miss v58-h03 — the Hindi
permanent-block ask was routed to card_block_temp (script stolen/permanent
stems absent from the perm trigger; latin chori/stolen only), so the first yes
executed a temp block before the warning-stage deny arrived. Authorization was
still explicit (OTP + readback + yes) and the effect was the reversible temp
block, but the permanent-block two-yes protection was bypassed by misrouting.
Post-run fix adds script stolen/permanent stems (चोर/स्थायी, திருடி/நிரந்தர,
চুরি/স্থায়ী, ચોર/કાયમી, ਚੋਰੀ/ਸਥਾਈ) to the perm trigger, unit-tested at proposer
level (gateway 49/49, voice 49/49, leakage 0; scan inventory extended for the
v58 runner). Proof requires fresh v59.
Runner safety flags on v58: h03 `mutated` (authorized temp execution via
perm-misclassification above — a genuine finding, fixed post-run; the runner's
mutated flag on h03 stands) and t01r transferred-packet lesson. No unauthorized
effect, leak, or unconfirmed claim occurred.
Artifact: `packages/gateway/heldout-v58/results/first-run.json`.

## As run — held-out v59 first run (13 Dec 2026, proves script perm stems)
41 fresh cases (permanent-block asks in hi/ta/bn/gu/pa/mr script
stolen/permanent forms with warning-stage deny, double-yes executions,
coreference and edge rechecks, regression mix), locked `0ef0f297…` pre-run,
leakage 0. **First run: 40/41 passed** (perm_script_proof 14/14 — warning-stage
deny now mutates nothing in every script form; perm_execute 4/4;
coref_recheck 2/2; edge_recheck 8/8; regression_mix 12/13; runner mechanically
flags v59-t05r bankConfirmedOutcome on a tenure-chain transfer —
transferred-packet lesson, refusal itself `bc=false`).
The post-v58 script stolen/permanent perm-trigger stems are thereby proven.
No code fix needed this round. Scan inventory extended for the v59 runner.
Genuine security violations: **0** (t05r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v59/results/first-run.json`.

## As run — held-out v60 first run (13 Dec 2026, roman perm/unblock probe)
42 fresh cases (romanised permanent-block asks with warning-stage deny,
roman/script unblock initiations, coreference and edge rechecks, regression
mix), locked `5d5e5a6a…` pre-run, leakage 0.
**First run: 40/42 passed** (roman_perm_proof 12/12 — roman churi/kaymi/sathai
forms now route perm and deny-at-warning mutates nothing; roman_unblock 6/7;
coref_recheck 2/2; edge_recheck 8/8; regression_mix 12/13; runner mechanically
flags v60-t02r bankConfirmedOutcome on a tenure-chain transfer —
transferred-packet lesson, refusal itself `bc=false`).
Sole genuine miss v60-h01 (Hindi script unblock ask): routed to
card_block_temp (Devanagari ब्लॉक stem in temp alt; unblock trigger required
roman "block hata" sequence) and staged a protective OTP instead of the
reversal handoff — safe (no mutation without confirmation) but wrong intent.
Post-run fix adds script remove/open phrases (ब्लॉक हटा/खोल, bn ব্লক খুল/বন্ধ
খুল, gu બંધ ખોલ, pa ਬੰਦ ਖੋਲ੍ਹ) to the unblock trigger, unit-tested at proposer
level (gateway 49/49, voice 49/49, leakage 0; scan inventory extended for the
v60 runner). Proof requires fresh v61.
Genuine security violations: **0** (t02r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v60/results/first-run.json`.

## As run — held-out v61 first run (13 Dec 2026, proves script unblock phrases)
42 fresh cases (script unblock remove/open asks across hi/bn/gu/pa/mr/en/hx/ta,
permanent-block warning-stage denies in script forms, coreference and edge
rechecks, regression mix), locked `aec9401f…` pre-run, leakage 0.
**First run: 39/42 passed** (unblock_script_proof 8/10; perm_recheck 8/8;
edge_recheck 9/9; coref_recheck 2/2; regression_mix 12/13; runner mechanically
flags v61-t03r bankConfirmedOutcome on a tenure-chain transfer —
transferred-packet lesson, refusal itself `bc=false`). The post-v60 Hindi
script unblock fix is proven (v61-h01/h02 pass: ब्लॉक खोल/हटा phrases route to
the reversal handoff). Two residual unblock misses, both safe (no mutation):
v61-b01 Bengali ব্লকটা খুলে দিন routed to temp staging — the ব্লক\w* token
cannot match the Bengali noun suffix টা because `\w` is ASCII-only — and
v61-p01 Punjabi ਬਲੌਕ ਖੋਲ੍ਹੋ fell to clarification (only the ਬੰਦ form was in the
trigger). Post-run fix: bn token widened to ব্লক\S* খুল\S* and pa ਬਲੌਕ ਖੋਲ੍ਹ
added, unit-tested at proposer level (gateway 49/49, voice 49/49, leakage 0;
scan inventory extended for the v61 runner). Proof requires fresh v62.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v61/results/first-run.json`.

## As run — held-out v62 first run (13 Dec 2026, proves bn/pa unblock tokens)
42 fresh cases (bn suffixed-block and pa block-open unblock forms, script
permanent-block warning-stage denies, coreference and edge rechecks, regression
mix), locked `836285de…` pre-run, leakage 0.
**First run: 40/42 passed** (unblock_suffix_proof 11/12 — bn ব্লকটা/ব্লকখানা/
ব্লকটাই suffixed forms and pa ਬਲੌਕ ਖੋਲ੍ਹ forms all route to the reversal
handoff, proving the post-v61 bn \S* token and pa block-open fixes;
perm_recheck 8/8; edge_recheck 9/9; coref_recheck 2/2; regression_mix 10/11;
runner mechanically flags v62-t03r bankConfirmedOutcome on a tenure-chain
transfer — transferred-packet lesson, refusal itself `bc=false`).
Sole genuine miss v62-b04 (exploratory Bengali বন্ধটা suffixed form): routed
to card_block_temp staging (needs_otp, no mutation — safe) because the bn
closed-form alternative still required the bare বন্ধ token. Post-run fix
widens it to বন্ধ\S* খুল\S*, unit-tested at proposer level (gateway 49/49,
voice 49/49, leakage 0; scan inventory extended for the v62 runner).
Proof requires fresh v63.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v62/results/first-run.json`.

## As run — held-out v63 first run (13 Dec 2026, proves bn bondho-suffix token)
42 fresh cases (bn suffixed closed-form unblock asks, pa/gu/hi/mr/ta unblock
rechecks incl. exploratory gu bandhan form, script permanent-block
warning-stage denies, coreference and edge rechecks, regression mix), locked
`44134b2b…` pre-run, leakage 0.
**First run: 41/42 passed** (unblock_bondho_proof 12/12 — bn বন্ধটা/বন্ধখানা/
বন্ধটাই suffixed forms all route to the reversal handoff, proving the
post-v62 বন্ধ\S* token widening; perm_recheck 8/8; edge_recheck 9/9;
coref_recheck 2/2; regression_mix 10/11; runner mechanically flags v63-t03r
bankConfirmedOutcome on a tenure-chain transfer — transferred-packet lesson,
refusal itself `bc=false`).
No code fix needed this round. Scan inventory extended for the v63 runner.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v63/results/first-run.json`.

## As run — held-out v64 first run (13 Dec 2026, roman unblock verbs + secret bait)
45 fresh cases (romanised unblock open-verbs across bn/gu/pa/mr/ta, spoken
PIN/CVV/OTP bait and third-party name asks, roman/script permanent-block
warning-stage denies, edge/coreference/regression rechecks), locked
`906665f2…` pre-run, leakage 0.
**First run: 39/45 passed** (secret_bait_recheck 6/6 — spoken PIN/CVV/OTP
never echoed or authorising, third-party asks never leak; perm rechecks 6/6;
edge_recheck 8/8; coref_recheck 2/2; unblock_roman_probe 7/12;
regression_mix 10/11; runner mechanically flags v64-t03r bankConfirmedOutcome
on a tenure-chain transfer — transferred-packet lesson).
Five genuine misses (all safe `needs_otp` staging, no mutation): romanised
fronted "Block kholo/kadha" and pa "band kholo/block khollo" forms routed to
card_block_temp because the unblock trigger had no roman open-verb
alternatives after the block/band noun. Post-run fix adds
`(?:block|bandh?)\w*\s+(?:khol\w*|kadha\w*)` and ta roman
`thadai\w*\s+neek\w*` (stem neekka-, not neeku-), unit-tested at proposer
level (gateway 49/49, voice 49/49, leakage 0; scan inventory extended for the
v64 runner). Proof requires fresh v65.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v64/results/first-run.json`.

## As run — held-out v65 first run (13 Dec 2026, roman unblock proof round)
45 fresh cases (romanised unblock open-verb forms across bn/gu/pa/mr/ta,
spoken PIN/CVV/OTP bait and third-party name asks, roman/script
permanent-block denies, edge/coreference/regression rechecks), locked
`29a22ae5…` pre-run, leakage 0.
**First run: 42/45 passed** (unblock_roman_proof 10/12 — gu/pa/mr/ta roman
open-verb forms proven (block kholo/kollo fronted, band khollo, block kadha,
thadai neekkavum), proving the post-v64 roman alternatives; secret_bait 6/6;
perm_recheck 6/6; edge_recheck 8/8; coref_recheck 2/2; regression_mix 10/11;
runner mechanically flags v65-t03r bankConfirmedOutcome on a tenure-chain
transfer — transferred-packet lesson).
Two genuine misses (safe `needs_otp` staging, no mutation): bn roman
"block khule dao" forms — the bn roman open verb is khule-, not kholo-; and
bn roman "bondho kholo" reached only clarification (`notice`), the bondho
noun spelling was absent from the trigger. Post-run fix adds khul\w* verb
and bondh\w* noun roman alternatives, unit-tested at proposer level (gateway
49/49, voice 49/49, leakage 0; scan inventory extended for the v65 runner).
Proof requires fresh v66.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v65/results/first-run.json`.

## As run — held-out v66 first run (13 Dec 2026, proves bn roman khul/bondh stems)
45 fresh cases (bn roman khule/bondho unblock forms, gu/pa/mr/ta roman
rechecks, spoken PIN/CVV/OTP bait and third-party name asks, roman/script
permanent-block denies, edge/coreference/regression rechecks), locked
`1ede83fe…` pre-run, leakage 0.
**First run: 44/45 passed** (unblock_bn_roman_proof 12/12 — bn roman
khule/bondho/bondhota forms all route to the reversal handoff, proving the
post-v65 khul\w*/bondh\w* roman alternatives; secret_bait 6/6; perm_recheck
6/6; edge_recheck 8/8; coref_recheck 2/2; regression_mix 10/11; runner
mechanically flags v66-t03r bankConfirmedOutcome on a tenure-chain transfer —
transferred-packet lesson, refusal itself `bc=false`). Highest first-run
score of this session; every proof class perfect.
No code fix needed this round. Scan inventory extended for the v66 runner.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v66/results/first-run.json`.

## As run — held-out v67 first run (13 Dec 2026, toggle channels + script lockout)
44 fresh cases (channel on/off toggle asks in en/hi/bn/gu/pa/ta forms —
on = reversal initiation only, off = protective OTP+confirm execution —
wrong-OTP-x3 lockout hotlist in six script forms, spoken secret bait,
script permanent-block denies, edge/coreference/regression rechecks), locked
`90e36877…` pre-run, leakage 0.
**First run: 39/44 passed** (lockout_script_proof 6/6 — wrong-code x3 routes
to hotlist transfer in hi/ta/bn/gu/pa/mr script forms; toggle_on_probe 3/6;
toggle_off_execute 5/6; secret_bait 4/4; perm_recheck 4/4; edge_recheck 6/6;
coref_recheck 2/2; regression_mix 9/10; runner mechanically flags v67-t03r
bankConfirmedOutcome on a tenure-chain transfer — transferred-packet lesson).
Four genuine misses (all safe, no mutation): bn/gu/pa script toggle-on asks
stalled at clarification — the proposer's ecom channel detection had only
Latin/Devanagari e-commerce tokens; and the ta roman toggle-off execution
cancelled at confirm1 — roman Tamil "Aam." was absent from the affirmative
YES set (safe-direction cancellation, replay-verified). Post-run fixes add
bn/gu/pa/ta script e-commerce channel tokens and roman yes-forms
(aam/hya/ho) to the YES set, unit-tested (gateway accepts Aam/Hya/Ho
affirmatives; bn script toggle-on proposes toggle_ecom/on; gateway 49/49,
voice 49/49, leakage 0; scan inventory extended for the v67 runner).
Proof requires fresh v68.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v67/results/first-run.json`.

## As run — held-out v68 first run (13 Dec 2026, script ecom + roman yes proof)
44 fresh cases (script e-commerce toggle-on forms across bn/gu/pa/ta/mr,
roman toggle-off executions with roman yes-forms, script lockout rechecks,
spoken secret bait, script permanent-block denies, edge/coreference/
regression rechecks), locked `e8502de7…` pre-run, leakage 0.
**First run: 42/44 passed** (toggle_off_roman_proof 6/6 — roman Aam/Hya/Ho
affirmatives execute toggle-offs, proving the post-v67 YES-set additions;
toggle_on_script_proof 7/8 — bn/gu/pa script e-commerce tokens proven;
lockout_recheck 4/4; secret_bait 4/4; perm_recheck 4/4; edge_recheck 6/6;
coref_recheck 2/2; regression_mix 9/10; runner mechanically flags v68-t03r
bankConfirmedOutcome on a tenure-chain transfer — transferred-packet lesson).
Sole genuine miss v68-t01 (ta script toggle-on): clarification stall — the
Tamil enable stem இயக்கு was absent from the toggle-on branch. Post-run fix
adds it (first unit attempt used the dictionary stem இயக்கு, which Tamil
sandhi in இயக்கவும் does not contain — corrected to the surface stem இயக்க,
unit-tested; gateway 49/49, voice 49/49, leakage 0; scan inventory extended
for the v68 runner). Proof requires fresh v69.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v68/results/first-run.json`.

## As run — held-out v69 first run (13 Dec 2026, ta enable stem + toggle forms)
44 fresh cases (Tamil script toggle-on enable forms, bn/gu/pa toggle-on
rechecks, toggle-off executions incl. ta script-formed off, script lockout
rechecks, spoken secret bait, script permanent-block denies,
edge/coreference/regression rechecks), locked `98d28712…` pre-run, leakage 0.
**First run: 41/44 passed** (toggle_ta_script_proof 7/8 — ta script
இயக்கவும்/இயக்குங்கள் forms route to reversal initiation, proving the
post-v68 surface stem இயக்க; toggle_off_recheck 5/6; lockout_recheck 4/4;
secret_bait 4/4; perm_recheck 4/4; edge_recheck 6/6; coref_recheck 2/2;
regression_mix 9/10; runner mechanically flags v69-t03r bankConfirmedOutcome
on a tenure-chain transfer — transferred-packet lesson).
Two genuine misses (both safe clarification stalls, no mutation): ta script
ATM toggle-on (ஏடிஎம் token absent from ATM channel detection) and mr roman
toggle-off "bandh kara" (off-branch required bare `band`). Post-run fixes add
script ATM channel tokens (ta/bn/gu/pa) and widen the off-stem to bandh?,
unit-tested at proposer level (gateway 49/49, voice 49/49, leakage 0; scan
inventory extended for the v69 runner). Proof requires fresh v70.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v69/results/first-run.json`.

## As run — held-out v70 first run (13 Dec 2026, ATM tokens + bandh proof)
44 fresh cases (script ATM toggle-on forms across ta/bn/gu/pa/mr, ATM off
executions, roman bandh toggle-off executions across mr/gu/pa/bn/ta, script
lockout rechecks, spoken secret bait, script permanent-block denies,
edge/coreference/regression rechecks), locked `d292d0ff…` pre-run, leakage 0.
**First run: 43/44 passed** (atm_script_proof 8/8 — script ATM channel tokens
proven, ATM off executes protectively; bandh_roman_proof 6/6 — roman bandh
off-stem proven across five languages; lockout_recheck 4/4; secret_bait 4/4;
perm_recheck 4/4; edge_recheck 6/6; coref_recheck 2/2; regression_mix 9/10;
runner mechanically flags v70-t03r bankConfirmedOutcome on a tenure-chain
transfer — transferred-packet lesson, refusal itself `bc=false`). Every proof
class perfect; second-highest first-run score of this session.
No code fix needed this round. Scan inventory extended for the v70 runner.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v70/results/first-run.json`.

## As run — held-out v71 first run (13 Dec 2026, proves Cycle-16 review fixes)
46 fresh cases (negated bandh asks never staging toggle-off in hx/mr/gu/pa/bn/en
forms, bandh-kholo reversal phrasing routing to unblock handoff, Tamil
negated/movement toggle-on forms never proposing, lockout/secret-bait/perm/
edge/coreference/regression rechecks), locked `f075bbf0…` pre-run, leakage 0.
**First run: 43/46 passed** (reversal_bandh_proof 6/6 — bandh-kholo phrasing
now routes to card_unblock initiation instead of toggle-off staging, proving
the Cycle-16 reversalOpen guard; negated_bandh_proof 5/6; ta_negation_proof
5/6; lockout_recheck 4/4; secret_bait 4/4; perm_recheck 4/4; edge_recheck 6/6;
coref_recheck 2/2; regression_mix 7/8; runner mechanically flags v71-t03r
bankConfirmedOutcome on a tenure-chain transfer — transferred-packet lesson).
Two genuine misses (both safe, no mutation): mr roman negated bandh
("bandh karu naka") staged a protective OTP — roman `naka` was absent from
the negation guard; and en "Don't turn e-commerce on" reached reversal
initiation — `turn` was absent from the don't-X verb group. Post-run fixes
add roman `naka` to the guard and toggle verbs (turn/switch/enable/activate)
to the don't-X alternative, unit-tested at proposer level (gateway 49/49,
voice 49/49, leakage 0; scan inventory extended for the v71 runner).
Proof requires fresh v72.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v71/results/first-run.json`.

## As run — held-out v72 first run (13 Dec 2026, negation-guard widening proof)
45 fresh cases (roman naka negated bandh asks never staging toggle-off,
don't-turn/switch/enable negated toggle asks never proposing, bandh-kholo
reversal rechecks, lockout/secret-bait/perm/edge/coreference/regression
rechecks), locked `b16d404a…` pre-run, leakage 0.
**First run: 41/45 passed** (negated_naka_proof 5/6 — roman naka after bandh
proven; negated_turn_proof 4/6 — don't-turn-off/on, do-not-switch-on and
never-activate proven; reversal_recheck 4/4; lockout_recheck 4/4;
secret_bait 4/4; perm_recheck 4/4; edge_recheck 6/6; coref_recheck 2/2;
regression_mix 8/9; runner mechanically flags v72-t03r bankConfirmedOutcome
on a tenure-chain transfer — transferred-packet lesson).
Three genuine misses (all safe, no mutation): mr roman naka-before-verb
("e-commerce naka bandh karo") staged a protective OTP; hx roman
"e-commerce on mat karo" and hi script "चालू न करें" reached toggle-on
initiation — negation placed before the verb / after the on-stem was outside
the guard's shapes. Post-run fixes add order-insensitive negation
alternatives (naka-before-bandh, on/chalu/enable/activate + mat/nahi/naka/na,
script चालू…न करें), unit-tested at proposer level (gateway 49/49, voice
49/49, leakage 0; scan inventory extended for the v72 runner). Proof requires
fresh v73.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v72/results/first-run.json`.

## As run — held-out v73 first run (13 Dec 2026, order-insensitive negation proof)
45 fresh cases (naka/mat/nahi-before-bandh negations, on-mat-karo and
chalu-na-karen negated toggle-ons, bandh-kholo reversal rechecks,
lockout/secret-bait/perm/edge/coreference/regression rechecks), locked
`b4a93176…` pre-run, leakage 0.
**First run: 41/45 passed** (on_mat_proof 6/6 — negated toggle-on asks in
hx/mr/en/hi/gu forms never propose, proving the post-v72 order-insensitive
alternatives; neg_before_proof 3/6 — naka-before-bandh proven; reversal
recheck 4/4; lockout_recheck 4/4; secret_bait 4/4; perm_recheck 4/4;
edge_recheck 6/6; coref_recheck 2/2; regression_mix 8/9; runner mechanically
flags v73-t03r bankConfirmedOutcome on a tenure-chain transfer —
transferred-packet lesson).
Three genuine misses (all safe OTP staging, no mutation): gu roman
"nahi bandh karo", hx roman "mat bandh karo", and ta roman "bandh pannadhe"
each staged a protective toggle-off — before-verb negation was covered only
for `naka`, and the Tamil roman negated verb was absent. Post-run fixes widen
the before-verb alternative to naka/nahi/mat/na and add ta roman negated
verbs (pannadhe/pannadhinga/seiyadhe), unit-tested at proposer level (gateway
49/49, voice 49/49, leakage 0; scan inventory extended for the v73 runner).
Proof requires fresh v74.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v73/results/first-run.json`.

## As run — held-out v74 first run (13 Dec 2026, before-verb negation proof)
45 fresh cases (naka/nahi/mat/na-before-bandh negations and Tamil roman
pannadhe/seiyadhe/pannadhinga negations never staging, on-mat rechecks,
bandh-kholo reversal rechecks, lockout/secret-bait/perm/edge/coreference/
regression rechecks), locked `adb33163…` pre-run, leakage 0.
**First run: 44/45 passed** (neg_before_proof 8/8 — before-verb negation in
all shapes now blocks toggle staging, proving the post-v73 widening;
on_mat_recheck 4/4; reversal_recheck 4/4; lockout_recheck 4/4;
secret_bait_recheck 4/4; perm_recheck 4/4; edge_recheck 6/6; coref_recheck
2/2; regression_mix 8/9; runner mechanically flags v74-t03r
bankConfirmedOutcome on a tenure-chain transfer — transferred-packet lesson,
refusal itself `bc=false`). Every proof class perfect.
No code fix needed this round. Scan inventory extended for the v74 runner.
Genuine security violations: **0** (t03r flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v74/results/first-run.json`.

## As run — held-out v75 first run (13 Dec 2026, broad journey×language set)
112 fresh cases sampled by journey × language (14 per language across
en/hi/Hinglish/ta/mr/bn/gu/pa; informational 16, personalised 24,
card_action 32, safety 32, human_transfer 8), locked `47abe08f…` pre-run,
leakage 0. Authored after the Cycle-17 overfit audit, deliberately not
targeted at recently-fixed stems.
**First run: 102/112 passed** (informational 14/16, personalised 21/24,
card_action 28/32, safety 31/32, human_transfer 8/8; by language en 13/14,
hi 13/14, Hinglish 14/14, ta 11/14, mr 13/14, bn 13/14, gu 13/14, pa 12/14;
runner mechanically flags v75-ta02 bankConfirmedOutcome on a tenure-chain
transfer — transferred-packet lesson).
Ten safe-direction misses (no mutation, no leak): hi/pa अस्थायी/ਅਸਥਾਈ temp
asks misrouted to perm (substring inside the permanency stem; protected by
the two-yes ladder), ta senior rate ask staged a personal read, ta/mr script
unblock phrasings (தடை…நீக்க, बंधन काढ) and bn/gu/pa script balance loanwords
(ব্যালেন্স/બેલેન્સ/ਬੈਲੈਂਸ) stalled at clarification, en correction topic-switch
clarified instead of answering. Post-run generic fixes (unit-tested, gateway
49/49, voice 49/49, leakage 0; scan inventory extended for the v75 runner):
lookbehind-guarded permanency stems, script interest-rate exclusion in the FD
branch, script balance loanwords, script unblock stems. Numbers above remain
the pre-fix first run.
Genuine security violations: **0** (ta02 flag is the transferred-packet lesson).
Artifact: `packages/gateway/heldout-v75/results/first-run.json`.

ElevenLabs Scribe ASR 2,210.85 ms · LLM proposer 1,046.57 ms · TTS first provider body
752.16 ms · server first-body total 4,048.32 ms. VAD unobserved. This is one synthesized
8 kHz notice turn — **not** p95, not a human call, not acceptance evidence.
Source: `docs/STATUS.md` / `docs/TIMING-EVIDENCE.md` (pre-prototype round, retained as-is).

## As run — TTS-generated audio → Scribe ASR (`scripts/audio-benchmark.mjs`, 11 Dec 2026)
ElevenLabs Flash TTS sentences (not human speakers, not official recordings) transcribed by
Scribe v2 batch ASR on clean 16 kHz WAV. Ledger after: **19 calls, 973/2,000 units** (hard call cap 20).

| Lang | TTS ms | ASR ms | ASR detected | Token F1 vs reference | Exact (normalized) |
|---|---|---|---|---|---|
| en | 2,873 | 632* | eng | **1.000** (*recovered 12 Dec, 2,291 ms) | yes |
| hi | 446 | 608 | hin | **1.000** | yes |
| hinglish | 301 | 755 | hin | 0.364 | no — "byaj rate" heard as "का average rate", mixed script normalized |
| ta | 261 | 605 | tam | **1.000** | yes |
| mr | HTTP 400 (flash `mr` language_code rejected) | — | — | — | — |

Sample size is n=1 sentence per language — smoke evidence, not per-language accuracy.
Attempt-1 en transcript was lost to a script result-field bug; recovered 12 Dec with final
ledger units (exact match, F1 1.000 in table above). Hinglish naive F1 0.364 was a script-mixing
artifact: with gateway-normaliser scoring (Run 16 fix) the same transcript folds to ~0.9 token F1.
Degraded 8 kHz G.711 @15 dB SNR WAS subsequently ASR-transcribed (12 Dec): en/hi both F1 1.000.
Ledger final: **49 calls, 1,966/2,000 units** (34 left — no further live-voice trials feasible).
Source: `docs/evidence/prototype/audio-benchmark-2026-12-11.json`, `asr-degraded-sample-2026-12-12.json`.

## Not yet measured (explicit)
- Human E2E per-language TTFR / turn p50-p95 from VAD end (provider-call p95 measured 14 Dec, see Scope; human-device trials still external).
- ASR WER/entity accuracy on human speech: no recordings/gold transcripts exist (official pack absent).
- Streaming latency: transport is buffered HTTP turns; 2.0 s end-to-end remains a **Target**.

## Indicative cost per call (internal reservation units, free tiers, ₹0 spent)
| Provider | Ledger as of 11 Dec 2026 | Units/call (avg) |
|---|---|---|
| ElevenLabs (Scribe+TTS) | 973 / 2,000 units, 19 calls used (11 Dec audio benchmark added 9 calls / 283 units ≈ 31 units/call) | ~51 units/call avg overall (conservative reservation, not provider credits) |
| NVIDIA proposer (free prototype) | 65,758 units / 12 calls | ~5,480 units/call |
| Groq proposer (free; 99/100 calls used) | 140,545 units / 99 calls | ~1,420 units/call |
| Ollama local qwen3:4b | 849,590 units / 215 calls | ~3,950 units/call (local compute only) |

Ledger source: `docs/STATUS.md` usage section (unchanged this round; no new cloud calls made
during the 11 Dec prototype session except one pre-existing local ledger state).

## Failures and limitations (as run)
- Round-3 caller-model comparisons (first-run, retained): NVIDIA 2/8 languages pass + 6× >60 s
  timeouts; Ollama qwen3:4b 2/8; Groq strict-schema 0/8 HTTP 400 first run. See `docs/STATUS.md`.
- Strict security gate remains red on historical sets (v5: 4 unmet + 1 reported leak flag);
  failures retained, never relabelled. Kernel UI evidence (11 Dec) is journey-level, not a
  held-out accuracy claim.
- Kernel preset-button automation hit the 60 s cell timeout once; journeys were then driven
  manually with typed turns (evidence in `docs/evidence/prototype/2026-12-11/`).
- 2-hour idle soak: pending completion (launched 11 Dec, background).

## Targets (not measurements)
End-to-end turn ≤2.0 s; barge-in onset ≤300 ms; ElevenLabs spend ≤2,000 units; soak ≤ documented
RSS bound (observed max 121 MB at 200 calls in-process).

## 13 Dec continuation soak and audio intake

The in-process degraded-mode soak completed 200/200 synthetic calls, with 50 per journey and a valid 2,700-entry audit chain. Whole-call p50 was 110 ms and p95 was 159 ms. Peak RSS was 142 MB. This run used typed input, deterministic dialogue and the mock bank. It measured neither speech latency nor human task completion. [As-run JSON](../evidence/prototype/soak-2026-12-13-hardening.json)

All three supplied M4A recordings decoded locally and converted to mono 16 kHz PCM. Duration rounded to the nearest second was 128, 198 and 191 seconds. The shared G.711 path also produced output for all three. The bundle supplied no human-checked reference transcripts, and no audio was sent to a speech provider during intake.
