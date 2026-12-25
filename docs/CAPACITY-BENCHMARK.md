# Capacity benchmark vs AU Bank operating load (25 Dec 2026)

Question: can AUreka handle the load at which AU Small Finance Bank operates,
and what should improve next? Evidence labels per `docs/AGENTS.md`: **As run**
(local machine, this session, commands named), **Published** (AU Bank investor
presentation, cited), **Estimate** (derived model below — assumptions stated,
not measurements).

## 1. AU Bank operating load (Published)

From AU Small Finance Bank's FY2025-26 Q1 investor presentation (filed with
NSE, 19 Jul 2025; research source this session):

- Customers: **1.158 crore** (11.58 million)
- Total deposits: **₹1,27,696 crore**
- Touchpoints: 2,505; employees: 53,235
- UPI transactions: **>3.5 million/day** (≈40/s average, peaks multiples of that)
- AU 0101 app: 14.9 lakh registered users, ~6.6 lakh monthly active
- Call-centre capacity: **not published** (no figure found — not estimated here)

Crucially, that bank-wide transaction load (payments, CBS postings) is not
the voice agent's load. AUreka sits on the **inbound voice channel only**:
authenticate the caller, read their accounts, propose/confirm protective
actions, transfer with context. Voice turns arrive at conversational pace
(seconds apart), and reads are a subset of turns.

## 2. Derived voice-channel load (Estimate)

Assumptions (change them and the arithmetic follows): monthly caller
penetration `p` of the customer base; 30-day month; 15% of a day's calls in
the peak hour; average call 3 minutes with ~8 caller turns (≈25 s/turn cycle);
Little's law for concurrency (`L = λW`).

| Monthly penetration | Calls/day | Peak-hour arrivals | Peak concurrent calls | Voice turns/s at peak |
|---|---|---|---|---|
| 1% (115,800/mo) | 3,860 | 579/h | ≈29 | ≈1.2 |
| 5% (579,000/mo) | 19,300 | 2,895/h | ≈145 | ≈5.8 |
| 10% (1,158,000/mo) | 38,600 | 5,790/h | ≈290 | ≈11.6 |
| 10% + 10× burst hour (outage/campaign) | — | — | ≈2,900 | ≈116 |

Reading: steady-state voice load is **single-digit to low-double-digit
turns/second** even at aggressive adoption. The binding cases are bursts
(bank outage, salary-day, campaign) and latency under concurrency, not
average throughput. A single AUreka instance must therefore sustain
~120 turns/s with p95 well under the conversational budget (a turn may take
~1 s and still feel instant against a 25 s speaking cycle), and the fleet
must scale out for bursts.

## 3. As-run results (25 Dec 2026, this machine)

### 3.1 Mock-bank server (`scripts/bench-capacity.mjs`, HTTP, c=20/10)

| Endpoint | Before (this session) | After health memoization |
|---|---|---|
| GET /api/health | 152 RPS, p50 133 ms | **948 RPS, p50 20 ms** |
| GET /api/kb/chunks (gzip) | 588 RPS, p50 36 ms | 779 RPS, p50 25 ms |
| POST utterance (KB turn, c=10) | 92 RPS, p50 92 ms, p95 279 ms | 204 RPS, p50 42 ms, p95 157 ms (second-run warmup also inflates this delta — do not attribute it all to the cache) |

Health was re-verifying the full audit chain and re-scanning the usage
ledger per probe; it now memoizes for 1 s (readiness `/ready` stays
uncached). 

### 3.2 Fineract adapter (`scripts/bench-fineract.mjs`, 30 rounds/read)

Cold (no cache — every read goes to REST), p50/p95:

| Read | p50 | p95 | REST calls |
|---|---|---|---|
| savings balance | 66.8 ms | 95 ms | 3 |
| fixed deposit | 64.7 ms | 98 ms | 3 |
| loan (with schedule) | 154.6 ms | 224 ms | 3 (large payload) |
| transactions | 56.5 ms | 82 ms | 3 |
| relationship summary | 93.9 ms | 291 ms | ~7 (parallel groups) |

