import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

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
  constructor(file = path.resolve(PROJECT_ROOT, process.env.AUREKA_USAGE_DB ?? 'data/provider-usage.db')) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS usage_state(service TEXT PRIMARY KEY, calls INTEGER NOT NULL, units REAL NOT NULL, active INTEGER NOT NULL, blocked INTEGER NOT NULL, retry_after INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS usage_events(at TEXT,service TEXT,event TEXT,units REAL,characters INTEGER);');
    const columns = this.db.prepare('PRAGMA table_info(usage_state)').all();
    if (!columns.some((c) => c.name === 'owner')) this.db.exec('ALTER TABLE usage_state ADD COLUMN owner INTEGER NOT NULL DEFAULT 0');
  }
  reserve(service: string, units: number, cap: number, maxCalls: number, characters = 0, minIntervalMs = 0) {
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
      const last = this.db.prepare("SELECT at FROM usage_events WHERE service=? AND event='RESERVED' ORDER BY rowid DESC LIMIT 1").get(service) as { at: string } | undefined;
      if (last && Date.now() - Date.parse(last.at) < minIntervalMs) throw new UsageBlockedError('BLOCKED_RATE', service);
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

export function serviceLimits(service: string) {
  const policies: Record<string, { calls: number; hardCalls: number; units: number; hardUnits: number; interval: number; host?: string }> = {
    ollama: { calls: 300, hardCalls: 300, units: 2500000, hardUnits: 3000000, interval: 0 },
    gemini: { calls: 3, hardCalls: 30, units: 12000, hardUnits: 100000, interval: 20000, host: 'generativelanguage.googleapis.com' },
    sarvam: { calls: 3, hardCalls: 10, units: 5, hardUnits: 10, interval: 1000, host: 'api.sarvam.ai' },
    elevenlabs: { calls: 10, hardCalls: 20, units: 2000, hardUnits: 2000, interval: 1000, host: 'api.elevenlabs.io' },
    kernel: { calls: 1, hardCalls: 1, units: 5, hardUnits: 5, interval: 1000 },
    browserbase: { calls: 1, hardCalls: 1, units: 5, hardUnits: 5, interval: 1000 },
    ...(process.env.NODE_TEST_CONTEXT ? { fixture: { calls: 3, hardCalls: 3, units: 12000, hardUnits: 12000, interval: 0 } } : {}),
  };
  const policy = policies[service];
  if (!policy) throw new UsageBlockedError('BLOCKED_BILLING', service);
  const prefix = service.toUpperCase();
  const cap = Number(process.env[service === 'elevenlabs' ? 'ELEVENLABS_CREDIT_BUDGET' : `${prefix}_UNIT_BUDGET`] ?? policy.units);
  const calls = Number(process.env[`${prefix}_CALL_BUDGET`] ?? policy.calls);
  if (!Number.isFinite(cap) || cap < 0 || cap > policy.hardUnits || !Number.isInteger(calls) || calls < 0 || calls > policy.hardCalls) throw new UsageBlockedError('BLOCKED_CONFIG', service);
  return { ...policy, cap, calls };
}

export async function quotaFetch(service: string, url: string, init: RequestInit, units?: number, characters = 0): Promise<Response> {
  if (fixtureTransport(url)) return fetch(url, { ...init, redirect: 'error' });
  if (new URL(url).protocol !== 'https:') throw new UsageBlockedError('BLOCKED_TRANSPORT', service);
  const limits = serviceLimits(service);
  if (limits.host && new URL(url).hostname !== limits.host) throw new UsageBlockedError('BLOCKED_TRANSPORT', service);
  const verified = (process.env.AUREKA_VERIFIED_FREE_SERVICES ?? '').split(',').map((s) => s.trim());
  if (!verified.includes(service)) throw new UsageBlockedError('BLOCKED_BILLING', service);
  const estimate = units ?? (service === 'gemini' && typeof init.body === 'string' ? Buffer.byteLength(init.body) + 1024 : service === 'sarvam' && characters > 0 ? characters * 0.006 : 1);
  const ledger = new UsageLedger();
  let reserved = false;
  try {
    ledger.reserve(service, estimate, limits.cap, limits.calls, characters, limits.interval); reserved = true;
    const deadline = AbortSignal.timeout(20000);
    const response = await fetch(url, { ...init, redirect: 'error', signal: init.signal ? AbortSignal.any([init.signal, deadline]) : deadline });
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
