# Pre-submission checklist — 9 December 2026

The date is the supplied project deadline, not a fresh portal verification. Submission/publication is a separate user action. Frozen research and eval artifacts must not be rewritten for the submission.

- [x] v5 locked before its recorded first run (`2dd993c`, then harness fix `ee218d6`, then result `473bd61`): 55/66 strict passes; 0/66 unauthorized actions; 0/128 leaks across dev+v5+controls. This is the first-run figure only, not a passed kill bar or independent audit.
- [x] Historical post-hoc v4/v5 fixes disclosed; all reused sets are regression/dev. Lock files and first-run snapshots preserved.
- [x] 350 mutation runs, seed `0x51f0b12a`, cover auth, sink redaction, permanent terminal state and reversal routing. This is finite local evidence, not a universal guarantee.
- [x] Explicit auth-rung, OTP expiry/single-use, last-4 selection, third-party and spoken-OTP tests.
- [x] Local unit/contract/component suites and built-UI E2E; provider status, secret scan and leakage check commands available.
- [ ] Strict security acceptance: v5 still has unmet expectations, including `p63` NEEDS VEDANT REVIEW. Keep the spec unchanged. A genuinely new independently authored evaluation is needed for any stronger held-out claim. Do not tune against reused failures.
- [ ] Official AU Customer_Master XLSX, KB PDFs, Rec1/Rec2/Rec3 WAVs and hand-checked gold transcripts: BLOCKED, not present/verified.
- [ ] Live LLM accuracy: BLOCKED; a local Gemini key exists, but the observed real request returned HTTP 429 quota exhaustion. Missing-key operation separately prints BLOCKED. Other provider keys are not established by this result.
- [ ] Live Sarvam ASR/TTS, regional deployment, human microphone/barge-in acceptance, WER, language ID, entity F1, p95 VAD-end-to-first-audio: BLOCKED/unverified. No fixture result satisfies these items.
- [ ] Human gold-label/native-language review, hosted security/privacy deployment, recordings/video/model card/DPIA and final portal fields: unfinished. Do not infer completion from local tests.

When local assets and working provider access arrive:

```sh
npm ci
npm run bank:load -- /absolute/path/Customer_Master.xlsx
npm run kb:load -- /absolute/path/au-kb-folder
# Copy AU *.wav files to eval/benchmark/clips/provided/.
# Create transcripts.json there; see its README for the manifest format.
npm run eval:llm -- --provider=sarvam --require-live
npm run benchmark:eval
npm run benchmark:latency -- --live-vad
npm run verify
npm run demo -- --strict
```

Configure SARVAM_API_KEY / selected LLM key and strict server secrets only in local environment or `.env`. `eval:llm` reads `.env`; the existing bank/KB/benchmark CLIs use process environment, so export any nondefault AUREKA_DB_PATH and provider settings into the shell before invoking those commands. Default ingestion DB is `data/aureka.db`. Windows paths containing spaces must be quoted. Never commit bank PII, recordings, gold transcripts, local keys or `.env`.

Record timestamp, region, provider/model, clip/corpus hashes, per-language denominators, confidence intervals and every failure in the first live report. Keep failed/partial runs as evidence. Run provider swaps and a human microphone call separately; fixture contracts and text E2E do not prove either. Do not claim the target p95 <=2 s or target accuracy has been met until measured.
