import type { BankCardReq, BankClient, BankReadReq } from '@aureka/bank';
import { SpanRecorder, spansEnabled } from './spans.ts';

/**
 * I14 production-path adapter contract. A CBS or card-management adapter
 * would implement these three methods. Idempotency and terminal card state
 * stay in the bank implementation (already on MemoryMockBank / SqliteMockBank).
 * Reconcile-on-timeout is a status read of the same idempotency key — the
 * gateway already does this before a retry; this wrapper makes the same
 * check available behind the typed contract.
 *
 * Production wiring (I14 remainder): the live server path constructs a
 * DelegatingBankAdapter around SqliteMockBank (`apps/server/src/app.ts`
 * `buildApp`) and passes it to CallOrchestrator, which hands it (timing-
 * wrapped) to the Gateway for every card/read/status call. Callers that
 * construct the orchestrator directly get the same facade by default via
 * `asBankAdapter(bank)`. The facade only delegates, so results, errors,
 * idempotency replay and `status()` reconcile behaviour are unchanged.
 * Residual (see docs/KNOWN-LIMITATIONS.md): the orchestrator still takes
 * the concrete SqliteMockBank for the customer-directory/provenance/reset
 * surfaces that are not part of this three-method contract.
 */
export interface BankAdapter {
  card(req: BankCardReq): Promise<unknown>;
  read(req: BankReadReq): Promise<unknown>;
  status(idemKey: string): Promise<unknown>;
}

/**
 * Thin delegating facade: the mock bank behind the BankAdapter contract.
 * A CBS/card-management adapter would implement BankAdapter directly
 * instead of wrapping a BankClient.
 */
export class DelegatingBankAdapter implements BankAdapter {
  private readonly inner: BankClient;

  constructor(inner: BankClient) {
    this.inner = inner;
  }

  card(req: BankCardReq): Promise<unknown> {
    return this.inner.card(req);
  }

  read(req: BankReadReq): Promise<unknown> {
    return this.inner.read(req);
  }

  status(idemKey: string): Promise<unknown> {
    return this.inner.status(idemKey);
  }
}

export function asBankAdapter(client: BankClient): BankAdapter {
  return new DelegatingBankAdapter(client);
}

export class TracingBankAdapter implements BankAdapter {
  private readonly inner: BankClient;
  private readonly spans: SpanRecorder;
  private readonly enabled: boolean;

  constructor(
    inner: BankClient,
    spans: SpanRecorder = new SpanRecorder(),
    enabled: boolean = spansEnabled(),
  ) {
    this.inner = inner;
    this.spans = spans;
    this.enabled = enabled;
  }

  card(req: BankCardReq): Promise<unknown> {
    return this.trace('bank.card', { op: req.op, idemKey: req.idemKey }, () => this.inner.card(req));
  }

  read(req: BankReadReq): Promise<unknown> {
    return this.trace('bank.read', { op: req.op, idemKey: req.idemKey }, () => this.inner.read(req));
  }

  status(idemKey: string): Promise<unknown> {
    return this.trace('bank.status', { idemKey }, () => this.inner.status(idemKey));
  }

  private trace<T>(name: string, attributes: Record<string, string>, fn: () => Promise<T>): Promise<T> {
    if (!this.enabled) return fn();
    return this.spans.run(name, attributes, fn);
  }
}

/** After a timeout, ask the bank what the idempotency key already did. Does not invent a success. */
export async function reconcileOnTimeout(adapter: BankAdapter, idemKey: string, spans?: SpanRecorder): Promise<unknown> {
  if (!spans) return adapter.status(idemKey);
  return spans.run('bank.reconcile', { idemKey }, () => adapter.status(idemKey));
}
