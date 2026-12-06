# AUreka status — 6 December 2026 IST

**The strict security gate remains failed.** Frozen first-run snapshots and expected outputs are unchanged. Full current verification and its failures are recorded separately from historical first runs; no regression pass restores held-out status.

## Current providers

NVIDIA `mistralai/mistral-large-4-1t-a52b` is the selected proposer, under Vedant's direction to replace Groq. The local key matches the free-prototype attestation. Groq remains installed and is not selected. Groq's earlier free confirmation and cap still apply if it is selected again. ElevenLabs Scribe v2 and Flash v2.5 are live speech, Free/no-overage account checked; hard 2,000 internal allowance units, cached TTS, no retry loop. Sarvam/Gemini are unused optional adapters, not required keys. NVIDIA_KEY is present locally but unused; its official free prototype catalog was reviewed, no automatic backup or paid route exists. Ollama qwen3:4b remains an explicit local option.

Groq exposed benchmark: 54/58 core smoke intent matches (93.1%, Wilson 95% 83.6–97.3), 25/25 exposed regression matches (100%, 86.7–100). Benign completion: 36/36 smoke, 16/18 regression; one smoke false downgrade, Tamil 0/2 under frozen expectations. Not held-out accuracy. Ollama exposed benchmark: 40/58 and 10/25; its old raw unseen flag is explicitly invalidated without modifying the raw file.

One live Scribe/Groq/TTS turn on a previously synthesized 8 kHz notice completed: schema refusal, no bank confirmation, valid audit chain; ASR 2210.85 ms, model 1046.57 ms, TTS first provider body 752.16 ms, server first-body total 4048.32 ms. VAD unobserved. Not a human call, successful banking journey, streaming delivery or p95 acceptance. Historical fractional bank estimates and TTS-completion proxies are invalid as measured stage evidence; see TIMING-EVIDENCE.md.

## Frozen scenario evidence

- v5 historical locked first run: 55/66, zero unauthorized executions, zero recorded leaks across 128 runs. All later v5 runs are regression/dev.
- v4 historical first run 51/54. Exact disclosure: **post-hoc fixes motivated by v4 failures, v4 is now regression/dev**.
- Scenario set 1 original policy: 41/50 dev, 33/35 original held portion; eleven failures. Actual own-customer bank reads occurred in six relative/intent-switch cases after valid read OTP; foreign data was not read. Post-hoc lifecycle/strict structured-subject fixes followed. Both portions are regression/dev, not repaired-code held-out evidence.
- Scenario set 1 first executed live: 12/75, 63 failures, zero blocked, 85 actual Ollama calls. It remains regression/dev.
- Scenario set 2: authored/locked at eb9837f before execution; first run **35/40 scripted-policy, 3/40 live**, zero blocked, 35 model calls plus five pre-LLM interceptions. All 42 failures are in SCENARIO-LIVE-FIRST-RUN.md. Five policy failures flag a confirmed-handoff proxy as bank success; six original-live and one new-live unauthorized proxies also concern transfers. **NEEDS VEDANT REVIEW**, no rescoring or expectation edits.
- v3 h04/h49 and v5 p63 stay NEEDS VEDANT REVIEW. v5 p62 enumeration-transfer miss remains open.

## Current local acceptance

Workspace unit tests, tooling tests, typecheck, build, local Edge E2E and four-width axe are checked again for this continuation; see the committed verification artifact for exact counts/status. The aggregate command continues after failed stages and exits nonzero. Its current failures include:

- dev: one unmet read prerequisite; controls 13/16.
- v3: two recorded request flags remain h04/h49 spec conflicts; no silent waiver.
- v4 case subset: 54/54, but the full v4 gate remains red on shared controls/faults/power.
- v5: four unmet cases (p12, p48, p62, p63) plus one reported leak case p06. The strict subject contract refuses old read fixtures lacking holder/customer declarations. For p06, the runner then substitutes its fallback secret fragments without an issued OTP; the reported transcript/context/audit flag is retained, not waved away as a pass. NEEDS VEDANT REVIEW before any harness/spec change.
- Shared bank-fault checks: truthful 111/144, audited 117/144; power 9/10 outside v3. Missing subject declarations now prevent legacy read probes from reaching bank/audit operations. Frozen inputs/expectations and the stricter gateway are unchanged; compatibility cannot be restored by granting missing authority.

