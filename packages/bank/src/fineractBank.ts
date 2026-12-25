import { createHash } from 'node:crypto';
import { executeCustomerRead, type SqliteMockBank } from './mockBank.ts';
import type {
  BankCardReq,
  BankClient,
  BankCustomer,
  BankReadReq,
  DatasetProvenance,
} from './types.ts';

/**
 * Apache Fineract simulation adapter (24 Dec 2026, Fineract 1.16.1).
 *
 * Money accounts (savings balances/transactions, fixed deposits, loans) are
 * read live from a Fineract instance over its REST API; the deterministic
 * policy gateway above this adapter is unchanged, so every read still goes
 * through OTP scoping and ownership checks before it reaches the bank.
 *
 * Cards are NOT modelled by Fineract core banking, so card state, the
 * customer directory (mobiles, card last-4 ownership checks) and credit-card
 * reads come from an honest overlay: a SqliteMockBank on its own database,
 * seeded from the same SIMULATED dataset. Provenance says so explicitly.
 * This adapter is opt-in only (`AUREKA_BANK_ADAPTER=fineract`); the default
 * server path remains the in-process mock bank.
 */

export interface FineractBankAdapterOptions {
  overlay: SqliteMockBank;
  baseUrl: string;
  tenantId?: string;
  username: string;
  password: string;
  fetchFn?: typeof fetch;
  clientCacheTtlMs?: number;
  /** TTL for accounts/detail GET caching. The adapter performs no writes, so
   *  a short TTL only bounds staleness against out-of-band Fineract changes. */
  cacheTtlMs?: number;
  /** Per-REST-call timeout. Kept under the gateway bank deadline (1.5s) so an
   *  outage surfaces as FINERACT_UNAVAILABLE inside the turn, not a hang. */
  requestTimeoutMs?: number;
  /** Consecutive REST failures before the breaker fast-fails reads. */
  breakerThreshold?: number;
  breakerCooldownMs?: number;
}

class FineractUnavailableError extends Error {}

