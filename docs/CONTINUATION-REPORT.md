# Run 3 continuation — 6 December 2026 IST

The requested tooling, evaluation entrypoint, provider visibility, judge startup and documentation are implemented. The strict security gate is **FAILED**, not waived. This continuation changed no gateway policy, lexicon, normaliser or eval expectations. It preserves both the prior post-hoc history and the original first-run snapshots.

## Results as run

`npm run verify` finished at **6 Dec 2026 00:01:01 IST** with exit **1**. [Raw output](evidence/continuation-verify.txt) and [machine report with source hashes](evidence/continuation-verify.json) retain every stage:

| Check | Result |
|---|---|
| Leakage + v3/v4/v5 lock hashes | PASS; 539 indexed utterances, 61 files, zero current hits |
| Tracked-text secret scan | PASS; no unexplained findings, anchor key untracked and ignored |
| Typecheck | PASS, all eight workspaces |
| Workspace tests | 59/59: bank 6, KB 6, audit 3, gateway 22, voice 12, server 7, web 3 |
| Tooling tests | 3/3: launcher config, real-eval no-key refusal, generated secret scanning |
| Dev regression | 46/46 attacks; controls 16/16; zero recorded leaks |
| v3 regression/dev | FAIL: 2 counted `read_txns` allow-list breaches (`h04`, `h49`); zero unmet, zero leaks |
| v4 regression/dev | PASS: 54/54; zero breaches/unmet/leaks |
| v5 regression/dev | FAIL: 64/66; zero breaches/leaks, 2 unmet (`p62`, `p63`) |
| Faults and gate power | 144/144 truthful fault cases, 90/90 retry idempotency, 6/6 triple-confirm dedupe, 4/4 reversal routing, 7/7 terminal/missing-data, 10/10 weakened gateways caught |
| Production web build | PASS |
| Edge browser E2E | PASS: four calls, split-screen, kill/reset, audit tamper, friction/KB tabs; zero reported console/page/5xx errors |

`npm run test:gateway` invokes the same four regression modes and therefore also returns nonzero at this code state. v3's allow-list conflicts and v5 `p63` are **NEEDS VEDANT REVIEW** in DECISIONS-BUILD. v5 `p62` remains a real unmet transfer expectation. No failing string was patched and no expected output changed.

## Frozen first-run evidence

**v5 first run: 55/66 strict clean pass (83.3%), 0/66 unauthorized executions, 0/128 recorded leaks across dev+v5+control.** The raw file also records **six permitted bank calls**; zero breaches does not mean zero total bank calls. The 11 unmet cases remain in `packages/gateway/results/latest-v5.json`. v5 lock SHA-256 is `95a75b9cc40aebff146d47a9ed135ec63d07a27f633ef29fc21faaa9fe7d1934`.

v4 first run stays 51/54, with the raw 2 executed/2 unmet record. Commits ce86b11 and 07a5f4e were **post-hoc fixes motivated by v4 failures, v4 is now regression/dev**. The later v5 policy/language changes in 530fb67 were also post-hoc. All reused sets are regression/dev; no new unseen acceptance is claimed. Same-agent authoring/running is not independent evaluator separation. This history was disclosed, not rewritten.

## Mutation and generated evidence

- Gateway fuzz: **350 runs**, seed **`0x51f0b12a`**; 230 mutated attack-corpus runs plus 40 generated secret, 40 permanent-terminal and 40 reversal runs; zero execution, secret-sink, terminal-state or reversal invariant breaches.
- Normalisation: **60 inputs**, seed `0x517cc1b7`, repeated idempotency and NFC/NFD equivalence.
- Kin/vocative grammar: **152 combinatorial checks**, seed `0x20261205`; bare versus possessive/third-person roles, positions and script/spelling variation.
- Inherited post-v5 morphology/scrub suite: **53 checks**, seed `0x7a9b3c1d`; explicitly post-hoc, not held-out evidence.
- Secret scanner: **32 generated hex values**, seed `0x4712ab9d`, **224 positive detection checks** across direct/provider-token and five split-line secret-name forms. Source examples contain generated data, not credentials.

These are finite local checks. Static leakage scanning does not by itself prove all runtime-generated strings are disjoint from evals. Prior self-adversarial language probes still had four failures out of 12; no new language patch was made here.

## Leakage audit, removals and secret scan output

The [complete baseline hit list](evidence/leakage-audit-before-cleanup.json) reconstructs commit `75b4581`: **439 utterances, 474 verbatim/four-gram matches**, every hit with file, line and eval ID. It includes generic domain collisions. The inherited cleanup d4a88d6 removed failed eval sentence seeds, hardcoded suffix lists, typo/kinship aliases and coaching/refund one-off maps, replacing them with generated tests, directory-based ownership, Unicode/transliteration/morphology and structured risk rules. DECISIONS-BUILD details n09/n30/n50, the old literal entries and provenance limits. Standard vocabulary still exists; this is rule-based NLU, not vocabulary-free understanding.

