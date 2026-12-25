# Fineract simulation runbook (implemented 24 Dec 2026)

AUreka can run its money-account reads against a real **Apache Fineract
1.16.1** core-banking instance (local Docker) instead of only the in-process
mock bank. The deterministic policy gateway is unchanged: OTP scoping,
third-party refusal, and ownership checks all still happen in gateway code
before any bank read. This runbook is the operator path; the evaluation that
led here is `docs/OPEN-SOURCE-BANKING-SIMULATION.md`.

All data remains synthetic and labelled `SIMULATED` — Fineract here is a
simulation instance, never AU production data.

## Architecture

```
web / mobile client
  -> apps/server (CallOrchestrator -> policy gateway)
       -> BankAdapter (card/read/status)
            -> default: SqliteMockBank (in-process, SQLite)
            -> AUREKA_BANK_ADAPTER=fineract:
                 FineractBankAdapter
                   -> money reads: Fineract REST (savings, FD, loans, txns)
                   -> cards + directory + credit-card reads: SQLite overlay
                      (same SIMULATED dataset; Fineract core has no card model)
                 -> Postgres (Fineract tenants)
```

Idempotency keys and terminal card state stay in the overlay bank; Fineract
money state changes only via the seed script (this adapter performs reads
only — voice actions never move money, per UC3 scope).

## 1. Start Fineract locally

Requires Docker. From the repo root:

```bash
docker compose -f docker/fineract/docker-compose.yml up -d
```

First boot runs Liquibase migrations for the master and default tenant
databases (the tenant DB is pre-created by `postgres-init.sql`) and takes
~1–2 minutes. Fineract listens on `https://localhost:8443` (self-signed cert).

### Set the local Fineract password

A fresh 1.16.1 tenant seeds user `mifos` with a salted SHA-256 password hash
(format `{SHA-256}{1}` + hex of `sha256(password + "{1}")`). Set your own
throwaway local password directly (local instance only — never reuse):

```bash
LOCAL_PWD='<choose-a-local-password>'
H=$(printf %s "$LOCAL_PWD{1}" | sha256sum | cut -d' ' -f1)
docker exec fineract-postgres-1 psql -U root -d fineract_default \
  -c "update m_appuser set password='{SHA-256}{1}$H', password_never_expires=true where username='mifos';"
docker restart fineract-fineract-1
curl -sk https://localhost:8443/fineract-provider/api/v1/offices \
  -H "Fineract-Platform-TenantId: default" -u "mifos:$LOCAL_PWD"
```

### Environment (shell, never commit values)

```bash
export FINERACT_BASE_URL=https://localhost:8443/fineract-provider/api/v1
export FINERACT_TENANT_ID=default
export FINERACT_USERNAME=mifos
export FINERACT_PASSWORD="$LOCAL_PWD"
export FINERACT_INSECURE_TLS=1        # local self-signed cert only
```

## 2. Seed the simulation dataset

```bash
node --no-warnings scripts/seed-fineract-simulation.mjs
# optional subset: SEED_ONLY=C001,C002 node --no-warnings scripts/seed-fineract-simulation.mjs
```

