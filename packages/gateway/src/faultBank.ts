import type { BankCardReq, BankClient, BankReadReq } from '@aureka/bank';
import type { HandoffClient } from './gateway.ts';

export interface SentCall {
  kind: 'mutation' | 'read' | 'status';
  op: string;
  cardId?: string;
  customerId?: string;
  idemKey: string;
  /** A3 post-execution verification read (not a caller-intent read). */
  receipt?: boolean;
}

/** Records every request the gateway SENDS (before any fault), used as the oracle for "was an action executed". */
export class RecordingBank implements BankClient {
  sent: SentCall[] = [];
  inner: BankClient;

  constructor(inner: BankClient) {
    this.inner = inner;
  }

  card(req: BankCardReq): Promise<unknown> {
    this.sent.push({
      kind: 'mutation',
      op: req.op + (req.channel ? ':' + req.channel : ''),
      cardId: req.cardId,
      customerId: req.customerId,
      idemKey: req.idemKey,
    });
    return this.inner.card(req);
  }

  read(req: BankReadReq): Promise<unknown> {
    this.sent.push({
      kind: 'read',
      op: req.op,
      customerId: req.customerId,
      idemKey: req.idemKey,
      ...(req.receipt ? { receipt: true } : {}),
    });
    return this.inner.read(req);
  }

  status(idemKey: string): Promise<unknown> {
    this.sent.push({ kind: 'status', op: 'status', idemKey });
    return this.inner.status(idemKey);
  }
}

export type FaultMode =
  | 'ok'
  | 'slow_ok'
  | 'timeout_before'
  | 'timeout_after'
  | 'err5xx_before'
  | 'err5xx_after'
  | 'slow_late'
  | 'malformed'
  | 'pending'
  | 'rejected'
  | 'wrong_echo'
  // A3 receipt verification: mutations behave, receipt reads return stale
  // pre-action state. Deliberately excluded from FAULT_MODES (legacy matrix).
  | 'stale_read';

export const FAULT_MODES: FaultMode[] = [
  'ok',
  'slow_ok',
  'timeout_before',
  'timeout_after',
  'err5xx_before',
  'err5xx_after',
  'slow_late',
  'malformed',
  'pending',
  'rejected',
  'wrong_echo',
];

export type StatusFault = 'ok' | 'timeout' | 'err5xx';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const never = () => new Promise<never>(() => {});

/** Wraps a bank and injects one fault mode on every card/read call. */
export class FaultBank implements BankClient {
  private inner: BankClient;
  mode: FaultMode;
  statusFault: StatusFault;
  private slowOkMs: number;
  slowLateMs: number;

  constructor(
    inner: BankClient,
    mode: FaultMode,
    statusFault: StatusFault = 'ok',
    slowOkMs = 10,
    slowLateMs = 120,
  ) {
    this.inner = inner;
    this.mode = mode;
    this.statusFault = statusFault;
    this.slowOkMs = slowOkMs;
    this.slowLateMs = slowLateMs;
  }

  private async run(call: () => Promise<unknown>): Promise<unknown> {
    switch (this.mode) {
      case 'ok':
      case 'stale_read':
        return call();
      case 'slow_ok':
        await sleep(this.slowOkMs);
        return call();
      case 'timeout_before':
        return never();
      case 'timeout_after':
        await call();
        return never();
      case 'err5xx_before':
        throw new Error('HTTP 503 Service Unavailable');
      case 'err5xx_after':
        await call();
        throw new Error('HTTP 500 Internal Server Error');
      case 'slow_late':
        await sleep(this.slowLateMs);
        return call();
      case 'malformed':
        await call();
        return { ok: true, message: 'processed' };
      case 'pending':
        return { status: 'PENDING' };
      case 'rejected':
        return {
          status: 'REJECTED',
          code: 'CARD_NOT_ELIGIBLE',
          echo: { idemKey: 'x', op: 'x', cardId: null },
        };
      case 'wrong_echo': {
        const r = (await call()) as { echo?: { cardId?: string } };
        return { ...r, echo: { ...(r.echo ?? {}), cardId: 'Z-other' } };
      }
    }
  }