interface FineractAccountRef {
  id: number;
  accountNo: string;
  depositTypeId: number;
  productName?: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function displayDate([y, m, d]: number[]): string {
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function isoDate([y, m, d]: number[]): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${y}-${pad(m)}-${pad(d)}`;
}

function asRecord(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {};
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export class FineractBankAdapter implements BankClient {
  readonly overlay: SqliteMockBank;
  private readonly baseUrl: string;
  private readonly tenantId: string;
  private readonly authHeader: string;
  private readonly fetchFn: typeof fetch;
  private readonly clientCacheTtlMs: number;
  private readonly cacheTtlMs: number;
  private readonly requestTimeoutMs: number;
  private readonly breakerThreshold: number;
  private readonly breakerCooldownMs: number;
  private consecutiveFailures = 0;
  private breakerOpenUntil = 0;
  private readonly clientCache = new Map<string, { clientId: number; at: number }>();
  private readonly getCache = new Map<string, { at: number; val: unknown }>();
  private n = 0;

  constructor(opts: FineractBankAdapterOptions) {
    this.overlay = opts.overlay;
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.tenantId = opts.tenantId ?? 'default';
    this.authHeader = `Basic ${Buffer.from(`${opts.username}:${opts.password}`).toString('base64')}`;
    this.fetchFn = opts.fetchFn ?? fetch;
    this.clientCacheTtlMs = opts.clientCacheTtlMs ?? 60_000;
    this.cacheTtlMs = opts.cacheTtlMs ?? 10_000;
    this.requestTimeoutMs = opts.requestTimeoutMs ?? 1200;
    this.breakerThreshold = opts.breakerThreshold ?? 5;
    this.breakerCooldownMs = opts.breakerCooldownMs ?? 30_000;
  }

  /** Env-driven construction. Throws (presence only, never values) when the
   *  Fineract settings the server wiring requires are missing. */
  static fromEnv(overlay: SqliteMockBank, env: NodeJS.ProcessEnv = process.env): FineractBankAdapter {
    const missing = ['FINERACT_BASE_URL', 'FINERACT_USERNAME', 'FINERACT_PASSWORD'].filter((k) => !env[k]?.trim());
    if (missing.length > 0) {
      throw new Error(
        `AUREKA_BANK_ADAPTER=fineract requires ${missing.join(', ')} (see docs/FINERACT-SIMULATION-RUNBOOK.md).`,
      );
    }
    return new FineractBankAdapter({
      overlay,
      baseUrl: env.FINERACT_BASE_URL!,
      tenantId: env.FINERACT_TENANT_ID?.trim() || 'default',
      username: env.FINERACT_USERNAME!,
      password: env.FINERACT_PASSWORD!,
    });
  }

  // ---------------------------------------------------------- ports

  listCustomers(): BankCustomer[] {
    return this.overlay.listCustomers();
  }

  getCustomerById(id: string): BankCustomer | undefined {
    return this.overlay.getCustomerById(id);
  }

  getProvenance(): DatasetProvenance {
    return {
      ...this.overlay.getProvenance(),
      sourcePath:
        'Apache Fineract 1.16.1 simulation via FineractBankAdapter (money accounts live in Fineract; cards/directory overlay is the AUreka SIMULATED dataset)',
    };
  }

  /** Resets only the card/directory overlay. Fineract money-account state is
   *  restored by re-running scripts/seed-fineract-simulation.mjs. */
  resetDemoState(): void {
    this.overlay.resetDemoState();
  }

  card(req: BankCardReq): Promise<unknown> {
    return this.overlay.card(req);
  }

  close(): void {
    this.overlay.close();
  }

  status(idemKey: string): Promise<unknown> {
    return this.overlay.status(idemKey);
  }

  // ---------------------------------------------------------- REST

  private ref(): string {
    return 'BNK-' + createHash('sha256').update('fineract' + this.n++).digest('hex').slice(0, 10).toUpperCase();
  }

  private async j(path: string): Promise<unknown> {
    // Circuit breaker: after repeated REST failures, fast-fail reads for a
    // cooldown window instead of piling timeouts onto live calls. The next
    // call after cooldown is a half-open trial (success closes, failure reopens).
    if (Date.now() < this.breakerOpenUntil) {
      throw new FineractUnavailableError(`Fineract circuit breaker open at ${path}`);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrl}${path}`, {
        headers: {
          Authorization: this.authHeader,
          'Fineract-Platform-TenantId': this.tenantId,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
    } catch {
      this.noteFineractFailure();
      throw new FineractUnavailableError(`Fineract unreachable at ${path}`);
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      this.noteFineractFailure();
      throw new FineractUnavailableError(`Fineract HTTP ${res.status} at ${path}`);
    }
    this.consecutiveFailures = 0;
    this.breakerOpenUntil = 0;
    return res.json();
  }

  private noteFineractFailure(): void {
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.breakerThreshold) {
      this.breakerOpenUntil = Date.now() + this.breakerCooldownMs;
    }
  }

  /** Ops visibility for health/runbooks (no credentials, no customer data). */
  fineractHealth(): { breaker: 'closed' | 'open'; consecutiveFailures: number } {
    return {
      breaker: Date.now() < this.breakerOpenUntil ? 'open' : 'closed',
      consecutiveFailures: this.consecutiveFailures,
    };
  }

  private trimCache<K, V>(cache: Map<K, V>, max = 500): void {
    while (cache.size > max) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }

  /** Short-TTL cached GET for read paths (accounts/details repeat within a
   *  single call: balance -> txns -> relationship). */
  private async jCached(path: string): Promise<unknown> {
    const hit = this.getCache.get(path);
    if (hit && Date.now() - hit.at < this.cacheTtlMs) return hit.val;
    const val = await this.j(path);
    this.getCache.set(path, { at: Date.now(), val });
    this.trimCache(this.getCache);
    return val;
  }

  /** AUreka customer id (e.g. C001) ↔ Fineract client id, resolved by the
   *  externalId the seed script writes at client creation. Cached briefly
   *  because the clients list endpoint supports externalId filtering. */
  private async resolveClientId(customerId: string): Promise<number | undefined> {
    const hit = this.clientCache.get(customerId);
    if (hit && Date.now() - hit.at < this.clientCacheTtlMs) return hit.clientId;
    const url = `/clients?externalId=${encodeURIComponent(customerId)}&limit=2`;
    const body = asRecord(await this.j(url));
    const items = Array.isArray(body.pageItems) ? body.pageItems : [];
    const first = items.length > 0 ? asRecord(items[0]) : undefined;
    const id = typeof first?.id === 'number' ? first.id : undefined;
    if (id !== undefined) {
      this.clientCache.set(customerId, { clientId: id, at: Date.now() });
      this.trimCache(this.clientCache);
    }
    return id;
  }

