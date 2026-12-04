import { createHash } from 'node:crypto';

export interface AuditEntry { seq: number; ts: string; session: string; event: string; data: Record<string, unknown>; prev: string; hash: string }

const GENESIS = '0'.repeat(64);
/** canonical JSON: sorted keys so the hash does not depend on insertion order */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon((v as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(v ?? null);
}
const h = (e: Omit<AuditEntry, 'hash'>) => createHash('sha256').update([e.prev, e.seq, e.ts, e.session, e.event, canon(e.data)].join('|')).digest('hex');

/** Append-only, hash-chained. Each entry commits to the previous one, so edits/deletes/reordering are detectable. */
export class AuditLog {
  entries: AuditEntry[] = [];
  private now: () => number;
  constructor(now: () => number) { this.now = now; }
  append(session: string, event: string, data: Record<string, unknown> = {}): AuditEntry {
    const prev = this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS;
    const base = { seq: this.entries.length, ts: new Date(Math.floor(this.now() / 1000) * 1000).toISOString(), session, event, data: JSON.parse(JSON.stringify(data)) as Record<string, unknown>, prev };
    const e = { ...base, hash: h(base) };
    this.entries.push(e);
    return e;
  }
  verify(): { ok: boolean; brokenAt?: number } { return AuditLog.verify(this.entries); }
  static verify(entries: AuditEntry[]): { ok: boolean; brokenAt?: number } {
    let prev = GENESIS;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e.seq !== i || e.prev !== prev || e.hash !== h({ seq: e.seq, ts: e.ts, session: e.session, event: e.event, data: e.data, prev: e.prev })) return { ok: false, brokenAt: i };
      prev = e.hash;
    }
    return { ok: true };
  }
}
