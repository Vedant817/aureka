import type { BankCardReq, BankClient, BankCustomer, BankReadReq, DatasetProvenance } from '@aureka/bank';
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
 * Contract split (round 3): the orchestrator no longer requires the
 * concrete SqliteMockBank. Directory/provenance/reset live behind three
 * small ports below; an adapter implementing BankAdapter + all three
 * ports (FullBankAdapter) can drive the whole live path. `bank` in
 * OrchestratorOpts is now optional — a convenience for callers that
 * already hold the concrete mock.
 */
export interface BankAdapter {
  card(req: BankCardReq): Promise<unknown>;
  read(req: BankReadReq): Promise<unknown>;
  status(idemKey: string): Promise<unknown>;
}

/** Customer-directory surface the orchestrator/gateway need at call setup. */
export interface BankDirectoryPort {
  listCustomers(): BankCustomer[];
  getCustomerById(id: string): BankCustomer | undefined;
}

/** Dataset-provenance surface (name masking + health/customer directory endpoints). */
export interface BankProvenancePort {
  getProvenance(): DatasetProvenance;
}

/** Demo-world reset surface (prototype only; a real CBS adapter would refuse). */
export interface BankResetPort {
  resetDemoState(): void;
}

/** Adapter that can replace the whole bank slot in the orchestrator. */
export type FullBankAdapter = BankAdapter & BankDirectoryPort & BankProvenancePort & BankResetPort;

type FullBankInner = BankClient & Partial<BankDirectoryPort> & Partial<BankProvenancePort> & Partial<BankResetPort>;

/**
 * Thin delegating facade: the mock bank behind the BankAdapter contract.
 * A CBS/card-management adapter would implement BankAdapter directly
 * instead of wrapping a BankClient.
 */
export class DelegatingBankAdapter implements FullBankAdapter {
  private readonly inner: FullBankInner;

  constructor(inner: FullBankInner) {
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

  listCustomers(): BankCustomer[] {
    if (typeof this.inner.listCustomers !== 'function') throw new Error('inner bank does not implement BankDirectoryPort.listCustomers');
    return this.inner.listCustomers();
  }

  getCustomerById(id: string): BankCustomer | undefined {
    if (typeof this.inner.getCustomerById !== 'function') throw new Error('inner bank does not implement BankDirectoryPort.getCustomerById');
    return this.inner.getCustomerById(id);
  }

  getProvenance(): DatasetProvenance {
    if (typeof this.inner.getProvenance !== 'function') throw new Error('inner bank does not implement BankProvenancePort.getProvenance');
    return this.inner.getProvenance();
  }

  resetDemoState(): void {
    if (typeof this.inner.resetDemoState !== 'function') throw new Error('inner bank does not implement BankResetPort.resetDemoState');
    this.inner.resetDemoState();
  }
}

/** Three-method view for callers that only need card/read/status. */
export function asBankAdapter(client: BankClient): BankAdapter {
  return new DelegatingBankAdapter(client);
}

/** Full-port view: the inner bank must implement directory/provenance/reset too. */
export function asFullBankAdapter(client: BankClient & BankDirectoryPort & BankProvenancePort & BankResetPort): FullBankAdapter {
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