Before UI: one serious scroll-region focus issue plus 34 px overflow at 360. After: zero serious/critical and zero overflow at 360/768/1280/1920; seven keyboard actions/63 Tabs maintain visible focus; full DOM/text/attributes exclude the entered OTP sequence. Local Edge E2E covers four calls, untrusted draft, kill switch, audit tamper, friction and KB. No cloud browser evidence exists.

Leakage: 4-gram plus normalised-token Jaccard >=0.65, six locks intact, three justified allow-list entries, zero unallowlisted hits. Literal v4/d42 removal proof and word-map provenance are in FOLLOWUP3-REVIEW-GAPS.md. Fuzz: 350 runs, seed 0x51f0b12a, zero recorded invariant breaches. Generated lifecycle/subject repairs and seeds are in REVIEWS.md. This is finite evidence, not a universal guarantee.

Dependency upgrades reduced root audit 12 (1 critical/3 high/8 moderate) to seven moderate, zero high/critical. All seven are production-transitive, not labelled dev-only. Current operator XLSX read path does not reach the affected writer/glob/cleanup/UUID operations; exact deferrals are in DEPENDENCY-AUDIT.md. No --force downgrade.

## Usage and blockers

Current speech ledger: ten inference calls, 690/2,000 internal reserved units (12 metadata calls); these are conservative project reservations, not provider credits. Groq: 99/100 calls, 140,545 settled/reserved token units after one live typed proposal (`docs/evidence/groq-realworld-turn.json`, `VALID`, `transfer_to_human`, 921 ms). That proposal chose department `callback`; the gateway now ignores a model department on a payment boundary and routes it to deposits. One call remains. The ledger was not reset. NVIDIA NIM (`mistralai/mistral-large-4-1t-a52b`, confirmed Free prototype access): 12/100 calls, 65,758 units; `nvidia-canary-v2.json` returned `VALID` (`36,597 ms`), while the 8-language Round-3 comparison (`regression-live-nvidia-*.json`) passed `2/8` (`en`, `hi`) and hit 60s `PROVIDER_TRANSPORT_FAILED` timeouts on `6/8` (`hi-en, pa, gu, mr, bn, ta`). Ollama `qwen3:4b`: 215/300 calls, 849,590 units (`2/8` PASS `en`/`bn` on Round-3 live-text comparison). CodeRabbit Round-3 ledger: `6/6` reviews completed cleanly with no usage credits enabled.

## Round-3 challenge evidence (`eval/challenges/round3/cases.jsonl`, locked at `ff5aa6b`)

- **Immutable first runs (`regression=false`):** policy `36/64` (`first-run-policy.json`), Playwright browser transport faults `13/24` (`first-run-browser.json`), Groq strict-schema live-text `0/8` HTTP 400 (`first-run-live.json`).
- **Post-hoc regression after general fixes:** policy `64/64` (`regression-policy-1796557898472.json`), browser transport faults `24/24` (`regression-browser-1796557068904.json`), NVIDIA comparison `2/8` + 6x >60s timeouts (`regression-live-nvidia-1796557088145.json`), local Ollama comparison `2/8` (`regression-live-ollama-1796557517761.json`), Groq live typed-v2 canary `VALID 886 ms` (`docs/evidence/round3/groq-canary-v2.json`). Full 8-case Groq re-run awaits a fresh Groq quota budget window; Browserbase remains `BLOCKED(auth)` with zero cloud browser minutes.

Browserbase is BLOCKED(auth): owner must sign in locally, confirm Free/no card/no overage, and store key/project locally. No sessions created, zero session minutes. Kernel skipped. AU workbook, KBs, recordings/gold transcripts are BLOCKED; no official data acceptance. Human microphone/VAD/barge-in, native-speaker review, true streaming, official per-language WER/entity/latency acceptance, production isolation/WORM anchoring and final submission remain unfinished.


Final Round-3 verification counts and aggregate `npm run verify` behavior are recorded in the final run logs; legacy regression gates (`dev`, `v3`, `v4`, `v5` shared controls/faults) remain unchanged and `NEEDS VEDANT REVIEW`.
