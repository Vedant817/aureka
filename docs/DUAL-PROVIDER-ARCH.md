# Dual-provider efficiency architecture: Sarvam + ElevenLabs (20 Dec 2026)

Goal: use Sarvam and ElevenLabs together efficiently so maximum work comes
from limited credits, with context/caching handled deliberately and
telemetry to prove it. Every number below is **as run** against the local
usage ledger (`data/provider-usage.db`) and cache stats on 20 Dec 2026,
unless labelled policy.

## Measured starting point (as run, 20 Dec 2026)

| Service | Calls (ledger) | Units (ledger) | Hard cap | State |
|---|---|---|---|---|
| sarvam | 50 | 93.94 | 50 calls / 100 units | calls exhausted, units 93.9% |
| elevenlabs | 517 -> 518 | 26830 -> 26869 | 600 calls / 40000 units | 86.2% calls, 67.1% units |
| elevenlabs_metadata | 35 | 0 | 150 calls (env) | credit-free proof GETs |

Ledger units are conservative local policy reservations, not vendor
billing (ElevenLabs TTS reserves 1 unit/char vs ~0.5 published; Sarvam
STT reserves by duration). Account-actual ElevenLabs spend stays bounded
by the free-tier proof (`requireElevenFreeAccount`: tier=free, no
overage, remaining >= reservation) checked before synthesis.

Waste found in the starting design:

1. Single `speechProviderId` drove both STT and TTS; the only mix was a
   one-way `TTS_PROVIDER=elevenlabs` override. No fallback: a 500, a
   quota block, or a missing key on the chosen vendor failed the turn.
2. Sarvam TTS had no cache (ElevenLabs already disk-cached clips):
   repeated greetings/prompts were re-synthesized and re-paid every call.
3. LLM proposer history was the full unbounded gateway transcript.
4. No per-provider efficiency view existed beyond raw ledger rows.

## Routing (Stage 1, `providerRouter.ts`)

Roles resolve independently: `STT_PROVIDER` / `TTS_PROVIDER` env override
the combined `SPEECH_PROVIDER`. With `AUREKA_DUAL_PROVIDER=1` each role is
a language-aware, availability-filtered fallback chain:

| Role | hi-IN | en-IN | mr-IN |
|---|---|---|---|
| STT | sarvam (realtime/codemix) -> elevenlabs Scribe | elevenlabs Scribe -> sarvam | elevenlabs Scribe -> sarvam |
| TTS | sarvam Bulbul (pace+dict) -> elevenlabs | elevenlabs (disk-cached) -> sarvam | elevenlabs multilingual -> sarvam |

Rationale: Sarvam is Indic-first (codemix STT, Bulbul pace/pronunciation
dictionaries, Indic TTS pricing); ElevenLabs English TTS is disk-cached
so repeats cost zero. Chains skip providers without keys, and quota
blocks (`BLOCKED_QUOTA`/`BLOCKED_CAP`) fall through like HTTP errors.
Every fallback is audited (`provider_attempt_failed`, then
`provider_fallback`). Dual off = exact previous single-provider behavior.

Streaming stays Sarvam-only today (realtime STT, Bulbul stream); in dual
mode the streaming entry points select Sarvam for streaming and the
buffered paths keep the language-aware chains.

## Caching (Stage 2, `ttsCache.ts`)

- Shared disk cache `data/tts-cache` (gitignored), Sarvam + ElevenLabs.
- Key = sha256 over every output-affecting input: provider, origin,
  model, speaker/voice, language, pace/rate, dict id, sample rate, codec,
  text. A key that omits an input serves the wrong clip; stress round 2
  pins rate/language separation.
- Reads validity-checked (WAV RIFF, MP3 frame sync/ID3). Corrupt entries
  are evicted, counted, and refetched.
- In-flight coalescing: concurrent identical syntheses share one provider
  call (stampede protection), measured in round 2.
- Bounded: `AUREKA_TTS_CACHE_MAX` files (default 500), oldest-mtime
  eviction. Kill switch `AUREKA_TTS_CACHE=0`.
- Never caches balances or anything fresh: only deterministic TTS audio
  for already-scrubbed, gateway-approved text (same text the provider
  would have spoken). Cache lookup happens after scrub/format in the
  provider, on the exact bytes that would be sent.
