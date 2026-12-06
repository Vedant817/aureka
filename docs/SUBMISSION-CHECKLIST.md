# Pre-submission checklist — 9 December 2026

The supplied deadline is 9 December; portal submission/publication remains a separate owner action. Research, locked inputs, first-run outputs and expected results stay unchanged.

- [x] v5 first run preserved: 55/66, zero unauthorized executions and zero recorded leaks across 128 runs. Post-hoc reuse labelled regression/dev.
- [x] Scenario set 1 lock/run/eleven-failure analysis, language-agnostic authority/subject repair boundary, new set 2 locked before its one run. Set 2: 35/40 policy, 3/40 live; every failure retained.
- [x] 350 seeded mutations, explicit auth/OTP/ownership/terminal/reversal tests, 4-gram/Jaccard leakage checker and all six input locks.
- [x] UI before/after at four widths; zero serious/critical after, keyboard and no entered OTP digits in DOM checks; local Edge E2E.
- [x] Groq real text benchmark and ElevenLabs TTS/Scribe live synthetic smoke, persistent Free-only caps and ledgers. No paid accounts or automated fallback.
- [x] Targeted dependency upgrades; zero critical/high, seven moderate with documented production reachability/deferral.
- [ ] Strict acceptance: aggregate verification remains red on legacy regression/control/fault/power checks and a reported secret-fragment case. Do not waive missing structured subject authority or edit expectations. See STATUS.md.
- [ ] NEEDS VEDANT REVIEW: v3 h04/h49, v5 p63, scenario channel-selector/transfer-confirmation proxies and legacy fixture compatibility. v5 p62 enumeration transfer remains an open miss, not a hidden pass.
- [ ] AU UC3 Customer_Master/transactions XLSX, approved four KB domains, recordings and hand-checked gold transcripts: BLOCKED, absent/unverified.
- [ ] Human mic/VAD/barge-in, native-language review, official-data WER/lang-ID/entity/latency, streaming speech, real human/PSTN transfer: unfinished; synthetic smoke is insufficient.
- [ ] Browserbase: BLOCKED(auth). Owner signs in locally, confirms Free/no card/no overage and stores API key/project locally. Zero sessions/minutes so far. Kernel skipped.
- [ ] Submission text, video, model card/DPIA and final portal fields require current evidence/owner review; do not copy superseded research claims.

Local setup (preserve any existing .env; never print keys):

```sh
npm ci
# Owner attestation only after checking Free/no paid billing:
npm run groq:confirm-free -- --free-no-paid-billing
npm run demo -- --check
npm run demo -- --strict
```

Use GROQ_API_KEY and ELEVENLABS_API_KEY in env, selected providers groq/elevenlabs, server secrets and the verified-free service list only after actual checks. Sarvam/Google keys are not required. No NVIDIA call is needed while Groq works. Current budget cannot fit another full Groq scenario suite; do not reset the ledger or raise caps to run it. The ready regression command is `npm run scenarios:live -- --regression --provider=groq`; preflight refuses insufficient call capacity before network activity.

When AU assets arrive:

```sh
npm run bank:load -- "/absolute/path/Customer_Master.xlsx"
npm run kb:load -- "/absolute/path/au-kb-folder"
# Put AU WAVs and transcripts.json in ignored eval/benchmark/clips/provided/.
# See that directory's README for the manifest schema.
npm run eval:llm -- --provider=groq --require-live --output-dir=data/new-groq-regression
npm run benchmark:eval
npm run benchmark:latency -- --live-vad
npm run verify
```

Windows and Linux/macOS use the same npm commands; quote paths with spaces. Bank/KB CLIs read process environment for nondefault DB paths; default is data/aureka.db. Record clip hashes, provider/model, location, timestamp IST, per-language denominators, confidence intervals and all failures. New model comparisons on exposed inputs are regression/dev, never new held-out evidence. Keep targets labelled targets.