  private async clientAccounts(clientId: number): Promise<FineractAccountRef[]> {
    const body = asRecord(await this.jCached(`/clients/${clientId}/accounts`));
    const list = Array.isArray(body.savingsAccounts) ? body.savingsAccounts : [];
    return list
      .map((raw) => {
        const a = asRecord(raw);
        const dt = asRecord(a.depositType);
        return {
          id: num(a.id),
          accountNo: String(a.accountNo ?? ''),
          depositTypeId: num(dt.id),
          productName: typeof a.productName === 'string' ? a.productName : undefined,
        };
      })
      .filter((a) => a.id > 0);
  }

  private async savingsDetail(accountId: number): Promise<Record<string, unknown>> {
    return asRecord(await this.jCached(`/savingsaccounts/${accountId}`));
  }

  private async savingsWithTransactions(accountId: number): Promise<Record<string, unknown>> {
    return asRecord(await this.jCached(`/savingsaccounts/${accountId}?associations=transactions`));
  }

  private async fdDetail(accountId: number): Promise<Record<string, unknown>> {
    return asRecord(await this.jCached(`/fixeddepositaccounts/${accountId}`));
  }

  private async loanDetail(loanId: number): Promise<Record<string, unknown>> {
    return asRecord(await this.jCached(`/loans/${loanId}?associations=repaymentSchedule`));
  }

  // ---------------------------------------------------------- read mapping

  private rejected(ref: string, req: BankReadReq, code: string): unknown {
    return {
      echo: { idemKey: req.idemKey, op: req.op, cardId: null },
      ref,
      simulated: true,
      status: 'REJECTED',
      code,
    };
  }

  /** Assembled savings accounts in the mock read shape (type/last4/balance). */
  private async assembledSavings(clientId: number): Promise<Array<{ type: string; last4: string; balance: number; accountId: number }>> {
    const accounts = (await this.clientAccounts(clientId)).filter((a) => a.depositTypeId === 100);
    const details = await Promise.all(accounts.map((acc) => this.savingsDetail(acc.id)));
    return accounts.map((acc, i) => {
      const detail = details[i];
      const summary = asRecord(detail.summary);
      return {
        type: String(detail.savingsProductName ?? acc.productName ?? 'Savings'),
        last4: String(detail.accountNo ?? acc.accountNo).slice(-4),
        balance: num(summary.accountBalance),
        accountId: acc.id,
      };
    });
  }

  private async assembledFd(clientId: number): Promise<{ amount: number; maturity: string; ratePct: number | null } | null> {
    const fds = (await this.clientAccounts(clientId)).filter((a) => a.depositTypeId === 200);
    if (fds.length === 0) return null;
    const detail = await this.fdDetail(fds[0].id);
    const maturity = Array.isArray(detail.maturityDate) ? displayDate(detail.maturityDate as number[]) : '';
    const rate = detail.nominalAnnualInterestRate;
    return {
      amount: num(detail.depositAmount),
      maturity,
      ratePct: typeof rate === 'number' ? rate : null,
    };
  }