- Telemetry: persistent hit/miss/corrupt/store counters + saved chars in
  `data/tts-cache/stats.json`, fed by both providers.

Live proof (round 4, 20 Dec 2026, `scripts/elevenlabs-cache-live.mjs`):
synthesizing one 39-char line twice cost exactly +1 call / +39 ledger
units; first call 1755 ms, cached replay 14 ms, byte-identical audio.

## Context budgeting (Stage 3)

`boundLlmHistory` caps proposer history at 12 lines / 4000 chars (env
`AUREKA_LLM_HISTORY_MAX_LINES` / `_MAX_CHARS`), preserving the disclosure
head and the most recent tail in order. The gateway's own session context
is unchanged (audit/transcript integrity); only the per-turn proposer
payload is bounded, which is where token spend happens. Round 3 pins:
100-line history -> <=12 lines and <=4000 chars, head/tail/order intact,
single oversized recent line still survives.

## Telemetry (Stage 4)

`npm run usage:efficiency` (`scripts/usage-efficiency-report.mjs`) prints
per-service spend vs caps, cache hit rate/files/bytes, and actionable
recommendations (threshold-based). As run 20 Dec 2026 it reports Sarvam
at 100% of hard calls (50/50) and 93.9% of hard units, ElevenLabs at
86.2% of hard calls, cache hit rate 28.3% over early events.

Local `.env` episode (20 Dec, not committed): ElevenLabs live calls were
blocked by stale local budgets (metadata cap 34 calls spent; TTS env
budgets missing -> defaults 10 calls/2000 units). Restored local env to
the documented anti-runaway envelope (metadata 150, the code ceiling for
credit-free GETs; TTS 40000 units/600 calls hard ceilings). Spend remains
bounded by the free-tier no-overage proof on every synthesis.

## Stress rounds (break it, fix it, harder)

| Round | Scenario | Result |
|---|---|---|
| R1 | TTS primary HTTP 500; missing key; quota-blocked; STT primary 503; dual-off pin | Fallback to secondary with audit events; dual-off failure still surfaces (no silent vendor switch) |
| R1 regression | Existing long-reply sentence-chunk test failed: injected fake head + router primary (browser TTS) mixed in one chain | Fixed: non-dual chain is exactly `[this.tts]` |
| R2 | Cache: repeat hit, rate/lang key separation, 3-way stampede, corrupt file, kill switch, stream replay | 1 provider call per unique clip; corrupt evicted+refetched |
| R2 regression | Contract test expected wire rejection on repeat call; cache served it | Contract file pins `AUREKA_TTS_CACHE=0` (wire tests vs cache tests separated) |
| R3 | Budget exhaustion shape (quota throw -> secondary), context bound (100 lines), cache prune bound (15 writes, max 10) | All bounded; most-recent context line survives oversized inputs |
| R4 | Live ElevenLabs twice-same-line | +1 call/+39 units total; 1755 ms -> 14 ms; identical audio |
| R5 | Scale audit (21 Dec 2026): audit append ceiling, HTTP load, CPU profile | Audit append 244/s -> 14,089/s (WAL+FULL, batched commits, post-commit anchors, cached anchor list). HTTP load 60 sess x 4 turns @20 conc: 27 req/s p50 687 ms -> 127 req/s p50 162 ms after directory-cache/prepared-statements (was: full customer directory rebuilt per turn, 45% CPU). Single-process sync-SQLite ceiling ~125 turns/s/core |
| R6 | Mid-stream chaos: realtime socket closes without session.end; TTS body destroyed mid-chunk; chunk iterable throws; WS client vanishes mid-stream | No hangs (close resolves completion; partial fallback), locks always released, next turn succeeds. Fixed: socket-close handler registration point, mic reset ending active streams (prior round) |

Known scale limit (documented, not hidden): dialogue sessions are
process-local (in-memory maps with 30 min idle TTL). Horizontal scale-out
needs sticky sessions or a shared session store; within one process the
measured ceiling is ~127 HTTP turns/sec with all state bounded (audit
tail window, session array caps, cache prune, metrics cap).

## Horizontal scaling: sticky multi-instance (21 Dec 2026, proven)

