import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import type { BankClient } from '@aureka/bank';

type Interval = { start: number; end?: number };
/** Per-turn wall time in actual bank-client calls, including in-flight calls at a timeout boundary. */
export class BankStageTimer {
  private context = new AsyncLocalStorage<Interval[]>();
  private clock: () => number;
  constructor(clock: () => number = () => performance.now()) { this.clock = clock; }
  run<T>(fn: () => Promise<T>): Promise<T> { return this.context.run([], fn); }
  wrap(bank: BankClient): BankClient {
    return { read: (request) => this.measure(() => bank.read(request)), card: (request) => this.measure(() => bank.card(request)), status: (key) => this.measure(() => bank.status(key)) };
  }
  elapsedMs(): number {
    const now = this.clock();
    const intervals = (this.context.getStore() ?? []).map((v) => ({ start: v.start, end: Math.min(v.end ?? now, now) })).sort((a, b) => a.start - b.start);
    let total = 0, end = -Infinity;
    for (const interval of intervals) {
      total += Math.max(0, interval.end - Math.max(interval.start, end));
      end = Math.max(end, interval.end);
    }
    return total;
  }
  private async measure(fn: () => Promise<unknown>) {
    const interval: Interval = { start: this.clock() };
    this.context.getStore()?.push(interval);
    try { return await fn(); } finally { interval.end = this.clock(); }
  }
}