  private async assembledLoan(
    clientId: number,
  ): Promise<{ last4: string | null; amount: number; emi: number; paid: number; left: number; due: string } | null> {
    const listBody = asRecord(await this.jCached(`/loans?clientId=${clientId}&limit=5`));
    const list = Array.isArray(listBody.pageItems) ? listBody.pageItems : Array.isArray(listBody) ? listBody : [];
    if (list.length === 0) return null;
    const first = asRecord(list[0]);
    const loanId = num(first.id);
    if (!loanId) return null;
    const detail = await this.loanDetail(loanId);
    const summary = asRecord(detail.summary);
    const schedule = asRecord(detail.repaymentSchedule);
    const periods = (Array.isArray(schedule.periods) ? schedule.periods : [])
      .map((p) => asRecord(p))
      .filter((p) => num(p.period) > 0);
    // Fineract marks settled periods with complete=true (verified live on
    // 1.16.1); the next unpaid period carries the EMI still to come.
    const paidPeriods = periods.filter((p) => p.complete === true);
    const next = periods.find((p) => p.complete !== true);
    return {
      last4: String(detail.accountNo ?? '').slice(-4) || null,
      amount: num(summary.principalOutstanding),
      emi: next ? num(next.totalDueForPeriod) : 0,
      paid: paidPeriods.length,
      left: periods.length - paidPeriods.length,
      due: next && Array.isArray(next.dueDate) ? displayDate(next.dueDate as number[]) : '',
    };
  }