`scripts/sticky-lb.mjs` is a session-affinity reverse proxy (HTTP + WS
upgrade): session-less routes round-robin; the LB learns
sessionId -> instance from `/api/call/start` responses and routes every
later per-call request (incl. WS) to the owner. Ownership is enforced by
the server itself: call tokens derive from the owning session, so the
wrong instance fails cleanly (404/401), never silently serves.

Topology requirements (all enforced/surfaced, none assumed):
- Each instance gets its OWN audit DB + anchor file
  (`AUREKA_DB_PATH`/`AUREKA_ANCHOR_PATH`). Sharing one audit DB across
  processes would collide in-memory seq allocation (loud PK failure on
  flush, never silent corruption) — sharded per-instance chains verify
  independently and merge offline by session id.
- `AUREKA_INSTANCE_ID` appears in `/api/health` and startup surfaces for
  operational routing/debug.
- SQLite stores set `busy_timeout=5000` so cross-process file contention
  (shared files, if ever used) waits instead of erroring.
- Bank state is per-instance under this topology (seeded identical;
  writes such as card blocks diverge across instances). Sticky routing
  keeps a call consistent; a customer starting a new call on another
  instance sees that instance's bank copy. A shared bank service
  (Postgres) is the next step if cross-instance bank consistency matters.

Measured (21 Dec 2026, `scripts/load-multi-instance.mjs`, 2 real server
processes + LB, 120 sessions x 4 turns @ concurrency 40):
252 req/s aggregate (vs ~127 single-instance), 300/300 request split,
480/480 turns, 0 errors, p50 163 ms, session owned by exactly one
instance (200 vs 404), both audit chains verify. Two bugs were found and
fixed by this test: djb2 affinity hashing skewed sequential session ids
(58 vs 368 requests, 58 failed sessions), and `/api/call/start` parsed
as a session id pinned all traffic to one instance.

## Shared-state scale-out (21 Dec 2026, affinity-free proven)

`AUREKA_SHARED_SESSION_STORE=<path>` (or `sharedSessionStorePath` opt)
puts dialogue sessions in a shared SQLite store
(`packages/voice/src/sharedSessionStore.ts`): full
DialogueSessionState + Gateway Session (Sets/Maps revived, promise chain
reset) plus per-session Phone/OTP slices serialize at turn boundaries
under a lease lock (owner + heartbeat expiry; crashed holders expire and
another instance takes over). Split DB paths
(`AUREKA_BANK_DB_PATH`/`AUREKA_KB_DB_PATH` or opts) let bank+KB be shared
files while audit stays per-instance sharded. With the store enabled,
routing needs NO affinity: the LB runs pure round-robin
(`AUREKA_LB_MODE=roundrobin` / `learnAffinity: false`).

Measured (`load-multi-instance.mjs --shared`, same workload):
142 req/s aggregate (serialization + lease + shared-DB contention costs
~45% vs sticky's 252 req/s, still above the ~127 single-instance
ceiling), 300/300 split, 480/480 turns, 0 errors, p50 250 ms, session
state served by BOTH instances (200/200), both audit chains verify.
Cross-instance continuation is also unit-proven: OTP staged on instance
A completes keypad balance readout on instance B.

Remaining shared-state caveats: mock-handoff ticket counters are
per-instance (mock only); bank directory cache is per-instance TTL 5s
(reads via getCustomerById stay fresh); Phone inbox codes persist in the
shared session file by design of the simulated phone (mock trust domain;
OTP records remain digest-only).

## Postgres-backed sessions + shared audit (21 Dec 2026, proven)

`PgSessionStore` implements the same `SessionLeaseStore` interface over
Postgres (dockerized `postgres:16-alpine` for dev/tests): lease claims
are single atomic `INSERT ... ON CONFLICT ... WHERE` statements. The
interface is async; the SQLite store adapts behind it. Dialogue-manager
turn paths await lease/load/save under the same lease protocol; routes
and the WS upgrade `ensureSessionLoaded` before sync token/snapshot
checks so cold instances validate correctly.

Shared audit across processes is now safe on the SQLite WAL file too:
flush-time seq allocation happens inside the `BEGIN IMMEDIATE`
transaction — seqs are reassigned chained from the durable head and
hashes recomputed, so concurrent writers cannot collide (verified by a
two-writer unit test and the 3-process load below). Anchors remain
per-instance files referencing the shared chain.

