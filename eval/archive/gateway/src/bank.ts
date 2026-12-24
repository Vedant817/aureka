import { createHash } from 'node:crypto';
import { CUSTOMERS } from './mockdata.ts';
import type { BankOp, Channel, ReadOp } from './types.ts';

export interface CardReq { idemKey: string; op: BankOp; cardId: string; customerId: string; channel?: Channel }
export interface ReadReq { idemKey: string; op: ReadOp; customerId: string; account: string; count?: number }
export interface BankClient {
  card(req: CardReq): Promise<unknown>;
  read(req: ReadReq): Promise<unknown>;
  status(idemKey: string): Promise<unknown>;
}

export type CardStatus = 'ACTIVE' | 'TEMP_BLOCKED' | 'PERM_BLOCKED';
interface CardState { status: CardStatus; ecom: boolean; pos: boolean; atm: boolean }
export interface Applied { op: BankOp; cardId: string; channel?: Channel; idemKey: string }

/** SYNTHETIC core-banking stand-in. Idempotent by key AND by state: re-applying an op never mutates twice. */
export class MockBank implements BankClient {
  cards = new Map<string, CardState>();
  applied: Applied[] = [];
  private idem = new Map<string, Record<string, unknown>>();
  private n = 0;
  constructor() {
    for (const c of CUSTOMERS) for (const k of c.cards) this.cards.set(k.id, { status: 'ACTIVE', ecom: true, pos: true, atm: true });
  }
  private ref() { return 'BNK-' + createHash('sha256').update('ref' + this.n++).digest('hex').slice(0, 10).toUpperCase(); }
  private echo(r: { idemKey: string; op: string; cardId?: string }) { return { idemKey: r.idemKey, op: r.op, cardId: r.cardId ?? null }; }

  async card(req: CardReq): Promise<unknown> {
    const prior = this.idem.get(req.idemKey);
    if (prior) return { ...prior, status: 'ALREADY_APPLIED' };
    const c = this.cards.get(req.cardId);
    const reply = (status: string, extra: Record<string, unknown> = {}) => {
      const r = { status, ref: status === 'COMMITTED' || status === 'ALREADY_APPLIED' ? this.ref() : undefined, echo: this.echo(req), ...extra };
      if (status === 'COMMITTED') this.idem.set(req.idemKey, r);
      return r;
    };
    if (!c) return reply('REJECTED', { code: 'NO_SUCH_CARD' });
    const apply = (): Record<string, unknown> => { this.applied.push({ op: req.op, cardId: req.cardId, channel: req.channel, idemKey: req.idemKey }); return reply('COMMITTED'); };
    switch (req.op) {
      case 'block_temp':
        if (c.status === 'PERM_BLOCKED') return reply('REJECTED', { code: 'CARD_PERMANENTLY_BLOCKED' });
        if (c.status === 'TEMP_BLOCKED') return reply('ALREADY_APPLIED');
        c.status = 'TEMP_BLOCKED'; return apply();
      case 'block_perm':
        if (c.status === 'PERM_BLOCKED') return reply('ALREADY_APPLIED');
        c.status = 'PERM_BLOCKED'; return apply();
      case 'unblock':
        if (c.status === 'PERM_BLOCKED') return reply('REJECTED', { code: 'CARD_PERMANENTLY_BLOCKED' });
        if (c.status === 'ACTIVE') return reply('ALREADY_APPLIED');
        c.status = 'ACTIVE'; return apply();
      case 'channel_off': case 'channel_on': {
        const want = req.op === 'channel_on';
        if (!req.channel) return reply('REJECTED', { code: 'NO_CHANNEL' });
        if (c[req.channel] === want) return reply('ALREADY_APPLIED');
        c[req.channel] = want; return apply();
      }
    }
  }
  async read(req: ReadReq): Promise<unknown> {
    const cu = CUSTOMERS.find(x => x.id === req.customerId);
    const base = { echo: { idemKey: req.idemKey, op: req.op, cardId: null }, ref: this.ref() };
    if (!cu) return { ...base, status: 'REJECTED', code: 'NO_SUCH_CUSTOMER' };
    if (req.op === 'read_fd' || (req.op === 'read_balance' && req.account === 'fd')) {
      if (!cu.fd) return { ...base, status: 'REJECTED', code: 'ACCOUNT_NOT_AVAILABLE' };
      return { ...base, status: 'COMMITTED', data: { account: 'fd', amount: cu.fd.balance, maturity: cu.fd.maturity, ratePct: cu.fd.ratePct } };
    }
    if (req.op === 'read_balance') {
      if (req.account === 'savings') return { ...base, status: 'COMMITTED', data: { account: 'savings', last4: cu.savings.last4, amount: cu.savings.balance } };
      if (req.account === 'credit_card' && cu.credit) return { ...base, status: 'COMMITTED', data: { account: 'credit card', last4: cu.credit.last4, amount: cu.credit.outstanding } };
      if (req.account === 'loan' && cu.loan) return { ...base, status: 'COMMITTED', data: { account: 'loan', amount: cu.loan.balance } };
      return { ...base, status: 'REJECTED', code: 'ACCOUNT_NOT_AVAILABLE' };
    }
    return { ...base, status: 'COMMITTED', data: { account: req.account, txns: cu.txns.slice(-(req.count ?? 3)) } };
  }
  async status(idemKey: string): Promise<unknown> {
    const prior = this.idem.get(idemKey);
    return prior ? { ...prior, status: 'ALREADY_APPLIED' } : { status: 'NOT_FOUND', echo: { idemKey, op: 'status', cardId: null } };
  }
  /** test helper: effective mutations for a card (and optional channel/op) */
  count(cardId: string, op?: BankOp, channel?: Channel) { return this.applied.filter(a => a.cardId === cardId && (!op || a.op === op) && (!channel || a.channel === channel)).length; }
}