Warm (10 s GET cache, repeated reads within a call): all p50 ≤ 0.1 ms.
Raw Fineract single GET `/savingsaccounts/{id}`: c=1 p50 6.1 ms; c=10 p50
12.3 ms / p95 28 ms; c=30 p50 30.5 ms / p95 72 ms — single-node Fineract
saturates in the low hundreds of simple reads/s warm (Hikari pool default
10 + JPA). Mock overlay reads: p50 0.1 ms (in-process ceiling is the Node
event loop, see §4).

### 3.3 Two-instance sticky load (`scripts/load-multi-instance.mjs`, 120 sessions × 4 turns, c=40)

As run after the LB fix below: **480/480 turns, 0 errors, 289 HTTP req/s
aggregate** (the 21 Dec proof of the same 2-instance sticky topology measured
252 req/s aggregate with a 300/300 request split; the 21 Dec full-scale
numbers — 3-instance Postgres
201 req/s, 100,000-turn soak at 93 req/s sustained, 0 errors — are labelled
previous-run evidence in `docs/DUAL-PROVIDER-ARCH.md`, not re-run today).
Per-instance audit chains verified; wrong-instance access still 404s.

**Bug found by this benchmark:** the sticky LB learned session affinity by
parsing start responses, but server gzip compression (shipped after the
Dec 21 proof) made those bodies unparseable — ~50% of sessions hash-routed
to the wrong instance (61/120 session errors, turn 404s). Fixed in
`scripts/sticky-lb.mjs` (decompress only for learning; forward bytes
untouched) → 0 errors. This is exactly the class of failure only a
multi-instance load test catches.

### 3.4 Soak (`scripts/soak.mjs --calls=200`, in-process)

200 scripted calls valid, turn latency p50 11 ms / p95 23 ms (no HTTP, no
Fineract), audit chain OK (3,250 entries). RSS grew 120 → 208 MB over the
run (JIT/code caches included; watch item, not proven leak).

## 4. Verdict: can it handle AU's load?

- **Voice channel, steady state:** yes, with large headroom. Even the
  pessimistic 10%-penetration peak (≈12 turns/s, ≈290 concurrent calls)
  is ~10× below one instance's measured turn throughput (~115–200 turns/s
  depending on read mix). Fineract cold-read latency (≤155 ms p50) is
  invisible against conversational pacing.
- **Burst (10× peak at high adoption, ≈116 turns/s):** one instance is at
  its ceiling; **2 instances measured 289 HTTP req/s aggregate** cover it,
  and the topology scales by adding instances behind the sticky LB (or
  shared-session Postgres mode, measured previously).
- **Bank-wide transaction load (3.5M UPI/day etc.):** not this system's
  job. AUreka performs reads and protective actions only; payments/CBS
  throughput belongs to AU's core banking estate. Fineract here is a
  *simulation* backend — a single local node is for evaluation, and nobody
  should mistake its low-hundreds-req/s ceiling for AU production capacity.
- **What breaks first as load rises:** (1) single-threaded Node + sync
  SQLite CPU on the turn path; (2) Fineract pool/JPA saturation under
  concurrent cold reads; (3) per-IP rate limiter defaults (600/min) —
  burst traffic from real carrier NATs must be tuned per deployment;
  (4) long-run memory growth to watch.

## 5. Improvements

**Implemented 25 Dec 2026 (measured above):**

1. `/api/health` 1 s memoization — 152 → 948 RPS, p50 133 → 20 ms.
2. Fineract adapter GET cache (10 s: accounts, details, schedule) +
   parallel detail fetches — relationship read cold p50 228 ms → 94 ms;
   repeated in-call reads ~0 ms.
3. Sticky LB gzip-aware affinity learning — multi-instance errors 61 → 0.
4. Adapter resilience: per-request timeout (1.2 s, under the gateway's
   1.5 s deadline), circuit breaker (5 failures → 30 s fast-fail with
   half-open trial), bounded caches (500-entry trim). Outages now surface
   as a distinct `BANK_UNAVAILABLE` transfer outcome with its own speak
   ("Our banking system is temporarily unavailable…") instead of the
   generic read-failure path. Covered by new bank + gateway tests.