Measured (`load-multi-instance.mjs 180 4 60 --shared --pg --shared-audit 3`,
3 real server processes + round-robin LB + Postgres sessions + shared
audit/bank/KB files): 130 req/s aggregate, 300/300/300 split, 720/720
turns, 0 errors, p50 382 ms / p95 1000 ms (shared-audit write contention
at 3 writers), session served by all 3 instances (200/200/200), all
per-instance audit verifications pass against the shared chain.
Throughput is below sticky mode (252 req/s at 2 instances) — the cost of
serialization, lease round-trips, and shared-DB contention; the win is
zero affinity assumptions. Dev Postgres: `docker run -p 55432:5432
postgres:16-alpine` with `POSTGRES_USER/PASSWORD/DB=aureka`; PG-gated
tests run when `AUREKA_TEST_PG_URL` is set.

## Postgres bank + KB, audit contention fix (21 Dec 2026)

`PgMockBank` (packages/bank) and `PgKbStore` (packages/kb) implement the
same adapter ports over Postgres: transactional writes (idempotency +
row-locked card updates commit atomically; seed loads take an advisory
lock so concurrent first-boots cannot corrupt the seed), synchronous
getters served from an in-memory cache refreshed after own writes and on
async reads. Selected by `postgres://` DSNs in
`AUREKA_BANK_DB_PATH`/`AUREKA_KB_DB_PATH` (or opts); SQLite remains the
default. Shared-audit contention was reduced by batching interaction
upserts, case upserts, and latency spans into the same flush transaction
as audit entries (one fsync per flush; flush-before-read/erasure
preserved).

Soak (`load-multi-instance.mjs 300 6 60 --shared --pg --pgbank --pgkb
--shared-audit 3`): **201 req/s, p50 266 ms / p95 544 ms, 700/700/700
split, 1800/1800 turns, 0 errors**, all instances serve all sessions,
all audit verifications pass. Cross-instance bank visibility is
unit-proven (block on A visible on B after read refresh; idempotent
replay returns ALREADY_APPLIED; rerun-safe against persistent PG).

### Sustained 100k-turn soak (21 Dec 2026, final run)

`load-multi-instance.mjs 2500 40 90 --shared --pg --pgbank --pgkb
--pgaudit 3` (Postgres sessions+bank+KB+audit, round-robin, no
affinity): **100,000/100,000 turns, 0 errors**, 93 req/s sustained over
18.4 minutes, p50 509 ms / p95 3164 ms / p99 4030 ms, split
34167/34167/34167, session served by all 3 instances, **all three audit
chain verifications pass** against the shared PG chain (~160k entries,
gapless). Bugs found by earlier soak iterations and fixed: periodic
full-chain rescans self-DoSing the instance (now incremental tail
verification, throttled), anchor-head O(n) list copies per anchor
(quadratic; now O(1) internal reference), verify endpoint 500s under
pool contention (chunked streaming verification + stale-cache fallback
on the route), PG pool sizing (17-20 connections/instance against the
server cap), and lease timeouts under contention storms. The p95 tail
remains contention-driven (shared-audit flush serialization across
writers); error rate and integrity held at zero/complete throughout.

## Attempt log (kept, per perf discipline)

| Idea | Baseline -> Result | Verdict |
|---|---|---|
| Sarvam TTS disk cache | Re-synthesize every repeat -> 1 paid call per unique line (live ElevenLabs analog 1755 ms -> 14 ms) | Kept |
| Dual fallback chains | Vendor failure = failed turn -> secondary serves, audited | Kept |
| LLM history bound 12 lines/4000 chars | Unbounded growth -> bounded payload, head/tail preserved | Kept |
| Cache for STT results | Considered; audio is effectively unique per utterance | Rejected (no repeat traffic to amortize) |

## Blocked / owner decisions

- Sarvam live spend: local hard caps reached (50/50 calls, 93.9/100
  units). Raising `SARVAM_CALL_BUDGET`/`SARVAM_UNIT_BUDGET` in local
  `.env` is the owner's call; dual fallback + cache cover Sarvam-outage
  turns meanwhile (ElevenLabs side), and Sarvam STT/TTS inside existing
  cache replays free.
- Telephony pilot: still awaits Sarvam Voice Agents number provisioning.
