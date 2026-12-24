/**
 * I14 span recorder. The repo has no @opentelemetry packages, so this is an
 * internal recorder plus an exporter interface. It is not a real OTel SDK.
 * Enable with AUREKA_SPANS=1 or AUREKA_OTEL=1, or pass enabled: true.
 */

export interface SpanRecord {
  name: string;
  traceId: string;
  spanId: string;
  startMs: number;
  endMs?: number;
  status: 'unset' | 'ok' | 'error';
  attributes: Record<string, string>;
}

export interface SpanExporter {
  export(spans: SpanRecord[]): void;
}

export class InMemorySpanExporter implements SpanExporter {
  readonly batches: SpanRecord[][] = [];
  export(spans: SpanRecord[]): void {
    this.batches.push(spans.map((span) => ({ ...span, attributes: { ...span.attributes } })));
  }
}

let spanSeq = 0;

export class SpanRecorder {
  private openCount = 0; // kept private for lightweight tracking without O(n) arrays
  private readonly exporter: SpanExporter;
  private readonly now: () => number;

  constructor(
    exporter: SpanExporter = new InMemorySpanExporter(),
    now: () => number = () => performance.now(),
  ) {
    this.exporter = exporter;
    this.now = now;
  }

  start(name: string, attributes: Record<string, string> = {}): SpanRecord {
    spanSeq += 1;
    const span: SpanRecord = {
      name,
      traceId: `trace-${spanSeq}`,
      spanId: `span-${spanSeq}`,
      startMs: this.now(),
      status: 'unset',
      attributes: { ...attributes },
    };
    this.openCount += 1;
    return span;
  }

  end(span: SpanRecord, status: 'ok' | 'error'): void {
    span.endMs = this.now();
    span.status = status;
    this.openCount = Math.max(0, this.openCount - 1);
    this.exporter.export([span]);
  }

  async run<T>(name: string, attributes: Record<string, string>, fn: () => Promise<T>): Promise<T> {
    const span = this.start(name, attributes);
    try {
      const value = await fn();
      this.end(span, 'ok');
      return value;
    } catch (error) {
      this.end(span, 'error');
      throw error;
    }
  }
}

export function spansEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.AUREKA_SPANS === '1' || env.AUREKA_OTEL === '1';
}