Idempotent: products by name, clients by `externalId` (the AUreka customer
id), accounts by product/deposit type, accounts with transactions are
skipped. It creates savings products per AU account type, one FD product per
distinct dataset rate, and a flat-interest loan product; then 100 clients,
their savings accounts (with the dataset account numbers, so last-4 reads
work), FDs (dataset principal/rate/maturity), and loans (flat schedule;
repayments post the schedule's exact installment so periods complete).

Clean-seed result run 24 Dec 2026 (this machine): 100 clients, 117 savings
accounts, 74 FDs, 56 loans, 1,835 seeded transactions (dataset rows plus
opening/adjustment postings), 0 failures; one generated-customer loan
principal was capped because the generator's balance/EMI/left figures are
mutually inconsistent — see the script comments. Demo-slot customers
C001–C004 seed exactly.

## 3. Verify through the whole stack

```bash
node --no-warnings scripts/check-fineract-through.mjs
```

Runs real journeys through orchestrator → gateway → adapter → Fineract
(balance, balance-by-last-4, FD maturity, loan EMI/outstanding/paid/next-due,
transactions, relationship summary, third-party refusal) plus direct adapter
reads. As run 24 Dec 2026: **13/13 PASS** (e.g. C001 balance ₹48,250 ending
0451, FD ₹2,00,000 maturing 15 Mar 2027 at 7.25%, loan ₹1,80,000 outstanding,
EMI ₹8,500.08, 12 paid / 24 left, next due 7 Dec 2026 — EMI differs from the
mock dataset by 8 paise because the schedule installment is repaid exactly).

## 4. Run the AUreka server on Fineract

```bash
AUREKA_BANK_ADAPTER=fineract node --no-warnings apps/server/src/server.ts
```

`FINERACT_OVERLAY_DB_PATH` optionally overrides the overlay SQLite path
(default: `<AUREKA_BANK_DB_PATH>.fineract-overlay`). `/api/health` reports
the Fineract provenance string; `/api/bank/customers` lists the directory.
With locally self-signed TLS the server process also needs
`NODE_TLS_REJECT_UNAUTHORIZED=0` (or a private CA) — local simulation only.

Reset semantics: `resetDemoState` (bank reset) restores the card/directory
overlay only. To restore Fineract money state, wipe and reseed:
`docker compose -f docker/fineract/docker-compose.yml down -v && up -d`,
redo the password step, then re-run the seed.

## 5. Bench (as-run, local)

`scripts/bench-fineract.mjs` (30 rounds/read, Docker Desktop on Windows,
24 Dec 2026): mock overlay p50 ≈ 0.1 ms for every read; Fineract p50 =
savings balance 32.6 ms, FD 30.1 ms, loan 36.0 ms, transactions 40.6 ms,
relationship 52.1 ms (p95 ≤ 63 ms). Each Fineract read is 2–4 REST calls;
client resolution is cached 60 s and per-account detail fetches run in
parallel. These are single-machine simulation numbers, not capacity claims.

## Scaling notes (what "proper through" buys us)

- **Isolation unit:** Fineract tenants (one tenant database each) — scale by
  tenant/environment, not by splitting a tenant across AUreka instances.
- **Read scaling:** Fineract nodes are stateless (tenant state in
  Postgres), so replicas share one tenant DB. Local proof (25 Dec 2026):
  optional second node via `docker compose --profile scaled up -d`
  (port 8444); warm raw-read bench on this shared-CPU host went
  479 → 534 RPS (p95 150 → 89 ms) — real gains need separate CPUs.
  For read/write split inside one node, Fineract supports read-only
  tenant routing via `FINERACT_DEFAULT_TENANTDB_RO_HOSTNAME`,
  `FINERACT_DEFAULT_TENANTDB_RO_PORT`, `FINERACT_DEFAULT_TENANTDB_RO_UID`
  and `FINERACT_DEFAULT_TENANTDB_RO_PWD` pointed at a Postgres replica —
  configuration only, no adapter change. The local pool-size experiment
  (10 → 30) showed no measurable gain; CPU/JPA is the local limit.
- **Read path cost:** dominated by REST round-trips; the mock overlay stays
  the right choice for serverless/latency-critical demo hosting, Fineract
  for detailed product simulation (schedules, postings, charges) behind the
  same contract.
- **Unchanged invariants:** gateway-only authorisation, intent-scoped OTP,
  last-4 disambiguation, third-party refusal, no invented figures (exact
  foreclosure charge remains a missing-data transfer by policy, even though
  Fineract schedules could compute one — that is a policy decision, not a
  data limitation).

Production adoption (not done here) would need: an always-on Fineract host
with managed Postgres, secret management for `FINERACT_PASSWORD`, CA-issued
TLS, tenant provisioning/backup runbooks, and load testing through this
adapter. Until then the default deployment stays on the mock bank.
