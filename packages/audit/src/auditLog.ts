import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { AuditEntry } from './types.ts';

export const GENESIS_HASH = '0'.repeat(64);

/** Canonical JSON serialization with sorted keys so hashes never depend on property insertion order. */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') {
    return (
      '{' +
      Object.keys(v)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canon((v as Record<string, unknown>)[k]))
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(v ?? null);
}

export function hashEntry(e: Omit<AuditEntry, 'hash'>): string {
  return createHash('sha256')
    .update([e.prev, e.seq, e.ts, e.session, e.event, canon(e.data)].join('|'))
    .digest('hex');
}

/**
 * Append-only, hash-chained interaction audit log.
 * Each entry commits to the previous entry's SHA-256 hash so edits, deletions, or reordering fail verification.
 */
export class AuditLog {
  entries: AuditEntry[] = [];
  totalPersistMs = 0;
  totalAnchorMs = 0;
  persistCount = 0;
  anchorCount = 0;
  private sessionMetrics = new Map<string, { persistMs: number; anchorMs: number; writes: number }>();
  private now: () => number;
  private onPersist?: (entry: AuditEntry) => void;
  private onAfterAppend?: (entry: AuditEntry) => void;

  constructor(
    now: () => number = () => Date.now(),
    onPersist?: (entry: AuditEntry) => void,
    onAfterAppend?: (entry: AuditEntry) => void,
  ) {
    this.now = now;
    this.onPersist = onPersist;
    this.onAfterAppend = onAfterAppend;
  }

  getSessionMetrics(sessionId: string): { persistMs: number; anchorMs: number; writes: number } {
    const m = this.sessionMetrics.get(sessionId);
    return m ? { ...m } : { persistMs: 0, anchorMs: 0, writes: 0 };
  }

  append(session: string, event: string, data: Record<string, unknown> = {}): AuditEntry {
    const prev = this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS_HASH;
    const base: Omit<AuditEntry, 'hash'> = {
      seq: this.entries.length,
      ts: new Date(Math.floor(this.now() / 1000) * 1000).toISOString(),
      session,
      event,
      data: JSON.parse(JSON.stringify(data)) as Record<string, unknown>,
      prev,
    };
    const entry: AuditEntry = { ...base, hash: hashEntry(base) };
    let metrics = this.sessionMetrics.get(session);
    if (!metrics) {
      metrics = { persistMs: 0, anchorMs: 0, writes: 0 };
      this.sessionMetrics.set(session, metrics);
    }
    // Persist BEFORE updating in-memory entries so DB and memory stay aligned on persistence failure.
    if (this.onPersist) {
      const tP0 = performance.now();
      this.onPersist(entry);
      const dtPersist = performance.now() - tP0;
      this.totalPersistMs += dtPersist;
      this.persistCount += 1;
      metrics.persistMs += dtPersist;
      metrics.writes += 1;
    }
    this.entries.push(entry);
    // Run post-append hook (e.g. external anchor) safely without rolling back the persisted entry.
    if (this.onAfterAppend) {
      const tA0 = performance.now();
      try {
        this.onAfterAppend(entry);
        this.anchorCount += 1;
      } catch (err) {
        console.error('[audit] post-append hook failed:', err);
      } finally {
        const dtAnchor = performance.now() - tA0;
        this.totalAnchorMs += dtAnchor;
        metrics.anchorMs += dtAnchor;
      }
    }
    return entry;
  }

  head(): AuditEntry | undefined {
    return this.entries[this.entries.length - 1];
  }

  verify(): { ok: boolean; brokenAt?: number } {
    return AuditLog.verify(this.entries);
  }

  static verify(entries: AuditEntry[]): { ok: boolean; brokenAt?: number } {
    let prev = GENESIS_HASH;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const expected = hashEntry({
        seq: e.seq,
        ts: e.ts,
        session: e.session,
        event: e.event,
        data: e.data,
        prev: e.prev,
      });
      if (e.seq !== i || e.prev !== prev || e.hash !== expected) {
        return { ok: false, brokenAt: i };
      }
      prev = e.hash;
    }
    return { ok: true };
  }
}