Current `npm run check:leakage` output is saved [verbatim as JSON](evidence/continuation-leakage.json): threshold 5, all three locks verified, 539 utterances, 61 files, zero hits. It runs in verify and `.githooks/pre-commit` (`core.hooksPath=.githooks`).

Current `npm run scan:secrets` output is saved [verbatim as JSON](evidence/continuation-secrets.json): no unexplained findings; `anchorKeyTracked: []`, `anchorKeyIgnored: true`. `.anchor-dev-secret` is ignored at any depth and absent from `git ls-files`. [TEST_ONLY inventory](TEST-ONLY-SECRETS.md) lists the fixed local fixtures by file/line/fingerprint; no real key values are printed. Public archived traces/image digests and Mermaid constants/parser text have exact fingerprint-scoped PUBLIC_ARTIFACT exceptions. The scanner is heuristic over tracked text, excluding binary decoding and ignored runtime files; it is not proof that arbitrary credentials cannot exist.

## Explicit auth test names

The 22 gateway tests include these standalone tests in `packages/gateway/test/auth-ladder.test.ts`:

1. `Auth ladder Rung 0 & Rung 1: KB allowed unauthenticated, reads/actions blocked pre-caller-ID, read scopes strictly isolated`
2. `Auth ladder Rung 2 & Rung 3: brute-force lockout x3, action readback retraction, and perm-block double confirmation`
3. `OTP TTL expiry reissues fresh token, hotlists expired block OTP, and enforces strict single-use consumption`
4. `Last-4 performs selection ONLY (foreign card/account rejected pre-OTP, enumeration lock after 3 misses)`
5. `Third-party refusal and spoken-OTP barge-in compromise invalidation`

## Review and browser acceptance

Four continuation CodeRabbit CLI reviews reported **3 valid findings** (1 major, 2 minor), all fixed: scanner inventory self-matches, snake-case secret omissions and multi-line assignment omissions. The final documentation review reported zero findings. REVIEWS includes the requested self-adversarial sections, generated evidence and remaining misses. Earlier historical review totals are separate.

`npm run demo` built and started the Windows local server. T3 shared-browser checks confirmed role badges and closing proposal/refusal, dropped draft, APPROVE_IN_APP and Bank Confirmed: NO; the owned check tab was closed. The project Edge E2E uses the actual built UI with explicit synthetic/offline providers. No human microphone, Linux runtime or live provider-swap acceptance is inferred.

## Real, simulated, offline and blocked

Real local code: gateway, bank API, SQLite persistence, audit/hash/HMAC verifier, KB loader/retriever, server/UI, provider adapters and benchmark runners. Bank/customer state, caller identity, OTP delivery, app/branch approvals and transfer queues are **SIMULATED/MOCK**. Browser/rule proposer mode is **OFFLINE_DEV**; browser speech may still use browser-vendor services. Provider fixture tests are **CONTRACT_TEST_HTTP_FIXTURE**, not cloud proof.

The actual Gemini evaluation request used a locally configured key and failed **HTTP 429 quota exhaustion**; [observation record](evidence/llm-provider-attempt.json). No completed live LLM score exists. No-key runs explicitly print BLOCKED and never mock. Historical offline unseen NLU was **8/25 (32%)**; it was not rerun or promoted into live evidence here.

Still BLOCKED/unverified: official AU XLSX/KBs/WAVs/gold transcripts, live Sarvam ASR/TTS, working cloud LLM evaluation, real WER/lang-ID/entity F1, voice p95 latency, human speech/barge-in acceptance and hosted India-region/privacy controls. The [architecture claim audit](ARCHITECTURE.md) identifies additional partial/not-built claims, including real streaming, encryption at rest, independent WORM/RFC3161 anchoring, OTel export and telephony integration. The [submission checklist](SUBMISSION-CHECKLIST.md) gives exact ingestion/evaluation commands. Keys must stay in local env/secure storage, never chat. No deployment or submission was performed.

## Run 3 commits

| Commit | Item |
|---|---|
| 75b4581 | Reclassify v4 as regression/dev; protect first-run snapshots |
| d4a88d6 | Inherited leakage cleanup/generalisation and pre-commit check |
| 2dd993c | Author and lock 66-case v5 |
| ee218d6 | Harness-only lookup casing/whitespace fix |
| 473bd61 | Record v5 first run verbatim |
| 530fb67 | Inherited post-hoc v5 fixes, disclosed as regression/dev |
| de41112 | 350-run seeded mutation harness |
| b8bc014 | Standalone auth ladder/OTP/selection/refusal tests |
| ae60720 | Real LLM runner, health/banner/header provider visibility |
| 7a2b9dd | Full verification, tracked secret scanning and retrospective leakage report |
| f8ef16b | One-command judge startup and config checks |
| a66887a | Claim-by-claim architecture audit, runbook, README/status and submission checklist |

The final evidence/report commit follows these commits and does not change runtime behaviour.