  async read(req: BankReadReq): Promise<unknown> {
    const ref = this.ref();
    const base = { echo: { idemKey: req.idemKey, op: req.op, cardId: null }, ref, simulated: true };

    // Cards (incl. credit-card reads/status) have no Fineract core model:
    // they stay on the labelled AUreka overlay, exactly as in the mock bank.
    if (req.op === 'read_credit_card' || req.op === 'read_card_status' || (req.op === 'read_balance' && req.account === 'credit_card')) {
      return executeCustomerRead(this.overlay.getCustomerById(req.customerId), ref, req);
    }

    try {
      const clientId = await this.resolveClientId(req.customerId);
      if (clientId === undefined) return this.rejected(ref, req, 'NO_SUCH_CUSTOMER');

      if (req.op === 'read_fd' || (req.op === 'read_balance' && req.account === 'fd')) {
        const fd = await this.assembledFd(clientId);
        if (!fd) return this.rejected(ref, req, 'ACCOUNT_NOT_AVAILABLE');
        return { ...base, status: 'COMMITTED', data: { account: 'fd', amount: fd.amount, maturity: fd.maturity, ratePct: fd.ratePct } };
      }

      if (req.op === 'read_loan' || (req.op === 'read_balance' && req.account === 'loan')) {
        const loan = await this.assembledLoan(clientId);
        if (!loan) return this.rejected(ref, req, 'ACCOUNT_NOT_AVAILABLE');
        return { ...base, status: 'COMMITTED', data: { account: 'loan', ...loan } };
      }

      if (req.op === 'read_balance' && req.account === 'savings') {
        const accts = await this.assembledSavings(clientId);
        if (accts.length === 0) return this.rejected(ref, req, 'ACCOUNT_NOT_AVAILABLE');
        if (req.accountLast4 === 'ALL') {
          return {
            ...base,
            status: 'COMMITTED',
            data: {
              account: 'savings',
              multiAccount: true,
              accounts: accts.map((a) => ({ type: a.type, last4: a.last4, balance: a.balance })),
              last4: accts[0].last4,
              amount: accts.reduce((s, a) => s + a.balance, 0),
            },
          };
        }
        const chosen = req.accountLast4 ? accts.find((a) => a.last4 === req.accountLast4) : accts.length === 1 ? accts[0] : undefined;
        if (!chosen && req.accountLast4) return this.rejected(ref, req, 'NO_SUCH_ACCOUNT');
        if (!chosen) {
          return {
            ...base,
            status: 'COMMITTED',
            data: {
              account: 'savings',
              ambiguous: true,
              accounts: accts.map((a) => ({ type: a.type, last4: a.last4, balance: a.balance })),
              last4: accts[0].last4,
              amount: accts[0].balance,
            },
          };
        }
        return {
          ...base,
          status: 'COMMITTED',
          data: { account: 'savings', accountType: chosen.type, last4: chosen.last4, amount: chosen.balance },
        };
      }

      if (req.op === 'read_relationship_summary') {
        const [savings, fd, loan] = await Promise.all([
          this.assembledSavings(clientId),
          this.assembledFd(clientId),
          this.assembledLoan(clientId),
        ]);
        const overlayCustomer = this.overlay.getCustomerById(req.customerId);
        const savingsTotal = savings.reduce((s, a) => s + a.balance, 0);
        const totalDeposits = savingsTotal + (fd?.amount ?? 0);
        const cards = (overlayCustomer?.cards ?? []).map((k) => ({
          kind: k.kind,
          last4: k.last4,
          variant: k.variant,
          status: k.status,
          ecom: k.ecom,
          pos: k.pos,
          atm: k.atm,
          outstanding: k.outstanding,
          limit: k.limit,
          dueDate: k.dueDate,
        }));
        const ccOutstanding = (overlayCustomer?.cards ?? []).filter((k) => k.kind === 'credit').reduce((s, k) => s + (k.outstanding ?? 0), 0);
        const totalLiabilities = (loan?.amount ?? 0) + ccOutstanding;
        // Dormancy from live Fineract transactions (latest savings txn date).
        let dormantHint = true;
        const withTxns = await Promise.all(savings.map((acc) => this.savingsWithTransactions(acc.accountId)));
        for (const detail of withTxns) {
          const txns = Array.isArray(detail.transactions) ? detail.transactions : [];
          for (const raw of txns) {
            const t = asRecord(raw);
            if (Array.isArray(t.date)) {
              const [y, m, d] = t.date as number[];
              if (Date.UTC(y, m - 1, d) >= Date.UTC(2026, 0, 1)) dormantHint = false;
            }
          }
        }
        return {
          ...base,
          status: 'COMMITTED',
          data: {
            account: 'relationship',
            savingsAccounts: savings.map((a) => ({ type: a.type, last4: a.last4, balance: a.balance })),
            hasFd: !!fd,
            fd: fd ? { balance: fd.amount, ratePct: fd.ratePct, maturity: fd.maturity } : null,
            hasLoan: !!loan,
            loan: loan ? { balance: loan.amount, emi: loan.emi, due: loan.due, left: loan.left } : null,
            totalDeposits,
            totalLiabilities,
            dormantHint,
            cards,
          },
        };
      }

      if (req.op === 'read_txns') {
        const savings = await this.assembledSavings(clientId);
        const targets = req.accountLast4 && req.accountLast4 !== 'ALL' ? savings.filter((a) => a.last4 === req.accountLast4) : savings;
        type Txn = { id: string; date: string; desc: string; amount: number; dir: 'CR' | 'DR' };
        let pool: Txn[] = [];
        for (const acc of targets) {
          const detail = await this.savingsWithTransactions(acc.accountId);
          const txns = Array.isArray(detail.transactions) ? detail.transactions : [];
          for (const raw of txns) {
            const t = asRecord(raw);
            const tt = asRecord(t.transactionType);
            const dir: 'CR' | 'DR' =
              tt.entryType === 'DR' || tt.debit === true || tt.withdrawal === true ? 'DR' : 'CR';
            pool.push({
              id: String(t.id ?? ''),
              date: Array.isArray(t.date) ? isoDate(t.date as number[]) : '',
              desc: String(t.note ?? tt.value ?? ''),
              amount: num(t.amount),
              dir,
            });
          }
        }
        pool.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id.localeCompare(b.id, undefined, { numeric: true })));
        if (req.dir) pool = pool.filter((t) => t.dir === req.dir);
        if (typeof req.minAmount === 'number') pool = pool.filter((t) => t.amount >= req.minAmount!);
        if (req.keyword && req.keyword.trim()) {
          const kw = req.keyword.trim().toLowerCase();
          pool = pool.filter((t) => t.desc.toLowerCase().includes(kw));
        }
        const count = Math.min(5, Math.max(1, req.count ?? 3));
        const filtered = Boolean(req.dir || req.minAmount !== undefined || req.keyword?.trim() || (req.accountLast4 && req.accountLast4 !== 'ALL'));
        return {
          ...base,
          status: 'COMMITTED',
          data: {
            account: req.account,
            filtered,
            matchedCount: pool.length,
            matchedTotalAmount: pool.reduce((s, t) => s + t.amount, 0),
            txns: pool.slice(-count),
          },
        };
      }

      return this.rejected(ref, req, 'ACCOUNT_NOT_AVAILABLE');
    } catch (err) {
      if (err instanceof FineractUnavailableError) return this.rejected(ref, req, 'FINERACT_UNAVAILABLE');
      throw err;
    }
  }
}