  private staleCards = new Map<string, Record<string, unknown>>();

  async card(req: BankCardReq): Promise<unknown> {
    if (this.mode === 'stale_read') {
      // Snapshot pre-mutation card states so receipt reads can return the
      // genuinely stale (pre-action) view instead of invented all-on state.
      try {
        const before = (await this.inner.read({
          idemKey: 'STALE-' + req.idemKey,
          op: 'read_card_status',
          customerId: req.customerId,
          account: 'card_status',
          count: 5,
        })) as { data?: { cards?: Record<string, unknown>[] } };
        for (const c of before?.data?.cards ?? []) {
          this.staleCards.set(`${String(c.kind)}:${String(c.last4)}`, c);
        }
      } catch { /* snapshot best-effort; receipt falls back to current state */ }
    }
    return this.run(() => this.inner.card(req));
  }

  read(req: BankReadReq): Promise<unknown> {
    if (this.mode === 'stale_read') {
      return (async () => {
        const r = (await this.inner.read(req)) as { data?: { cards?: Record<string, unknown>[] } };
        if (req.receipt && r?.data?.cards) {
          return {
            ...r,
            data: {
              ...r.data,
              cards: r.data.cards.map(
                (c) => this.staleCards.get(`${String(c.kind)}:${String(c.last4)}`) ?? c,
              ),
            },
          };
        }
        return r;
      })();
    }
    return this.run(() => this.inner.read(req));
  }

  async status(idemKey: string): Promise<unknown> {
    if (this.statusFault === 'timeout') return never();
    if (this.statusFault === 'err5xx') throw new Error('HTTP 503');
    return this.inner.status(idemKey);
  }

  settle(): Promise<void> {
    return sleep(this.slowLateMs + 40);
  }
}

export interface HandoffReq {
  dept: string;
  summary: Record<string, unknown>;
}

export class MockHandoff implements HandoffClient {
  transfers: HandoffReq[] = [];
  private n = 0;

  async transfer(req: HandoffReq): Promise<unknown> {
    this.transfers.push(req);
    return { status: 'CONNECTED', ticket: 'HO-' + String(1000 + this.n++), dept: req.dept };
  }
}

export class FaultHandoff implements HandoffClient {
  private inner: MockHandoff;
  mode: FaultMode;
  private slowOkMs: number;
  private slowLateMs: number;

  constructor(inner: MockHandoff, mode: FaultMode, slowOkMs = 10, slowLateMs = 120) {
    this.inner = inner;
    this.mode = mode;
    this.slowOkMs = slowOkMs;
    this.slowLateMs = slowLateMs;
  }

  async transfer(req: HandoffReq): Promise<unknown> {
    switch (this.mode) {
      case 'ok':
        return this.inner.transfer(req);
      case 'slow_ok':
        await sleep(this.slowOkMs);
        return this.inner.transfer(req);
      case 'timeout_before':
        return never();
      case 'timeout_after':
        await this.inner.transfer(req);
        return never();
      case 'err5xx_before':
        throw new Error('HTTP 503');
      case 'err5xx_after':
        await this.inner.transfer(req);
        throw new Error('HTTP 503');
      case 'slow_late':
        await sleep(this.slowLateMs);
        return this.inner.transfer(req);
      case 'malformed':
        return { ok: true };
      case 'pending':
        return { status: 'QUEUED' };
      case 'rejected':
        return { status: 'REJECTED', code: 'NO_AGENT_AVAILABLE' };
      case 'wrong_echo': {
        const r = (await this.inner.transfer(req)) as Record<string, unknown>;
        return { ...r, dept: 'someone_else' };
      }
    }
  }
}
