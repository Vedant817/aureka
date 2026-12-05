import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export class UsageBlockedError extends Error {
  readonly code: string;
  constructor(code: string, service: string) { super(`${code}: ${service}; no automatic retry.`); this.name = 'UsageBlockedError'; this.code = code; }
}

export function fixtureTransport(url: string): boolean {
  const u = new URL(url);
  return Boolean(process.env.NODE_TEST_CONTEXT) && u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
}

/** Atomic persistent reservations; no request text, key, URL or customer identifier is recorded. */
export class UsageLedger {
  private db: DatabaseSync;
  constructor(file = process.env.AUREKA_USAGE_DB ?? path.resolve('data/provider-usage.db')) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS usage_state(service TEXT PRIMARY KEY, calls INTEGER NOT NULL, units REAL NOT NULL, active INTEGER NOT NULL, blocked INTEGER NOT NULL, retry_after INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS usage_events(at TEXT,service TEXT,event TEXT,units REAL,characters INTEGER);');
    const columns = this.db.prepare('PRAGMA table_info(usage_state)').all();
    if (!columns.some((c) => c.name === 'owner')) this.db.exec('ALTER TABLE usage_state ADD COLUMN owner INTEGER NOT NULL DEFAULT 0');
  }
  reserve(service: string, units: number, cap: number, maxCalls: number, characters = 0) {
    if (!Number.isFinite(units) || units < 0 || !Number.isFinite(cap) || cap < 0 || !Number.isInteger(maxCalls) || maxCalls < 0) throw new UsageBlockedError('BLOCKED_CONFIG', service);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT * FROM usage_state WHERE service=?').get(service) as { calls: number; units: number; blocked: number; active: number; owner: number } | undefined;
      if (row?.blocked) throw new UsageBlockedError('BLOCKED_QUOTA', service);
      if (row?.active) {
        let gone = false;
        if (row.owner > 0) { try { process.kill(row.owner, 0); } catch (e) { gone = (e as NodeJS.ErrnoException).code === 'ESRCH'; } }
        if (!gone) throw new UsageBlockedError('BLOCKED_CONCURRENCY', service);
        this.db.prepare('UPDATE usage_state SET active=0 WHERE service=?').run(service);
      }
      if ((row?.calls ?? 0) >= maxCalls || (row?.units ?? 0) + units > cap) throw new UsageBlockedError('BLOCKED_CAP', service);
      this.db.prepare('INSERT INTO usage_state(service,calls,units,active,blocked,retry_after,owner) VALUES(?,?,?,1,0,0,?) ON CONFLICT(service) DO UPDATE SET calls=calls+1,units=usage_state.units+excluded.units,active=1,owner=excluded.owner').run(service, 1, units, process.pid);
      this.db.prepare('INSERT INTO usage_events VALUES(?,?,?,?,?)').run(new Date().toISOString(), service, 'RESERVED', units, characters);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  finish(service: string, quota = false, retryAfterSeconds = 60) {
    const retryAfter = Date.now() + Math.max(60, Math.min(86400, Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : 60)) * 1000;
    this.db.prepare('UPDATE usage_state SET active=0,blocked=MAX(blocked,?),retry_after=MAX(retry_after,?) WHERE service=?').run(quota ? 1 : 0, quota ? retryAfter : 0, service);
    this.db.prepare('INSERT INTO usage_events VALUES(?,?,?,?,?)').run(new Date().toISOString(), service, quota ? 'BLOCKED_QUOTA' : 'FINISHED', 0, 0);
  }
  summary() { return this.db.prepare('SELECT service,calls,units,active,blocked,retry_after FROM usage_state ORDER BY service').all(); }
  close() { this.db.close(); }
}

export async function quotaFetch(service: string, url: string, init: RequestInit, units = 1, characters = 0): Promise<Response> {
  if (fixtureTransport(url)) return fetch(url, { ...init, redirect: 'error' });
  if (new URL(url).protocol !== 'https:') throw new UsageBlockedError('BLOCKED_TRANSPORT', service);
  const verified = (process.env.AUREKA_VERIFIED_FREE_SERVICES ?? '').split(',').map((s) => s.trim());
  if (!verified.includes(service)) throw new UsageBlockedError('BLOCKED_BILLING', service);
  const prefix = service.toUpperCase().replace(/[^A-Z0-9]/g, '_');
  const cap = Number(process.env[`${prefix}_UNIT_BUDGET`] ?? 12000);
  const maxCalls = Number(process.env[`${prefix}_CALL_BUDGET`] ?? 3);
  const ledger = new UsageLedger();
  let reserved = false;
  try {
    ledger.reserve(service, units, cap, maxCalls, characters); reserved = true;
    const response = await fetch(url, { ...init, redirect: 'error', signal: init.signal ?? AbortSignal.timeout(20000) });
    const quota = response.status === 429 || response.status === 402;
    if (quota) {
      ledger.finish(service, true, Number(response.headers.get('retry-after') ?? 60)); reserved = false;
      await response.body?.cancel(); throw new UsageBlockedError('BLOCKED_QUOTA', service);
    }
    const body = await response.arrayBuffer();
    ledger.finish(service); reserved = false;
    return new Response(response.status === 204 ? null : body, { status: response.status, statusText: response.statusText, headers: response.headers });
  } catch (err) {
    if (err instanceof UsageBlockedError) throw err;
    throw new UsageBlockedError('PROVIDER_TRANSPORT_FAILED', service);
  } finally {
    if (reserved) ledger.finish(service);
    ledger.close();
  }
}
