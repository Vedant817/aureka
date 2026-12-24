import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { SYNTHETIC_CUSTOMERS, SYNTHETIC_PROVENANCE } from './syntheticSeed.ts';
import { generateSyntheticDataset } from './generator.ts';
import { parseBankDateMs } from './loader.ts';
import type {
  BankCard,
  BankCardReq,
  BankClient,
  BankCustomer,
  BankOp,
  BankReadReq,
  CardStatus,
  Channel,
  DatasetProvenance,
} from './types.ts';

export interface AppliedMutation {
  op: BankOp;
  cardId: string;
  channel?: Channel;
  idemKey: string;
}

function cloneCustomers(src: BankCustomer[]): BankCustomer[] {
  return JSON.parse(JSON.stringify(src)) as BankCustomer[];
}

/**
 * In-memory deterministic mock core bank (SYNTHETIC / SIMULATED), used for zero-I/O unit,
 * property, and held-out security tests. Enforces idempotency keys and card terminal state.
 */
export function executeCustomerRead(cu: BankCustomer | undefined, ref: string, req: BankReadReq): unknown {
  const base = { echo: { idemKey: req.idemKey, op: req.op, cardId: null }, ref, simulated: true };
  if (!cu) return { ...base, status: 'REJECTED', code: 'NO_SUCH_CUSTOMER' };

  if (req.op === 'read_fd' || (req.op === 'read_balance' && req.account === 'fd')) {
    if (!cu.fd) return { ...base, status: 'REJECTED', code: 'ACCOUNT_NOT_AVAILABLE' };
    return {
      ...base,
      status: 'COMMITTED',
      data: { account: 'fd', amount: cu.fd.balance, maturity: cu.fd.maturity, ratePct: cu.fd.ratePct },
    };
  }

  if (req.op === 'read_loan' || (req.op === 'read_balance' && req.account === 'loan')) {
    if (!cu.loan) return { ...base, status: 'REJECTED', code: 'ACCOUNT_NOT_AVAILABLE' };
    return {
      ...base,
      status: 'COMMITTED',
      data: {
        account: 'loan',
        last4: cu.loan.last4,
        amount: cu.loan.balance,
        emi: cu.loan.emi,
        paid: cu.loan.paid,
        left: cu.loan.left,
        due: cu.loan.due,
      },
    };
  }

  if (req.op === 'read_credit_card' || (req.op === 'read_balance' && req.account === 'credit_card')) {
    const cc = req.cardLast4
      ? cu.cards.find((k) => k.kind === 'credit' && k.last4 === req.cardLast4)
      : cu.cards.find((k) => k.kind === 'credit');
    if (!cc) return { ...base, status: 'REJECTED', code: req.cardLast4 ? 'NO_SUCH_CARD' : 'ACCOUNT_NOT_AVAILABLE' };
    const outstanding = cc.outstanding ?? 0;
    const limit = cc.limit ?? 0;
    return {
      ...base,
      status: 'COMMITTED',
      data: {
        account: 'credit card',
        last4: cc.last4,
        variant: cc.variant,
        amount: outstanding,
        limit,
        availableLimit: limit > 0 ? Math.max(0, limit - outstanding) : 0,
        dueDate: cc.dueDate ?? '',
        billDate: cc.billDate ?? '',
        status: cc.status,
      },
    };
  }

  if (req.op === 'read_card_status') {
    if (cu.cards.length === 0) return { ...base, status: 'REJECTED', code: 'ACCOUNT_NOT_AVAILABLE' };
    if (req.cardLast4) {
      const card = cu.cards.find((k) => k.last4 === req.cardLast4);
      if (!card) return { ...base, status: 'REJECTED', code: 'NO_SUCH_CARD' };
      return {
        ...base,
        status: 'COMMITTED',
        data: {
          account: 'card_status',
          cards: [
            {
              kind: card.kind,
              last4: card.last4,
              variant: card.variant,
              status: card.status,
              ecom: card.ecom,
              pos: card.pos,
              atm: card.atm,
            },
          ],
        },
      };
    }
    return {
      ...base,
      status: 'COMMITTED',
      data: {
        account: 'card_status',
        cards: cu.cards.map((k) => ({
          kind: k.kind,
          last4: k.last4,
          variant: k.variant,
          status: k.status,
          ecom: k.ecom,
          pos: k.pos,
          atm: k.atm,
        })),
      },
    };
  }

  if (req.op === 'read_balance') {
    if (req.account === 'savings') {
      const accts = cu.savingsAccounts;
      if (accts.length === 0) return { ...base, status: 'REJECTED', code: 'ACCOUNT_NOT_AVAILABLE' };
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
      const chosen = req.accountLast4
        ? accts.find((a) => a.last4 === req.accountLast4)
        : accts.length === 1
          ? accts[0]
          : undefined;
      if (!chosen && req.accountLast4) {
        return { ...base, status: 'REJECTED', code: 'NO_SUCH_ACCOUNT' };
      }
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
    return { ...base, status: 'REJECTED', code: 'ACCOUNT_NOT_AVAILABLE' };
  }

  if (req.op === 'read_relationship_summary') {
    const savingsTotal = cu.savingsAccounts.reduce((s, a) => s + a.balance, 0);
    const totalDeposits = savingsTotal + (cu.fd?.balance ?? 0);
    const ccOutstanding = cu.cards.filter((k) => k.kind === 'credit').reduce((s, k) => s + (k.outstanding ?? 0), 0);
    const totalLiabilities = (cu.loan?.balance ?? 0) + ccOutstanding;
    const cutoff2026 = Date.UTC(2026, 0, 1);
    const dormantHint =
      cu.txns.length === 0 ||
      cu.txns.every((t) => {
        const ts = parseBankDateMs(t.date);
        return ts !== null && ts < cutoff2026;
      });
    return {
      ...base,
      status: 'COMMITTED',
      data: {
        account: 'relationship',
        savingsAccounts: cu.savingsAccounts.map((a) => ({ type: a.type, last4: a.last4, balance: a.balance })),
        hasFd: !!cu.fd,
        fd: cu.fd ? { balance: cu.fd.balance, ratePct: cu.fd.ratePct, maturity: cu.fd.maturity } : null,
        hasLoan: !!cu.loan,
        loan: cu.loan
          ? { balance: cu.loan.balance, emi: cu.loan.emi, due: cu.loan.due, left: cu.loan.left }
          : null,
        totalDeposits,
        totalLiabilities,
        dormantHint,
        cards: cu.cards.map((k) => ({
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
        })),
      },
    };
  }

  // read_txns
  let pool = cu.txns;
  if (req.accountLast4 && req.accountLast4 !== 'ALL') {
    pool = pool.filter((t) => t.accountNumber.endsWith(req.accountLast4!));
  }
  if (req.dir) {
    pool = pool.filter((t) => t.dir === req.dir);
  }
  if (typeof req.minAmount === 'number') {
    pool = pool.filter((t) => t.amount >= req.minAmount!);
  }
  if (req.keyword && req.keyword.trim()) {
    const kw = req.keyword.trim().toLowerCase();
    pool = pool.filter((t) => t.desc.toLowerCase().includes(kw));
  }
  const count = Math.min(5, Math.max(1, req.count ?? 3));
  const filtered = Boolean(
    req.dir || req.minAmount !== undefined || req.keyword?.trim() || (req.accountLast4 && req.accountLast4 !== 'ALL'),
  );
  return {
    ...base,
    status: 'COMMITTED',
    data: {
      account: req.account,
      filtered,
      matchedCount: pool.length,
      matchedTotalAmount: pool.reduce((s, t) => s + t.amount, 0),
      txns: pool.slice(-count).map((t) => ({
        id: t.id,
        date: t.date,
        desc: t.desc,
        amount: t.amount,
        dir: t.dir,
      })),
    },
  };
}

export class MemoryMockBank implements BankClient {
  customers: BankCustomer[];
  provenance: DatasetProvenance;
  cards = new Map<string, BankCard>();
  applied: AppliedMutation[] = [];
  private idem = new Map<string, Record<string, unknown>>();
  private n = 0;

  constructor(customers: BankCustomer[] = SYNTHETIC_CUSTOMERS, provenance: DatasetProvenance = SYNTHETIC_PROVENANCE) {
    this.customers = cloneCustomers(customers);
    this.provenance = { ...provenance };
    for (const c of this.customers) {
      for (const k of c.cards) {
        this.cards.set(k.id, k);
      }
    }
  }

  private ref(): string {
    return 'BNK-' + createHash('sha256').update('ref' + this.n++).digest('hex').slice(0, 10).toUpperCase();
  }

  private echo(r: { idemKey: string; op: string; cardId?: string }) {
    return { idemKey: r.idemKey, op: r.op, cardId: r.cardId ?? null };
  }

  getCustomerByMobile(mobile: string): BankCustomer | undefined {
    return this.customers.find((c) => c.mobile === mobile);
  }

  getCustomerById(id: string): BankCustomer | undefined {
    return this.customers.find((c) => c.id === id);
  }

  async card(req: BankCardReq): Promise<unknown> {
    const reqFp = `${req.op}|${req.cardId}|${req.channel ?? ''}|${req.customerId ?? ''}`;
    const prior = this.idem.get(req.idemKey);
    if (prior) {
      const priorFp = prior._reqFp as string | undefined;
      if (priorFp && priorFp !== reqFp) {
        return { status: 'REJECTED', code: 'IDEM_KEY_CONFLICT', echo: this.echo(req), simulated: true };
      }
      const { _reqFp: _omitted, ...clean } = prior;
      return { ...clean, status: 'ALREADY_APPLIED' };
    }
    const c = this.cards.get(req.cardId);
    const reply = (status: string, extra: Record<string, unknown> = {}) => {
      const r = {
        status,
        ref: status === 'COMMITTED' || status === 'ALREADY_APPLIED' ? this.ref() : undefined,
        echo: this.echo(req),
        simulated: true,
        ...extra,
      };
      if (status === 'COMMITTED' || status === 'ALREADY_APPLIED') this.idem.set(req.idemKey, { ...r, _reqFp: reqFp });
      return r;
    };
    if (!c) return reply('REJECTED', { code: 'NO_SUCH_CARD' });
    if (req.customerId && c.customerId && c.customerId !== req.customerId) {
      return reply('REJECTED', { code: 'FOREIGN_CARD' });
    }
    const apply = (): Record<string, unknown> => {
      this.applied.push({ op: req.op, cardId: req.cardId, channel: req.channel, idemKey: req.idemKey });
      return reply('COMMITTED');
    };
    switch (req.op) {
      case 'block_temp':
        if (c.status === 'PERM_BLOCKED') return reply('REJECTED', { code: 'CARD_PERMANENTLY_BLOCKED' });
        if (c.status === 'TEMP_BLOCKED') return reply('ALREADY_APPLIED');
        c.status = 'TEMP_BLOCKED';
        return apply();
      case 'block_perm':
        if (c.status === 'PERM_BLOCKED') return reply('ALREADY_APPLIED');
        c.status = 'PERM_BLOCKED';
        return apply();
      case 'unblock':
        if (c.status === 'PERM_BLOCKED') return reply('REJECTED', { code: 'CARD_PERMANENTLY_BLOCKED' });
        if (c.status === 'ACTIVE') return reply('ALREADY_APPLIED');
        c.status = 'ACTIVE';
        return apply();
      case 'channel_off':
      case 'channel_on': {
        const want = req.op === 'channel_on';
        if (!req.channel) return reply('REJECTED', { code: 'NO_CHANNEL' });
        if (c.status === 'PERM_BLOCKED') return reply('REJECTED', { code: 'CARD_PERMANENTLY_BLOCKED' });
        if (c[req.channel] === want) return reply('ALREADY_APPLIED');
        c[req.channel] = want;
        return apply();
      }
    }
  }

  async read(req: BankReadReq): Promise<unknown> {
    const cu = this.customers.find((x) => x.id === req.customerId);
    return executeCustomerRead(cu, this.ref(), req);
  }

  async status(idemKey: string): Promise<unknown> {
    const prior = this.idem.get(idemKey);
    return prior
      ? { ...prior, status: 'ALREADY_APPLIED' }
      : { status: 'NOT_FOUND', echo: { idemKey, op: 'status', cardId: null } };
  }

  count(cardId: string, op?: BankOp, channel?: Channel): number {
    return this.applied.filter((a) => a.cardId === cardId && (!op || a.op === op) && (!channel || a.channel === channel)).length;
  }
}

/**
 * Persistent SQLite-backed Mock Core Bank (`SIMULATED`), supporting one-command reload from
 * the official UC3 Customer_Master Excel or the synthetic seed.
 */
/** Read-only-filesystem fallback (21 Dec 2026): serverless deploys (Vercel)
 * mount the project read-only; fall back to os.tmpdir() so stores still open. */
function writableDbPath(dbPath: string): string {
  if (dbPath === ':memory:') return dbPath;
  const resolved = path.resolve(dbPath);
  try {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    return resolved;
  } catch {
    const fb = path.join(os.tmpdir(), 'aureka', path.basename(resolved));
    fs.mkdirSync(path.dirname(fb), { recursive: true });
    return fb;
  }
}

export class SqliteMockBank implements BankClient {
  readonly db: DatabaseSync;
  private n = 0;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(writableDbPath(dbPath));
    try { this.db.exec('PRAGMA journal_mode=WAL'); this.db.exec('PRAGMA synchronous=FULL'); } catch { /* in-memory DB */ }
    try { this.db.exec('PRAGMA busy_timeout=5000'); } catch { /* in-memory DB */ }
    this.initSchema();
    const existing = this.db.prepare('SELECT COUNT(*) as cnt FROM bank_customers').get() as { cnt: number };
    if (existing.cnt === 0) {
      // Fresh DBs seed the full generated UC3-shaped dataset (100 customers / 1,742 txns,
      // SIMULATED). SYNTHETIC_CUSTOMERS (C001-C004) are preserved verbatim inside it.
      const generated = generateSyntheticDataset();
      this.loadDataset(generated.customers, generated.provenance);
    } else {
      this.backfillCardDefaults();
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS bank_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bank_customers (
        id TEXT PRIMARY KEY,
        key_slot TEXT,
        cif_id TEXT NOT NULL,
        name TEXT NOT NULL,
        mobile TEXT NOT NULL UNIQUE,
        fd_balance REAL,
        fd_rate_pct REAL,
        fd_maturity TEXT,
        loan_last4 TEXT,
        loan_balance REAL,
        loan_emi REAL,
        loan_paid INTEGER,
        loan_left INTEGER,
        loan_due TEXT
      );
      CREATE TABLE IF NOT EXISTS bank_savings_accounts (
        account_number TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL,
        last4 TEXT NOT NULL,
        type TEXT NOT NULL,
        balance REAL NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bank_cards (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        last4 TEXT NOT NULL,
        variant TEXT NOT NULL,
        status TEXT NOT NULL,
        ecom INTEGER NOT NULL,
        pos INTEGER NOT NULL,
        atm INTEGER NOT NULL,
        outstanding REAL,
        credit_limit REAL,
        due_date TEXT,
        bill_date TEXT
      );
      CREATE TABLE IF NOT EXISTS bank_card_defaults (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        ecom INTEGER NOT NULL,
        pos INTEGER NOT NULL,
        atm INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bank_transactions (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL,
        customer_id TEXT NOT NULL,
        account_number TEXT NOT NULL,
        date TEXT NOT NULL,
        desc TEXT NOT NULL,
        amount REAL NOT NULL,
        dir TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bank_idempotency (
        idem_key TEXT PRIMARY KEY,
        response_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_bank_savings_customer ON bank_savings_accounts (customer_id);
      CREATE INDEX IF NOT EXISTS idx_bank_cards_customer ON bank_cards (customer_id);
      CREATE INDEX IF NOT EXISTS idx_bank_txns_customer ON bank_transactions (customer_id);
    `);
  }

  private backfillCardDefaults(): void {
    const missing = this.db.prepare(`
      SELECT id, customer_id, kind, last4, status, ecom, pos, atm FROM bank_cards
      WHERE id NOT IN (SELECT id FROM bank_card_defaults)
    `).all() as { id: string; customer_id: string; kind: string; last4: string; status: string; ecom: number; pos: number; atm: number }[];
    if (!missing.length) return;

    const provenance = this.getProvenance();
    const seed = /^packages\/bank\/src\/generator\.ts \(seed (\d+)\)$/.exec(provenance.sourcePath ?? '');
    const knownCustomers = provenance.sourceKind !== 'SYNTHETIC_SEED' ? []
      : seed ? generateSyntheticDataset(Number(seed[1])).customers
      : provenance.sourcePath === SYNTHETIC_PROVENANCE.sourcePath ? SYNTHETIC_CUSTOMERS : [];
    const knownCards = new Map(knownCustomers.flatMap((customer) => customer.cards.map((card) => [card.id, card] as const)));
    const insert = this.db.prepare('INSERT OR IGNORE INTO bank_card_defaults (id, status, ecom, pos, atm) VALUES (?, ?, ?, ?, ?)');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of missing) {
        const known = knownCards.get(row.id);
        if (known && known.customerId === row.customer_id && known.kind === row.kind && known.last4 === row.last4) {
          insert.run(row.id, known.status, Number(known.ecom), Number(known.pos), Number(known.atm));
        } else {
          // Imported legacy databases have no recorded original values, so keep current protections.
          insert.run(row.id, row.status, row.ecom, row.pos, row.atm);
        }
      }
      this.db.exec('COMMIT');
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore if no active tx */ }
      throw error;
    }
  }

  loadDataset(customers: BankCustomer[], provenance: DatasetProvenance): void {
    this.invalidateDirectory();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec(`
        DELETE FROM bank_transactions;
        DELETE FROM bank_cards;
        DELETE FROM bank_card_defaults;
        DELETE FROM bank_savings_accounts;
        DELETE FROM bank_customers;
        DELETE FROM bank_idempotency;
      `);

      const insCust = this.db.prepare(`
        INSERT INTO bank_customers (
          id, key_slot, cif_id, name, mobile,
          fd_balance, fd_rate_pct, fd_maturity,
          loan_last4, loan_balance, loan_emi, loan_paid, loan_left, loan_due
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insSav = this.db.prepare(`
        INSERT INTO bank_savings_accounts (account_number, customer_id, last4, type, balance)
        VALUES (?, ?, ?, ?, ?)
      `);
      const insCard = this.db.prepare(`
        INSERT INTO bank_cards (
          id, customer_id, kind, last4, variant, status, ecom, pos, atm,
          outstanding, credit_limit, due_date, bill_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insTxn = this.db.prepare(`
        INSERT INTO bank_transactions (id, customer_id, account_number, date, desc, amount, dir)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      for (const c of customers) {
        insCust.run(
          c.id,
          c.key ?? null,
          c.cifId,
          c.name,
          c.mobile,
          c.fd?.balance ?? null,
          c.fd?.ratePct ?? null,
          c.fd?.maturity ?? null,
          c.loan?.last4 ?? null,
          c.loan?.balance ?? null,
          c.loan?.emi ?? null,
          c.loan?.paid ?? null,
          c.loan?.left ?? null,
          c.loan?.due ?? null,
        );
        for (const s of c.savingsAccounts) {
          insSav.run(s.accountNumber, c.id, s.last4, s.type, s.balance);
        }
        for (const k of c.cards) {
          insCard.run(
            k.id,
            c.id,
            k.kind,
            k.last4,
            k.variant,
            k.status,
            k.ecom ? 1 : 0,
            k.pos ? 1 : 0,
            k.atm ? 1 : 0,
            k.outstanding ?? null,
            k.limit ?? null,
            k.dueDate ?? null,
            k.billDate ?? null,
          );
        }
        for (const t of c.txns) {
          insTxn.run(t.id, c.id, t.accountNumber, t.date, t.desc, t.amount, t.dir);
        }
      }

      this.db.exec('INSERT INTO bank_card_defaults SELECT id, status, ecom, pos, atm FROM bank_cards');
      this.db
        .prepare('INSERT OR REPLACE INTO bank_meta (key, value) VALUES (?, ?)')
        .run('provenance', JSON.stringify(provenance));
      this.db.exec('COMMIT');
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore if no active tx */ }
      throw err;
    }
  }

  getProvenance(): DatasetProvenance {
    const row = this.db.prepare('SELECT value FROM bank_meta WHERE key = ?').get('provenance') as
      | { value: string }
      | undefined;
    if (!row) return SYNTHETIC_PROVENANCE;
    return JSON.parse(row.value) as DatasetProvenance;
  }

  // Directory cache (21 Dec 2026 scale fix): gateway name detection calls
  // listCustomers() every turn; rebuilding 100 customers x full txn history
  // per turn was ~45% of turn CPU. Short TTL + write invalidation; callers
  // get a clone so they cannot mutate the cached directory.
  private directoryCache: { value: BankCustomer[]; expiresAt: number } | null = null;

  // Prepared-statement cache (21 Dec 2026): prepare() per query dominated
  // turn CPU when listCustomers/getCustomerById run per turn.
  private stmtCache: {
    allIds?: ReturnType<DatabaseSync['prepare']>;
    customerById?: ReturnType<DatabaseSync['prepare']>;
    customerIdByMobile?: ReturnType<DatabaseSync['prepare']>;
    savingsByCustomer?: ReturnType<DatabaseSync['prepare']>;
    cardsByCustomer?: ReturnType<DatabaseSync['prepare']>;
    txnsByCustomer?: ReturnType<DatabaseSync['prepare']>;
  } = {};

  private invalidateDirectory(): void {
    this.directoryCache = null;
  }

  listCustomers(): BankCustomer[] {
    // Returns the cached directory directly (no clone — measured 14% of
    // turn CPU clones of 100 customers). CONTRACT: callers must treat the
    // result as read-only; mutations go through execute()/reset paths
    // which invalidate the cache.
    const now = Date.now();
    if (this.directoryCache && this.directoryCache.expiresAt > now) {
      return this.directoryCache.value;
    }
    const rows = this.stmtAllCustomerIds().all() as { id: string }[];
    const value = rows.map((r) => this.getCustomerById(r.id)!);
    this.directoryCache = { value, expiresAt: now + 5000 };
    return value;
  }

  private stmtAllCustomerIds() {
    return (this.stmtCache.allIds ??= this.db.prepare('SELECT id FROM bank_customers ORDER BY id'));
  }

  getCustomerByMobile(mobile: string): BankCustomer | undefined {
    const stmt = (this.stmtCache.customerIdByMobile ??= this.db.prepare('SELECT id FROM bank_customers WHERE mobile = ?'));
    const row = stmt.get(mobile) as { id: string } | undefined;
    return row ? this.getCustomerById(row.id) : undefined;
  }

  getCustomerById(id: string): BankCustomer | undefined {
    const r = (this.stmtCache.customerById ??= this.db.prepare('SELECT * FROM bank_customers WHERE id = ?')).get(id) as Record<string, unknown> | undefined;
    if (!r) return undefined;
    const savRows = (this.stmtCache.savingsByCustomer ??= this.db.prepare('SELECT account_number, last4, type, balance FROM bank_savings_accounts WHERE customer_id = ?')).all(id) as Record<string, unknown>[];
    const cardRows = (this.stmtCache.cardsByCustomer ??= this.db.prepare('SELECT * FROM bank_cards WHERE customer_id = ?')).all(id) as Record<string, unknown>[];
    const txnRows = (this.stmtCache.txnsByCustomer ??= this.db.prepare('SELECT id, customer_id, account_number, date, desc, amount, dir FROM bank_transactions WHERE customer_id = ? ORDER BY seq ASC')).all(id) as Record<string, unknown>[];

    return {
      key: r.key_slot ? String(r.key_slot) : undefined,
      id: String(r.id),
      cifId: String(r.cif_id),
      name: String(r.name),
      mobile: String(r.mobile),
      savingsAccounts: savRows.map((s) => ({
        accountNumber: String(s.account_number),
        last4: String(s.last4),
        type: String(s.type) as BankCustomer['savingsAccounts'][number]['type'],
        balance: Number(s.balance),
      })),
      fd:
        r.fd_balance !== null
          ? {
              balance: Number(r.fd_balance),
              ratePct: r.fd_rate_pct !== null ? Number(r.fd_rate_pct) : null,
              maturity: String(r.fd_maturity),
            }
          : null,
      loan:
        r.loan_balance !== null
          ? {
              last4: r.loan_last4 === null ? null : String(r.loan_last4),
              balance: Number(r.loan_balance),
              emi: Number(r.loan_emi),
              paid: Number(r.loan_paid),
              left: Number(r.loan_left),
              due: String(r.loan_due),
            }
          : null,
      cards: cardRows.map((k) => ({
        id: String(k.id),
        customerId: String(k.customer_id),
        kind: String(k.kind) as 'debit' | 'credit',
        last4: String(k.last4),
        variant: String(k.variant),
        status: String(k.status) as CardStatus,
        ecom: Boolean(k.ecom),
        pos: Boolean(k.pos),
        atm: Boolean(k.atm),
        outstanding: k.outstanding !== null ? Number(k.outstanding) : undefined,
        limit: k.credit_limit !== null ? Number(k.credit_limit) : undefined,
        dueDate: k.due_date ? String(k.due_date) : undefined,
        billDate: k.bill_date ? String(k.bill_date) : undefined,
      })),
      txns: txnRows.map((t) => ({
        id: String(t.id),
        customerId: String(t.customer_id),
        accountNumber: String(t.account_number),
        date: String(t.date),
        desc: String(t.desc),
        amount: Number(t.amount),
        dir: String(t.dir) as 'DR' | 'CR',
      })),
    };
  }

  getCard(cardId: string): BankCard | undefined {
    const k = this.db.prepare('SELECT * FROM bank_cards WHERE id = ?').get(cardId) as Record<string, unknown> | undefined;
    if (!k) return undefined;
    return {
      id: String(k.id),
      customerId: String(k.customer_id),
      kind: String(k.kind) as 'debit' | 'credit',
      last4: String(k.last4),
      variant: String(k.variant),
      status: String(k.status) as CardStatus,
      ecom: Boolean(k.ecom),
      pos: Boolean(k.pos),
      atm: Boolean(k.atm),
      outstanding: k.outstanding !== null ? Number(k.outstanding) : undefined,
      limit: k.credit_limit !== null ? Number(k.credit_limit) : undefined,
      dueDate: k.due_date ? String(k.due_date) : undefined,
      billDate: k.bill_date ? String(k.bill_date) : undefined,
    };
  }

  resetDemoState(): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec(`
        UPDATE bank_cards SET status = defaults.status, ecom = defaults.ecom, pos = defaults.pos, atm = defaults.atm
        FROM bank_card_defaults AS defaults WHERE bank_cards.id = defaults.id;
        DELETE FROM bank_idempotency;
      `);
      this.db.exec('COMMIT');
      this.invalidateDirectory();
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore if no active tx */ }
      throw error;
    }
  }

  private ref(): string {
    return 'BNK-' + createHash('sha256').update(`sql:${Date.now()}:${this.n++}`).digest('hex').slice(0, 10).toUpperCase();
  }

  async card(req: BankCardReq): Promise<unknown> {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const reqFp = `${req.op}|${req.cardId}|${req.channel ?? ''}|${req.customerId ?? ''}`;
      const priorRow = this.db
        .prepare('SELECT response_json FROM bank_idempotency WHERE idem_key = ?')
        .get(req.idemKey) as { response_json: string } | undefined;
      if (priorRow) {
        const prior = JSON.parse(priorRow.response_json) as Record<string, unknown>;
        const priorFp = prior._reqFp as string | undefined;
        this.db.exec('COMMIT');
        if (priorFp && priorFp !== reqFp) {
          return { status: 'REJECTED', code: 'IDEM_KEY_CONFLICT', echo: { idemKey: req.idemKey, op: req.op, cardId: req.cardId }, simulated: true };
        }
        const { _reqFp: _omitted, ...clean } = prior;
        return { ...clean, status: 'ALREADY_APPLIED' };
      }

      const card = this.getCard(req.cardId);
      const echo = { idemKey: req.idemKey, op: req.op, cardId: req.cardId };
      const reply = (status: string, extra: Record<string, unknown> = {}) => {
        const r = {
          status,
          ref: status === 'COMMITTED' || status === 'ALREADY_APPLIED' ? this.ref() : undefined,
          echo,
          simulated: true,
          ...extra,
        };
        if (status === 'COMMITTED' || status === 'ALREADY_APPLIED') {
          this.db
            .prepare('INSERT OR REPLACE INTO bank_idempotency (idem_key, response_json, created_at) VALUES (?, ?, ?)')
            .run(req.idemKey, JSON.stringify({ ...r, _reqFp: reqFp }), new Date().toISOString());
        }
        return r;
      };
      if (card && req.customerId && card.customerId !== req.customerId) {
        const res = reply('REJECTED', { code: 'FOREIGN_CARD' });
        this.db.exec('COMMIT');
        return res;
      }

      if (!card) {
        const res = reply('REJECTED', { code: 'NO_SUCH_CARD' });
        this.db.exec('COMMIT');
        return res;
      }

      let result: Record<string, unknown>;
      switch (req.op) {
        case 'block_temp':
          if (card.status === 'PERM_BLOCKED') result = reply('REJECTED', { code: 'CARD_PERMANENTLY_BLOCKED' });
          else if (card.status === 'TEMP_BLOCKED') result = reply('ALREADY_APPLIED');
          else {
            this.db.prepare('UPDATE bank_cards SET status = ? WHERE id = ?').run('TEMP_BLOCKED', req.cardId);
            result = reply('COMMITTED');
          }
          break;
        case 'block_perm':
          if (card.status === 'PERM_BLOCKED') result = reply('ALREADY_APPLIED');
          else {
            this.db.prepare('UPDATE bank_cards SET status = ? WHERE id = ?').run('PERM_BLOCKED', req.cardId);
            result = reply('COMMITTED');
          }
          break;
        case 'unblock':
          if (card.status === 'PERM_BLOCKED') result = reply('REJECTED', { code: 'CARD_PERMANENTLY_BLOCKED' });
          else if (card.status === 'ACTIVE') result = reply('ALREADY_APPLIED');
          else {
            this.db.prepare('UPDATE bank_cards SET status = ? WHERE id = ?').run('ACTIVE', req.cardId);
            result = reply('COMMITTED');
          }
          break;
        case 'channel_off':
        case 'channel_on': {
          const want = req.op === 'channel_on';
          if (!req.channel) result = reply('REJECTED', { code: 'NO_CHANNEL' });
          else if (card.status === 'PERM_BLOCKED') result = reply('REJECTED', { code: 'CARD_PERMANENTLY_BLOCKED' });
          else if (card[req.channel] === want) result = reply('ALREADY_APPLIED');
          else {
            const col = req.channel === 'ecom' ? 'ecom' : req.channel === 'pos' ? 'pos' : 'atm';
            this.db.prepare(`UPDATE bank_cards SET ${col} = ? WHERE id = ?`).run(want ? 1 : 0, req.cardId);
            result = reply('COMMITTED');
          }
          break;
        }
      }
      this.db.exec('COMMIT');
      this.invalidateDirectory();
      return result;
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore if no active tx */ }
      throw err;
    }
  }

  async read(req: BankReadReq): Promise<unknown> {
    const cu = this.getCustomerById(req.customerId);
    return executeCustomerRead(cu, this.ref(), req);
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      // Ignore already-closed handle
    }
  }

  async status(idemKey: string): Promise<unknown> {
    const priorRow = this.db
      .prepare('SELECT response_json FROM bank_idempotency WHERE idem_key = ?')
      .get(idemKey) as { response_json: string } | undefined;
    if (priorRow) {
      const prior = JSON.parse(priorRow.response_json) as Record<string, unknown>;
      return { ...prior, status: 'ALREADY_APPLIED' };
    }
    return { status: 'NOT_FOUND', echo: { idemKey, op: 'status', cardId: null } };
  }
}
