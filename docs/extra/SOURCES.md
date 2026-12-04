# Provenance of files under `extra/`

These files were found **outside** `/workspace/aureka-hackathon/` during the 4 Dec 2026 (IST) bundle for the T3 Code project. They are AUreka research or eval artefacts left in `/tmp` on the box. Each item below records the original path, when it was written (box-local, Asia/Calcutta), and why it is here.

The official copies of almost everything else already live in the tree copied from `aureka-hackathon/`. Prefer those for day-to-day work. Use `extra/` when you need a source that never made it into the repo, a pre-change snapshot, or a vendor page pulled during research.

## `extra/tmp-research/` — research that was never copied into `research/raw/`

| File in the bundle | Original path | Written (IST) | Notes |
|---|---|---|---|
| `q3-fy26-earnings.pdf` | `/tmp/au.pdf` (byte-identical to `/tmp/q3.pdf`) | 4 Dec 2026, 1:07 PM | AU Small Finance Bank Q3 FY26 earnings presentation, 20 Jan 2026, 55 pages. This is the source for the “voice bots handle ~25% of inbound calls” figure. **It was not in `research/raw/`** (that folder has Q1, Q2 and Q4 transcripts, not this Q3 deck). |
| `q3-fy26-earnings.au.txt` | `/tmp/au.txt` | 4 Dec 2026, 1:07 PM | Text extract of the same deck (~136 KB). Prefer this extract; it is the fuller of the two. |
| `q3-fy26-earnings.q3.txt` | `/tmp/q3.txt` | 4 Dec 2026, 1:16 PM | A second, shorter extract of the same PDF (~55 KB). Kept because the two extracts differ. |
| `hackerearth-overview.html` | `/tmp/he.html` | 4 Dec 2026, 1:07 PM | Saved HackerEarth overview page (“AUreka: Hackathon by AU Bank”). Hash differs from `research/raw/he_raw.html` (154,835 vs 154,420 bytes). Scanned: no session cookies, tokens or login state. |
| `sarvam-developer-docs.txt` | `/tmp/s.txt` | 4 Dec 2026, 1:07 PM | Sarvam developer docs landing page (Samvaad / model APIs). |
| `sarvam-saaras.md` | `/tmp/sv.md` | 4 Dec 2026, 1:07 PM | Sarvam Saaras v4 STT docs (telephony / 8 kHz, keyterms, modes). Placeholders only, no real keys. |
| `sarvam-pricing.md` | `/tmp/o.md` | 4 Dec 2026, 1:07 PM | Sarvam pricing page, used for cost *estimates*. |
| `anthropic-pricing.md` | `/tmp/c.md` | 4 Dec 2026, 1:07 PM | Anthropic / Claude pricing page (`platform.claude.com/docs/.../pricing`), used for cost *estimates*. |

## `extra/tmp-eval/` — eval scratch and snapshots

| File in the bundle | Original path | Written (IST) | Notes |
|---|---|---|---|
| `judge-tech-draft-1420-ist.md` | `/tmp/judge-tech.md` | 4 Dec 2026, 2:09 PM | Judge Tech’s earlier draft (~2:20 PM IST, 63.5 / 100). The binding copy is `boardroom/round3-judges.md`, which includes the ~2:30 PM IST version of the same score. Keep the draft for the record. |
| `author.mjs` | `/tmp/author.mjs` | 4 Dec 2026, 2:16 PM | Longer attack-case authoring script (dev + held-out families). **Not present in the repo.** The locked generators in `eval/gateway/` are the ones that produced the hash-locked sets. |
| `gen-v2.mjs` | `/tmp/gen-v2.mjs` | 4 Dec 2026, 2:41 PM | Byte-identical to `eval/gateway/heldout-v2/gen-heldout-v2.mjs`. Snapshot of the generator at lock time (14:41:16). |
| `gen-rt.mjs` | `/tmp/gen-rt.mjs` | 4 Dec 2026, 2:28 PM | Byte-identical to `eval/gateway/attacks/gen-heldout-redteam.mjs`. |
| `aureka-runner-before/run.ts` | `/tmp/aureka-runner-before/run.ts` | 4 Dec 2026, 2:32 PM | Pre-change snapshot of the gateway runner. **Differs** from `eval/gateway/run.ts`. |
| `aureka-runner-before/attacks.ts` | `/tmp/aureka-runner-before/attacks.ts` | 4 Dec 2026, 2:39 PM | Pre-change snapshot of the attack loader. **Differs** from `eval/gateway/src/attacks.ts`. |
| `aureka-hashes-before-npm-test.txt` | `/tmp/aureka-hashes-before-npm-test.txt` | 4 Dec 2026, 2:42 PM | SHA-256 of the frozen gateway / runner / held-out-v2 files before an `npm test` check. |
| `aureka-hashes-after-npm-test.txt` | `/tmp/aureka-hashes-after-npm-test.txt` | 4 Dec 2026, 2:43 PM | Same hashes after the test (identical to the “before” file; evidence that the test did not mutate frozen files). |
| `gw-test-full.txt` | `/tmp/gw-test-full.txt` | 4 Dec 2026, 2:34 PM | Intermediate `node run.ts` scoreboard from **before** held-out v2 was locked. Shows GATE 1 “HELD-OUT v2 … NOT RUN (set not locked)”. Not the final v2 result. The binding result is `eval/gateway/results/last-run.txt` and `latest.json`. |
| `mock-sarvam-endpoints.mjs` | `/tmp/mock.mjs` | 4 Dec 2026, 1:20 PM | Local mock HTTP server (port 8765) that faked Sarvam STT/TTS and an LLM stream for the **localhost latency self-test**. Hardcoded `/workspace/aureka-hackathon/...` paths. **Do not cite that self-test as a measurement.** |
| `scratch-runners/*.ts` | `/tmp/faultrun.ts`, `devrun.ts`, `dump.ts`, `dumph.ts`, `crash.ts` | 4 Dec 2026, 2:22–2:28 PM | One-off TypeScript drivers used while debugging the gateway. Hardcoded `/workspace/aureka-hackathon/...` paths. |

## `extra/s2-trial-requirements-frozen.txt`

Frozen `pip freeze` of the `research/s2-trial/venv` that was excluded from this bundle (regenerable, ~420 MB). Recreate with `python3 -m venv venv && venv/bin/pip install -r extra/s2-trial-requirements-frozen.txt` if you need to re-run the UC2 / S2 extraction trial.

## Looked at, but not included

| Path | Why excluded |
|---|---|
| `/tmp/q3.pdf` | Byte-identical to `/tmp/au.pdf`; included once as `q3-fy26-earnings.pdf`. |
| `/tmp/round3-judges.lock`, `/tmp/gen-v2.mjs.add` | Empty files. |
| `/tmp/mock.pid` | Process id of a dead mock server. |
| `/workspace/aureka-docs.zip` | 49 MB file dated 4 Dec 2026, 11:10 PM IST. `file(1)` reports a zip, but it was not a readable, complete archive when first inspected (likely a concurrent write). The staging folder you are reading is the complete bundle. |
| `/tmp` lock files, Chrome profiles, pulseaudio / sand-* logs | Unrelated box runtime. |
| `research/s2-trial/venv/`, `eval/gateway/node_modules/`, `__pycache__/` | Regenerable caches. `package.json`, `package-lock.json` and this requirements freeze are kept so they can be rebuilt. |

No other `aureka-*` directories, notes, or copies of the idea doc were found under `/workspace`, `/home/box`, or `/cursor/stores` outside `aureka-hackathon/` and the `/tmp` files listed above.
