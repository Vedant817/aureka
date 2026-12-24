import { createHash } from 'node:crypto';
import pg from 'pg';
import { generateSyntheticDataset } from './generator.ts';
import { executeCustomerRead } from './mockBank.ts';
import type { BankCard, BankCardReq, BankCustomer, BankReadReq, CardStatus, DatasetProvenance } from './types.ts';

/**
 * Postgres-backed Mock Core Bank (21 Dec 2026 scale-out): same BankClient
 * + directory/provenance/reset ports as SqliteMockBank, behind the same
 * adapter contract. Writes run in real transactions (idempotency check +
 * card row lock + update + idempotency record commit atomically);
 * synchronous getters serve an in-memory cache loaded at init and
 * refreshed after this instance's writes and on async reads — another
 * instance's writes become visible here on its next read()/execute()
 * refresh or cache reload, not instantly in sync getters (documented).
 */
export class PgMockBank {
  private pool: pg.Pool;
  private customers = new Map<string, BankCustomer>();
  private cards = new Map<string, BankCard>();
  private provenance: DatasetProvenance | null = null;
  private n = 0;
  private ready = false;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: 30000 });
    this.pool.on('error', (err: unknown) => {
      console.error('[pg-bank] pool error (kept serving):', err instanceof Error ? err.message : String(err));
    });
  }

  async init(): Promise<this> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS bank_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS bank_customers (
        id TEXT PRIMARY KEY, key_slot TEXT, cif_id TEXT NOT NULL, name TEXT NOT NULL,
        mobile TEXT NOT NULL UNIQUE, fd_balance DOUBLE PRECISION, fd_rate_pct DOUBLE PRECISION,
        fd_maturity TEXT, loan_last4 TEXT, loan_balance DOUBLE PRECISION, loan_emi DOUBLE PRECISION,
        loan_paid INTEGER, loan_left INTEGER, loan_due TEXT
      );
      CREATE TABLE IF NOT EXISTS bank_savings_accounts (
        account_number TEXT PRIMARY KEY, customer_id TEXT NOT NULL, last4 TEXT NOT NULL,
        type TEXT NOT NULL, balance DOUBLE PRECISION NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bank_cards (
        id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, kind TEXT NOT NULL, last4 TEXT NOT NULL,
        variant TEXT NOT NULL, status TEXT NOT NULL, ecom INTEGER NOT NULL, pos INTEGER NOT NULL,
        atm INTEGER NOT NULL, outstanding DOUBLE PRECISION, credit_limit DOUBLE PRECISION,
        due_date TEXT, bill_date TEXT
      );
      CREATE TABLE IF NOT EXISTS bank_card_defaults (
        id TEXT PRIMARY KEY, status TEXT NOT NULL, ecom INTEGER NOT NULL, pos INTEGER NOT NULL, atm INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bank_transactions (
        seq SERIAL PRIMARY KEY, id TEXT NOT NULL, customer_id TEXT NOT NULL, account_number TEXT NOT NULL,
        date TEXT NOT NULL, "desc" TEXT NOT NULL, amount DOUBLE PRECISION NOT NULL, dir TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bank_idempotency (
        idem_key TEXT PRIMARY KEY, response_json TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_bank_savings_customer ON bank_savings_accounts (customer_id);
      CREATE INDEX IF NOT EXISTS idx_bank_cards_customer ON bank_cards (customer_id);
      CREATE INDEX IF NOT EXISTS idx_bank_txns_customer ON bank_transactions (customer_id);
    `);
    const count = await this.pool.query('SELECT COUNT(*) AS cnt FROM bank_customers');
    if (Number(count.rows[0].cnt) === 0) {
      const generated = generateSyntheticDataset();
      await this.loadDataset(generated.customers, generated.provenance);
    } else {
      await this.pool.query('INSERT INTO bank_card_defaults (id, status, ecom, pos, atm) SELECT id, status, ecom, pos, atm FROM bank_cards ON CONFLICT (id) DO NOTHING');
      await this.reloadAll();
    }
    this.ready = true;
    return this;
  }

  private assertReady(): void {
    if (!this.ready) throw new Error('PgMockBank not initialized (await init() first)');
  }

  private ref(): string {
    return 'BNK-' + createHash('sha256').update(`pg:${Date.now()}:${this.n++}`).digest('hex').slice(0, 10).toUpperCase();
  }

  private async reloadAll(): Promise<void> {
    const [custRes, savRes, cardRes, txnRes, metaRes] = await Promise.all([
      this.pool.query('SELECT * FROM bank_customers'),
      this.pool.query('SELECT * FROM bank_savings_accounts'),
      this.pool.query('SELECT * FROM bank_cards'),
      this.pool.query('SELECT * FROM bank_transactions ORDER BY seq ASC'),
      this.pool.query("SELECT value FROM bank_meta WHERE key = 'provenance'"),
    ]);
    const byId = new Map<string, BankCustomer>();
    for (const r of custRes.rows) {
      byId.set(String(r.id), {
        key: r.key_slot ? String(r.key_slot) : undefined,
        id: String(r.id),
        cifId: String(r.cif_id),
        name: String(r.name),
        mobile: String(r.mobile),
        savingsAccounts: [],
        fd: r.fd_balance !== null ? { balance: Number(r.fd_balance), ratePct: r.fd_rate_pct !== null ? Number(r.fd_rate_pct) : null, maturity: String(r.fd_maturity) } : null,
        loan: r.loan_balance !== null ? { last4: r.loan_last4 === null ? null : String(r.loan_last4), balance: Number(r.loan_balance), emi: Number(r.loan_emi), paid: Number(r.loan_paid), left: Number(r.loan_left), due: String(r.loan_due) } : null,
        cards: [],
        txns: [],
      });
    }
    for (const r of savRes.rows) {
      byId.get(String(r.customer_id))?.savingsAccounts.push({
        accountNumber: String(r.account_number),
        last4: String(r.last4),
        type: String(r.type) as BankCustomer['savingsAccounts'][number]['type'],
        balance: Number(r.balance),
      });
    }
    const cards = new Map<string, BankCard>();
    for (const r of cardRes.rows) {
      const card: BankCard = {
        id: String(r.id),
        customerId: String(r.customer_id),
        kind: String(r.kind) as 'debit' | 'credit',
        last4: String(r.last4),
        variant: String(r.variant),
        status: String(r.status) as CardStatus,
        ecom: Boolean(r.ecom),
        pos: Boolean(r.pos),
        atm: Boolean(r.atm),
        outstanding: r.outstanding !== null ? Number(r.outstanding) : undefined,
        limit: r.credit_limit !== null ? Number(r.credit_limit) : undefined,
        dueDate: r.due_date ? String(r.due_date) : undefined,
        billDate: r.bill_date ? String(r.bill_date) : undefined,
      };
      cards.set(card.id, card);
      byId.get(card.customerId)?.cards.push(card);
    }
    for (const r of txnRes.rows) {
      byId.get(String(r.customer_id))?.txns.push({
        id: String(r.id),
        customerId: String(r.customer_id),
        accountNumber: String(r.account_number),
        date: String(r.date),
        desc: String(r.desc),
        amount: Number(r.amount),
        dir: String(r.dir) as 'DR' | 'CR',
      });
    }
    this.customers = byId;
    this.cards = cards;
    this.provenance = metaRes.rows[0] ? (JSON.parse(String(metaRes.rows[0].value)) as DatasetProvenance) : null;
  }

  async loadDataset(customers: BankCustomer[], provenance: DatasetProvenance): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(424242)');
      await client.query('DELETE FROM bank_transactions');
      await client.query('DELETE FROM bank_cards');
      await client.query('DELETE FROM bank_card_defaults');
      await client.query('DELETE FROM bank_savings_accounts');
      await client.query('DELETE FROM bank_customers');
      await client.query('DELETE FROM bank_idempotency');
      for (const c of customers) {
        await client.query(
          'INSERT INTO bank_customers (id, key_slot, cif_id, name, mobile, fd_balance, fd_rate_pct, fd_maturity, loan_last4, loan_balance, loan_emi, loan_paid, loan_left, loan_due) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
          [c.id, c.key ?? null, c.cifId, c.name, c.mobile, c.fd?.balance ?? null, c.fd?.ratePct ?? null, c.fd?.maturity ?? null, c.loan?.last4 ?? null, c.loan?.balance ?? null, c.loan?.emi ?? null, c.loan?.paid ?? null, c.loan?.left ?? null, c.loan?.due ?? null],
        );
        for (const s of c.savingsAccounts) {
          await client.query('INSERT INTO bank_savings_accounts (account_number, customer_id, last4, type, balance) VALUES ($1,$2,$3,$4,$5)', [s.accountNumber, c.id, s.last4, s.type, s.balance]);
        }
        for (const k of c.cards) {
          await client.query(
            'INSERT INTO bank_cards (id, customer_id, kind, last4, variant, status, ecom, pos, atm, outstanding, credit_limit, due_date, bill_date) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
            [k.id, c.id, k.kind, k.last4, k.variant, k.status, k.ecom ? 1 : 0, k.pos ? 1 : 0, k.atm ? 1 : 0, k.outstanding ?? null, k.limit ?? null, k.dueDate ?? null, k.billDate ?? null],
          );
        }
        for (const t of c.txns) {
          await client.query('INSERT INTO bank_transactions (id, customer_id, account_number, date, "desc", amount, dir) VALUES ($1,$2,$3,$4,$5,$6,$7)', [t.id, c.id, t.accountNumber, t.date, t.desc, t.amount, t.dir]);
        }
      }
      await client.query('INSERT INTO bank_card_defaults (id, status, ecom, pos, atm) SELECT id, status, ecom, pos, atm FROM bank_cards');
      await client.query('INSERT INTO bank_meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', ['provenance', JSON.stringify(provenance)]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.reloadAll();
    this.provenance = provenance;
  }

  getProvenance(): DatasetProvenance {
    this.assertReady();
    if (!this.provenance) throw new Error('PgMockBank provenance unavailable');
    return this.provenance;
  }

  listCustomers(): BankCustomer[] {
    this.assertReady();
    return [...this.customers.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  getCustomerById(id: string): BankCustomer | undefined {
    this.assertReady();
    return this.customers.get(id);
  }

  getCustomerByMobile(mobile: string): BankCustomer | undefined {
    this.assertReady();
    for (const c of this.customers.values()) if (c.mobile === mobile) return c;
    return undefined;
  }

  getCard(cardId: string): BankCard | undefined {
    this.assertReady();
    return this.cards.get(cardId);
  }

  async card(req: BankCardReq): Promise<unknown> {
    this.assertReady();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const reqFp = `${req.op}|${req.cardId}|${req.channel ?? ''}|${req.customerId ?? ''}`;
      const prior = await client.query('SELECT response_json FROM bank_idempotency WHERE idem_key = $1 FOR UPDATE', [req.idemKey]);
      if (prior.rows[0]) {
        const parsed = JSON.parse(String(prior.rows[0].response_json)) as Record<string, unknown>;
        const priorFp = parsed._reqFp as string | undefined;
        await client.query('COMMIT');
        if (priorFp && priorFp !== reqFp) {
          return { status: 'REJECTED', code: 'IDEM_KEY_CONFLICT', echo: { idemKey: req.idemKey, op: req.op, cardId: req.cardId }, simulated: true };
        }
        const { _reqFp: _omitted, ...clean } = parsed;
        return { ...clean, status: 'ALREADY_APPLIED' };
      }
      const cardRes = await client.query('SELECT * FROM bank_cards WHERE id = $1 FOR UPDATE', [req.cardId]);
      const echo = { idemKey: req.idemKey, op: req.op, cardId: req.cardId };
      const reply = (status: string, extra: Record<string, unknown> = {}) => ({
        status,
        ref: status === 'COMMITTED' || status === 'ALREADY_APPLIED' ? this.ref() : undefined,
        echo,
        simulated: true,
        ...extra,
      });
      const record = async (r: Record<string, unknown>) => {
        if (r.status === 'COMMITTED' || r.status === 'ALREADY_APPLIED') {
          await client.query('INSERT INTO bank_idempotency (idem_key, response_json, created_at) VALUES ($1, $2, $3) ON CONFLICT (idem_key) DO NOTHING', [req.idemKey, JSON.stringify({ ...r, _reqFp: reqFp }), new Date().toISOString()]);
        }
        return r;
      };
      if (!cardRes.rows[0]) {
        const res = await record(reply('REJECTED', { code: 'NO_SUCH_CARD' }));
        await client.query('COMMIT');
        return res;
      }
      const card = cardRes.rows[0] as Record<string, unknown>;
      if (req.customerId && String(card.customer_id) !== req.customerId) {
        const res = reply('REJECTED', { code: 'FOREIGN_CARD' });
        await client.query('COMMIT');
        return res;
      }
      const status = String(card.status);
      let result: Record<string, unknown>;
      switch (req.op) {
        case 'block_temp':
          if (status === 'PERM_BLOCKED') result = reply('REJECTED', { code: 'CARD_PERMANENTLY_BLOCKED' });
          else if (status === 'TEMP_BLOCKED') result = reply('ALREADY_APPLIED');
          else { await client.query('UPDATE bank_cards SET status = $1 WHERE id = $2', ['TEMP_BLOCKED', req.cardId]); result = reply('COMMITTED'); }
          break;
        case 'block_perm':
          if (status === 'PERM_BLOCKED') result = reply('ALREADY_APPLIED');
          else { await client.query('UPDATE bank_cards SET status = $1 WHERE id = $2', ['PERM_BLOCKED', req.cardId]); result = reply('COMMITTED'); }
          break;
        case 'unblock':
          if (status === 'PERM_BLOCKED') result = reply('REJECTED', { code: 'CARD_PERMANENTLY_BLOCKED' });
          else if (status === 'ACTIVE') result = reply('ALREADY_APPLIED');
          else { await client.query('UPDATE bank_cards SET status = $1 WHERE id = $2', ['ACTIVE', req.cardId]); result = reply('COMMITTED'); }
          break;
        case 'channel_off':
        case 'channel_on': {
          const want = req.op === 'channel_on';
          if (!req.channel) result = reply('REJECTED', { code: 'NO_CHANNEL' });
          else if (status === 'PERM_BLOCKED') result = reply('REJECTED', { code: 'CARD_PERMANENTLY_BLOCKED' });
          else if (Boolean(card[req.channel]) === want) result = reply('ALREADY_APPLIED');
          else {
            const col = req.channel === 'ecom' ? 'ecom' : req.channel === 'pos' ? 'pos' : 'atm';
            await client.query(`UPDATE bank_cards SET ${col} = $1 WHERE id = $2`, [want ? 1 : 0, req.cardId]);
            result = reply('COMMITTED');
          }
          break;
        }
        default:
          result = reply('REJECTED', { code: 'UNSUPPORTED_OP' });
      }
      const recorded = await record(result);
      await client.query('COMMIT');
      await this.reloadAll().catch(() => undefined);
      return recorded;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async read(req: BankReadReq): Promise<unknown> {
    this.assertReady();
    await this.reloadAll().catch(() => undefined);
    return executeCustomerRead(this.customers.get(req.customerId), this.ref(), req);
  }

  async status(idemKey: string): Promise<unknown> {
    this.assertReady();
    const res = await this.pool.query('SELECT response_json FROM bank_idempotency WHERE idem_key = $1', [idemKey]);
    if (res.rows[0]) {
      const prior = JSON.parse(String(res.rows[0].response_json)) as Record<string, unknown>;
      return { ...prior, status: 'ALREADY_APPLIED' };
    }
    return { status: 'NOT_FOUND', echo: { idemKey, op: 'status', cardId: null } };
  }

  resetDemoState(): void {
    // Port is synchronous; PG reset runs async and refreshes the cache when
    // done (documented semantics for the PG backend).
    void this.resetDemoStateAsync().catch((err) => {
      console.error('[pg-bank] resetDemoState failed:', err instanceof Error ? err.message : String(err));
    });
  }

  async resetDemoStateAsync(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`
        UPDATE bank_cards SET status = d.status, ecom = d.ecom, pos = d.pos, atm = d.atm
        FROM bank_card_defaults AS d WHERE bank_cards.id = d.id
      `);
      await client.query('DELETE FROM bank_idempotency');
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await this.reloadAll();
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