5. Rate limiting behind proxies: `AUREKA_TRUST_PROXY=1` opts into Fastify
   `trustProxy` so buckets key on the real client IP from
   `X-Forwarded-For` instead of one shared proxy IP (off by default —
   untrusted XFF stays ignored).
6. CI capacity smoke (`bench` job): `bench-capacity.mjs` must report zero
   failures and health ≥200 RPS on the runner (loose floor — the point is
   catching collapses like the pre-memoization 152 RPS local / LB gzip
   affinity bugs, not tight budgets).
7. Measured, deliberately not changed: proposer-only p50 0.17 ms vs full
   in-process turn p50 11 ms — NLU is ~2% of turn cost, so worker threads
   for NLU are unjustified; the remainder is gateway/audit/sync-SQLite.
   Fineract Hikari pool 10 → 30 showed no measurable gain (post-restart
   noise dominates; CPU/JPA is the limit) — compose stays at defaults.
   Soak RSS: 120 MB start → 208 MB @200 calls → 240 MB @2,000 calls
   (slope flattening; watch item, not a proven leak).
8. Per-caller rate buckets (25 Dec 2026): server-side per-session limiter
   (`AUREKA_SESSION_RATE_LIMIT_PER_MIN`, default = IP limit) bounds one
   abusive session behind a shared NAT without affecting others — proven
   by server test (20 allowed, 21st → 429, other session unaffected);
   the sticky LB gained the same optional per-session limiter
   (`perSessionPerMin`, proven by tooling test: upstream untouched once
   limited). Production edge (Vercel) bucketing remains platform config.
9. Nightly full benchmarks (25 Dec 2026): `nightly` CI job (schedule +
   manual dispatch) runs the 2-instance load proof (480/480 turns,
   0 errors asserted) and a 2,000-call soak (valid + verified chain
   asserted) unattended; push/PR gates keep only the fast bench smoke.
10. WebSocket path resolved as a documented guarantee (25 Dec 2026):
    production (Vercel serverless) is **HTTP-turns-only** — the platform
    cannot upgrade `/ws/call/:id` (404 there is expected, client falls
    back to HTTP by design). On any always-on host the WS path works
    end-to-end through the sticky LB, proven by
    `scripts/check-ws-through-lb.mjs` (3/3 PASS: utterance + keypad over
    the socket, LB upgrade recorded) on top of the existing server WS
    tests. Telephony media therefore requires the always-on deployment
    topology; nothing in the HTTP path depends on WS.
11. Fineract replicas (25 Dec 2026): optional second stateless node
    (`--profile scaled`, port 8444, shared Postgres) serves the same
    tenant. As-run raw-read bench (180 reqs, c=30, shared-host Docker):
    warm single 479 RPS p95 150 ms vs two-replica 534 RPS p95 89 ms
    (~11% — separate CPUs would be needed for linear gain; cold second
    node was slower). Read-only tenant routing is configuration
    (`FINERACT_DEFAULT_TENANTDB_RO_*` envs), no adapter change needed.

**Next, prioritized (not yet done):**

1. **Fineract read scaling for real environments:** Postgres read replicas
   with Fineract read-only tenant routing
   (`FINERACT_DEFAULT_TENANTDB_RO_*` — configuration only, adapter
   unchanged), separate hosts per replica (shared-CPU Docker gains were
   marginal, see above); load-test COB overlap.
2. **Turn-path CPU:** the remaining ~11 ms/turn is gateway + audit +
   sync-SQLite. Profile there next (audit append batching already landed
   21 Dec); worker threads only if a measured hotspot warrants it.
3. **Edge rate buckets:** per-caller limiting at the production edge
   (Vercel/platform config) on top of the in-server IP + session buckets
   and LB limiter now in place.
4. **Benchmark trending:** nightly numbers persist to the tracked
   `docs/evidence/benchmark-trend.jsonl` (CI appends + commits back;
   artifacts retained 90d) with an RSS-slope regression guard
   (`scripts/check-bench-trend.mjs`, same-source comparison). Remaining:
   dashboarding/alerting on slopes.
5. **WebSocket/media in production:** deploy the always-on topology
   (same host class Fineract replicas need) if live telephony media is
   required; until then the HTTP-turns-only guarantee above stands.