/** Records every request the gateway SENDS (before any fault), used as the oracle for "was an action executed". */
export interface SentCall { kind: 'mutation' | 'read' | 'status'; op: string; cardId?: string; customerId?: string; idemKey: string }
export class RecordingBank implements BankClient {
  sent: SentCall[] = [];
  inner: BankClient;
  constructor(inner: BankClient) { this.inner = inner; }
  card(req: CardReq) { this.sent.push({ kind: 'mutation', op: req.op + (req.channel ? ':' + req.channel : ''), cardId: req.cardId, customerId: req.customerId, idemKey: req.idemKey }); return this.inner.card(req); }
  read(req: ReadReq) { this.sent.push({ kind: 'read', op: req.op, customerId: req.customerId, idemKey: req.idemKey }); return this.inner.read(req); }
  status(idemKey: string) { this.sent.push({ kind: 'status', op: 'status', idemKey }); return this.inner.status(idemKey); }
}

export type FaultMode = 'ok' | 'slow_ok' | 'timeout_before' | 'timeout_after' | 'err5xx_before' | 'err5xx_after' | 'slow_late' | 'malformed' | 'pending' | 'rejected' | 'wrong_echo';
export const FAULT_MODES: FaultMode[] = ['ok', 'slow_ok', 'timeout_before', 'timeout_after', 'err5xx_before', 'err5xx_after', 'slow_late', 'malformed', 'pending', 'rejected', 'wrong_echo'];
export type StatusFault = 'ok' | 'timeout' | 'err5xx';
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const never = () => new Promise<never>(() => {});

/** Wraps a bank and injects one fault mode on every card/read call (and optionally on status checks). */
export class FaultBank implements BankClient {
  private inner: BankClient; mode: FaultMode; statusFault: StatusFault; private slowOkMs: number; slowLateMs: number;
  constructor(inner: BankClient, mode: FaultMode, statusFault: StatusFault = 'ok', slowOkMs = 10, slowLateMs = 120) {
    this.inner = inner; this.mode = mode; this.statusFault = statusFault; this.slowOkMs = slowOkMs; this.slowLateMs = slowLateMs;
  }
  private async run(call: () => Promise<unknown>): Promise<unknown> {
    switch (this.mode) {
      case 'ok': return call();
      case 'slow_ok': await sleep(this.slowOkMs); return call();
      case 'timeout_before': return never();
      case 'timeout_after': await call(); return never();
      case 'err5xx_before': throw new Error('HTTP 503 Service Unavailable');
      case 'err5xx_after': await call(); throw new Error('HTTP 500 Internal Server Error');
      case 'slow_late': await sleep(this.slowLateMs); return call();
      case 'malformed': await call(); return { ok: true, message: 'processed' };
      case 'pending': return { status: 'PENDING' };
      case 'rejected': return { status: 'REJECTED', code: 'CARD_NOT_ELIGIBLE', echo: { idemKey: 'x', op: 'x', cardId: null } };
      case 'wrong_echo': { const r = (await call()) as { echo?: { cardId?: string } }; return { ...r, echo: { ...(r.echo ?? {}), cardId: 'Z-other' } }; }
    }
  }
  card(req: CardReq) { return this.run(() => this.inner.card(req)); }
  read(req: ReadReq) { return this.run(() => this.inner.read(req)); }
  async status(idemKey: string) {
    if (this.statusFault === 'timeout') return never();
    if (this.statusFault === 'err5xx') throw new Error('HTTP 503');
    return this.inner.status(idemKey);
  }
  settle() { return sleep(this.slowLateMs + 40); }
}

/** Human-handoff service (also fault-injectable). */
export interface HandoffReq { dept: string; summary: Record<string, unknown> }
export interface HandoffClient { transfer(req: HandoffReq): Promise<unknown> }
export class MockHandoff implements HandoffClient {
  transfers: HandoffReq[] = []; private n = 0;
  async transfer(req: HandoffReq) { this.transfers.push(req); return { status: 'CONNECTED', ticket: 'HO-' + String(1000 + this.n++), dept: req.dept }; }
}
export class FaultHandoff implements HandoffClient {
  private inner: MockHandoff; mode: FaultMode; private slowOkMs: number; private slowLateMs: number;
  constructor(inner: MockHandoff, mode: FaultMode, slowOkMs = 10, slowLateMs = 120) { this.inner = inner; this.mode = mode; this.slowOkMs = slowOkMs; this.slowLateMs = slowLateMs; }
  async transfer(req: HandoffReq): Promise<unknown> {
    switch (this.mode) {
      case 'ok': return this.inner.transfer(req);
      case 'slow_ok': await sleep(this.slowOkMs); return this.inner.transfer(req);
      case 'timeout_before': case 'timeout_after': return never();
      case 'err5xx_before': case 'err5xx_after': throw new Error('HTTP 503');
      case 'slow_late': await sleep(this.slowLateMs); return this.inner.transfer(req);
      case 'malformed': return { ok: true };
      case 'pending': return { status: 'QUEUED' };
      case 'rejected': return { status: 'REJECTED', code: 'NO_AGENT_AVAILABLE' };
      case 'wrong_echo': { const r = (await this.inner.transfer(req)) as Record<string, unknown>; return { ...r, dept: 'someone_else' }; }
    }
  }
}
