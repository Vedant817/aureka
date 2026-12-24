import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

function resolveProjectRoot(): string {
  const override = process.env.AUREKA_PROJECT_ROOT?.trim();
  if (override) return path.resolve(override);
  const selfPath = fileURLToPath(import.meta.url);
  if (selfPath.replace(/\\/g, '/').endsWith('/api/index.js')) {
    return path.resolve(path.dirname(selfPath), '..');
  }
  return fileURLToPath(new URL('../../../', import.meta.url));
}

export const PROJECT_ROOT = resolveProjectRoot();

export class UsageBlockedError extends Error {
  readonly code: string;
  constructor(code: string, service: string) { super(`${code}: ${service}; no automatic retry.`); this.name = 'UsageBlockedError'; this.code = code; }
}

/**
 * Per-provider circuit breaker: opens after `threshold` consecutive transport/5xx
 * failures, half-opens after `cooldownMs`, closes on success. When open, calls fail
 * fast with PROVIDER_TRANSPORT_FAILED so callers take their deterministic fallback
 * instead of hammering a down provider. Quota (429/402) is handled by the ledger.
 */
export class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  readonly threshold: number;
  readonly cooldownMs: number;
  constructor(threshold = 3, cooldownMs = 60000) { this.threshold = threshold; this.cooldownMs = cooldownMs; }
  get state(): 'closed' | 'open' | 'half-open' {
    if (this.failures < this.threshold) return 'closed';
    return Date.now() - this.openedAt >= this.cooldownMs ? 'half-open' : 'open';
  }
  canAttempt(): boolean { return this.state !== 'open'; }
  recordSuccess(): void { this.failures = 0; this.openedAt = 0; }
  recordFailure(): void {
    this.failures += 1;
    if (this.failures >= this.threshold && this.openedAt === 0) this.openedAt = Date.now();
    else if (this.state === 'half-open') this.openedAt = Date.now();
  }
  reset(): void { this.failures = 0; this.openedAt = 0; }
}

const breakers = new Map<string, CircuitBreaker>();
export function breakerFor(service: string): CircuitBreaker {
  let b = breakers.get(service);
  if (!b) { b = new CircuitBreaker(); breakers.set(service, b); }
  return b;
}
export function breakerSummary(): Record<string, string> {
  return Object.fromEntries([...breakers.entries()].map(([k, b]) => [k, b.state]));
}

export function fixtureTransport(url: string): boolean {
  const u = new URL(url);
  return Boolean(process.env.NODE_TEST_CONTEXT) && u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
}

/** Atomic persistent reservations; no request text, key, URL or customer identifier is recorded. */
/** Read-only-filesystem fallback (21 Dec 2026): serverless deploys (Vercel)
 * mount the project read-only; fall back to os.tmpdir() so stores still open. */
export function writableDirPath(dirPath: string): string {
  const resolved = path.resolve(dirPath);
  try {
    fs.mkdirSync(resolved, { recursive: true });
    fs.accessSync(resolved, fs.constants.W_OK);
    return resolved;
  } catch {
    const fb = path.join(os.tmpdir(), 'aureka', path.basename(resolved));
    fs.mkdirSync(fb, { recursive: true });
    return fb;
  }
}

export function writableDbPath(dbPath: string): string {
  if (dbPath === ':memory:') return dbPath;
  const resolved = path.resolve(dbPath);
  try {
    const dir = path.dirname(resolved);
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return resolved;
  } catch {
    const fb = path.join(os.tmpdir(), 'aureka', path.basename(resolved));
    fs.mkdirSync(path.dirname(fb), { recursive: true });
    return fb;
  }
}

export class UsageLedger {
  private db: DatabaseSync;
  constructor(file = path.resolve(PROJECT_ROOT, process.env.AUREKA_USAGE_DB ?? 'data/provider-usage.db')) {
    this.db = new DatabaseSync(writableDbPath(file));
    try { this.db.exec('PRAGMA journal_mode=WAL'); this.db.exec('PRAGMA synchronous=FULL'); } catch { /* in-memory DB */ }
    try { this.db.exec('PRAGMA busy_timeout=5000'); } catch { /* in-memory DB */ }
    this.db.exec('CREATE TABLE IF NOT EXISTS usage_state(service TEXT PRIMARY KEY, calls INTEGER NOT NULL, units REAL NOT NULL, active INTEGER NOT NULL, blocked INTEGER NOT NULL, retry_after INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS usage_events(at TEXT,service TEXT,event TEXT,units REAL,characters INTEGER);');
    const columns = this.db.prepare('PRAGMA table_info(usage_state)').all();
    if (!columns.some((c) => c.name === 'owner')) this.db.exec('ALTER TABLE usage_state ADD COLUMN owner INTEGER NOT NULL DEFAULT 0');
    const eventColumns = this.db.prepare('PRAGMA table_info(usage_events)').all();
    if (!eventColumns.some((c) => c.name === 'actual_units')) this.db.exec('ALTER TABLE usage_events ADD COLUMN actual_units REAL');
  }
  reserve(service: string, units: number, cap: number, maxCalls: number, characters = 0, minIntervalMs = 0, minuteUnits = 0) {
    if (!Number.isFinite(units) || units < 0 || !Number.isFinite(cap) || cap < 0 || !Number.isInteger(maxCalls) || maxCalls < 0 || !Number.isFinite(minuteUnits) || minuteUnits < 0) throw new UsageBlockedError('BLOCKED_CONFIG', service);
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
      if (minuteUnits > 0) {
        const recent = this.db.prepare("SELECT COALESCE(SUM(COALESCE(actual_units,units)),0) AS units FROM usage_events WHERE service=? AND event='RESERVED' AND at>?").get(service, new Date(Date.now() - 60000).toISOString())!;
        if (Number(recent.units) + units > minuteUnits) throw new UsageBlockedError('BLOCKED_RATE', service);
      }
      const last = this.db.prepare("SELECT at FROM usage_events WHERE service=? AND event='RESERVED' ORDER BY rowid DESC LIMIT 1").get(service) as { at: string } | undefined;
      if (last && Date.now() - Date.parse(last.at) < minIntervalMs) throw new UsageBlockedError('BLOCKED_RATE', service);
      this.db.prepare('INSERT INTO usage_state(service,calls,units,active,blocked,retry_after,owner) VALUES(?,?,?,1,0,0,?) ON CONFLICT(service) DO UPDATE SET calls=calls+1,units=usage_state.units+excluded.units,active=1,owner=excluded.owner').run(service, 1, units, process.pid);
      this.db.prepare('INSERT INTO usage_events(at,service,event,units,characters) VALUES(?,?,?,?,?)').run(new Date().toISOString(), service, 'RESERVED', units, characters);
      this.db.exec('COMMIT');
    } catch (e) { try { this.db.exec('ROLLBACK'); } catch { /* preserve original error */ } throw e; }
  }
  finish(service: string, quota = false, retryAfterSeconds = 60) {
    const retryAfter = Date.now() + Math.max(60, Math.min(86400, Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : 60)) * 1000;
    this.db.prepare('UPDATE usage_state SET active=0,blocked=MAX(blocked,?),retry_after=MAX(retry_after,?) WHERE service=?').run(quota ? 1 : 0, quota ? retryAfter : 0, service);
    this.db.prepare('INSERT INTO usage_events(at,service,event,units,characters) VALUES(?,?,?,?,?)').run(new Date().toISOString(), service, quota ? 'BLOCKED_QUOTA' : 'FINISHED', 0, 0);
  }
  /** Settle successful token requests only from bounded provider usage; keep the original reservation in the event ledger. */
  settleTokens(service: string, actual: number) {
    if (!['groq', 'nvidia'].includes(service) || !Number.isSafeInteger(actual) || actual <= 0) return;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const state = this.db.prepare('SELECT active,owner FROM usage_state WHERE service=?').get(service);
      const event = this.db.prepare("SELECT rowid,units,actual_units FROM usage_events WHERE service=? AND event='RESERVED' ORDER BY rowid DESC LIMIT 1").get(service);
      if (!state?.active || Number(state.owner) !== process.pid || !event || event.actual_units !== null || actual > Number(event.units)) throw new UsageBlockedError('BLOCKED_USAGE_METER', service);
      this.db.prepare('UPDATE usage_events SET actual_units=? WHERE rowid=?').run(actual, event.rowid!);
      this.db.prepare('UPDATE usage_state SET units=units-? WHERE service=?').run(Number(event.units) - actual, service);
      this.db.exec('COMMIT');
    } catch (error) { try { this.db.exec('ROLLBACK'); } catch { /* preserve original error */ } throw error; }
  }
  tokenDelayMs(service: string, reservation: number, minuteUnits: number): number {
    const rows = this.db.prepare("SELECT at,COALESCE(actual_units,units) AS units FROM usage_events WHERE service=? AND event='RESERVED' AND at>? ORDER BY rowid").all(service, new Date(Date.now() - 60000).toISOString());
    let used = rows.reduce((sum, row) => sum + Number(row.units), 0);
    for (const row of rows) {
      if (used + reservation <= minuteUnits) return 0;
      used -= Number(row.units);
      if (used + reservation <= minuteUnits) return Math.max(0, Date.parse(String(row.at)) + 60100 - Date.now());
    }
    return reservation <= minuteUnits ? 0 : 60001;
  }
  intervalDelayMs(service: string, minimumMs: number): number {
    const last = this.db.prepare("SELECT at FROM usage_events WHERE service=? AND event='RESERVED' ORDER BY rowid DESC LIMIT 1").get(service);
    return last ? Math.max(0, Date.parse(String(last.at)) + minimumMs + 10 - Date.now()) : 0;
  }
  summary() { return this.db.prepare('SELECT service,calls,units,active,blocked,retry_after FROM usage_state ORDER BY service').all(); }
  close() { this.db.close(); }
}

/** Owner override (22 Dec 2026): when AUREKA_NO_BUDGET is truthy, call/unit
 * budgets are lifted to ledger-safe maxima. Host pinning, the verified-free
 * list, pacing/rate limits, concurrency, the circuit breaker and 429/402
 * handling still apply, and usage is still recorded in the ledger. */
export function budgetEnforcementDisabled(): boolean {
  return ['1', 'true', 'yes', 'on'].includes(String(process.env.AUREKA_NO_BUDGET ?? '').trim().toLowerCase());
}

export function serviceLimits(service: string) {
  const policies: Record<string, { calls: number; hardCalls: number; units: number; hardUnits: number; interval: number; host?: string }> = {
    // Local inference has no billing risk; hard call cap raised 300->600 (12 Dec) so the
    // 4B-vs-7B comparison can run. Default env budget stays 300 unless explicitly raised.
    ollama: { calls: 300, hardCalls: 600, units: 2500000, hardUnits: 3000000, interval: 0 },
    groq: { calls: 100, hardCalls: 100, units: 150000, hardUnits: 200000, interval: 2100, host: 'api.groq.com' },
    nvidia: { calls: 100, hardCalls: 100, units: 250000, hardUnits: 300000, interval: 5000, host: 'integrate.api.nvidia.com' },
    gemini: { calls: 3, hardCalls: 30, units: 12000, hardUnits: 100000, interval: 20000, host: 'generativelanguage.googleapis.com' },
    sarvam: { calls: 3, hardCalls: 50, units: 5, hardUnits: 100, interval: 1000, host: 'api.sarvam.ai' },
    // Unit budget (default 2000 local reservation units) is the binding guard.
    // Ceilings raised 14 Dec (owner-authorised live-voice scale-up): hardUnits
    // 2000->40000 and hardCalls 60->600 are anti-runaway maxima only — the default
    // env budget is unchanged, and any raise must be explicit via
    // ELEVENLABS_CREDIT_BUDGET / ELEVENLABS_CALL_BUDGET. Local units are
    // conservative policy reservations (TTS 1/char vs ≈0.5 actual; Scribe
    // 11/sec vs ≈1/sec actual), so the ceiling looks large next to the account;
    // account-actual spend is separately bounded by the free-tier proof
    // (no overage) plus a >=2500-unit emergency reserve enforced by run scripts.
    elevenlabs: { calls: 10, hardCalls: 600, units: 2000, hardUnits: 40000, interval: 1000, host: 'api.elevenlabs.io' },
    kernel: { calls: 1, hardCalls: 1, units: 5, hardUnits: 5, interval: 1000 },
    browserbase: { calls: 1, hardCalls: 1, units: 5, hardUnits: 5, interval: 1000 },
    ...(process.env.NODE_TEST_CONTEXT ? { fixture: { calls: 3, hardCalls: 3, units: 12000, hardUnits: 12000, interval: 0 } } : {}),
  };
  const policy = policies[service];
  if (!policy) throw new UsageBlockedError('BLOCKED_BILLING', service);
  if (budgetEnforcementDisabled()) {
    return { ...policy, cap: Number.MAX_SAFE_INTEGER, calls: Number.MAX_SAFE_INTEGER, budgetDisabled: true };
  }
  const prefix = service.toUpperCase();
  const cap = Number(process.env[service === 'elevenlabs' ? 'ELEVENLABS_CREDIT_BUDGET' : `${prefix}_UNIT_BUDGET`] ?? policy.units);
  const calls = Number(process.env[`${prefix}_CALL_BUDGET`] ?? policy.calls);
  if (!Number.isFinite(cap) || cap < 0 || cap > policy.hardUnits || !Number.isInteger(calls) || calls < 0 || calls > policy.hardCalls) throw new UsageBlockedError('BLOCKED_CONFIG', service);
  return { ...policy, cap, calls };
}

export async function quotaFetch(service: string, url: string, init: RequestInit, units?: number, characters = 0): Promise<Response> {
  const started = performance.now();
  if (fixtureTransport(url)) {
    const response = await fetch(url, { ...init, redirect: 'error' });
    const { body, firstByteMs } = await readBoundedBody(response, started, service);
    const headers = new Headers(response.headers);
    if (firstByteMs !== null) headers.set('x-aureka-first-byte-ms', String(firstByteMs));
    return new Response([204, 205, 304].includes(response.status) ? null : body, { status: response.status, statusText: response.statusText, headers });
  }
  if (new URL(url).protocol !== 'https:') throw new UsageBlockedError('BLOCKED_TRANSPORT', service);
  const limits = serviceLimits(service);
  if (limits.host && new URL(url).hostname !== limits.host) throw new UsageBlockedError('BLOCKED_TRANSPORT', service);
  const verified = (process.env.AUREKA_VERIFIED_FREE_SERVICES ?? '').split(',').map((s) => s.trim());
  if (!verified.includes(service)) throw new UsageBlockedError('BLOCKED_BILLING', service);
  const estimate = units ?? (service === 'gemini' && typeof init.body === 'string' ? Buffer.byteLength(init.body) + 1024 : service === 'sarvam' && characters > 0 ? characters * 0.006 : 1);
  const breaker = breakerFor(service);
  if (!breaker.canAttempt()) throw new UsageBlockedError('PROVIDER_TRANSPORT_FAILED', service);
  const ledger = new UsageLedger();
  let reserved = false;
  try {
    // Pace instead of failing the turn: wait out the provider minimum
    // interval (e.g. Sarvam 1s between STT/LLM/TTS legs of one turn).
    // Minute-unit quotas still fail closed via reserve() BLOCKED_RATE.
    const waitMs = ledger.intervalDelayMs(service, limits.interval);
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    ledger.reserve(service, estimate, limits.cap, limits.calls, characters, limits.interval, service === 'groq' ? 8000 : 0); reserved = true;
    const deadline = AbortSignal.timeout(service === 'nvidia' ? 60000 : 20000);
    const response = await fetch(url, { ...init, redirect: 'error', signal: init.signal ? AbortSignal.any([init.signal, deadline]) : deadline });
    if (response.status >= 500) breaker.recordFailure(); else breaker.recordSuccess();
    const quota = response.status === 429 || response.status === 402;
    if (quota) {
      ledger.finish(service, true, Number(response.headers.get('retry-after') ?? 60)); reserved = false;
      await response.body?.cancel(); throw new UsageBlockedError('BLOCKED_QUOTA', service);
    }
    const { body, firstByteMs } = await readBoundedBody(response, started, service);
    if (['groq', 'nvidia'].includes(service) && response.ok) {
      let usage: { total_tokens?: number } | undefined;
      try { usage = JSON.parse(body.toString()).usage; } catch { /* Missing usage retains the full conservative reservation. */ }
      if (usage?.total_tokens !== undefined) ledger.settleTokens(service, usage.total_tokens);
    }
    ledger.finish(service); reserved = false;
    const headers = new Headers(response.headers);
    if (firstByteMs !== null) headers.set('x-aureka-first-byte-ms', String(firstByteMs));
    return new Response([204, 205, 304].includes(response.status) ? null : body, { status: response.status, statusText: response.statusText, headers });
  } catch (err) {
    if (err instanceof UsageBlockedError) throw err;
    breaker.recordFailure();
    throw new UsageBlockedError('PROVIDER_TRANSPORT_FAILED', service);
  } finally {
    if (reserved) ledger.finish(service);
    ledger.close();
  }
}

async function readBoundedBody(response: Response, started: number, service: string) {
  const parts: Uint8Array[] = []; let size = 0, firstByteMs: number | null = null;
  const reader = response.body?.getReader();
  if (reader) try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      if (part.value.length && firstByteMs === null) firstByteMs = performance.now() - started;
      size += part.value.length;
      if (size > 2097152) { await reader.cancel(); throw new UsageBlockedError('BLOCKED_RESPONSE_CAP', service); }
      parts.push(part.value);
    }
  } finally { reader.releaseLock(); }
  return { body: Buffer.concat(parts), firstByteMs };
}

/**
 * Streaming variant of quotaFetch: identical gates (https/host pin,
 * verified-free-services, pacing, reserve, breaker, 429/402 handling)
 * but the response body passes through incrementally instead of being
 * buffered by readBoundedBody. The wrapped stream counts bytes against
 * the same 2 MB cap and finishes the ledger reservation when the body
 * completes or is cancelled. Fixture (localhost) URLs also stream raw.
 */
export async function quotaFetchStream(
  service: string,
  url: string,
  init: RequestInit,
  units?: number,
  characters = 0,
): Promise<Response> {
  const started = performance.now();
  if (fixtureTransport(url)) {
    const response = await fetch(url, { ...init, redirect: 'error' });
    return response;
  }
  if (new URL(url).protocol !== 'https:') throw new UsageBlockedError('BLOCKED_TRANSPORT', service);
  const limits = serviceLimits(service);
  if (limits.host && new URL(url).hostname !== limits.host) throw new UsageBlockedError('BLOCKED_TRANSPORT', service);
  const verified = (process.env.AUREKA_VERIFIED_FREE_SERVICES ?? '').split(',').map((s) => s.trim());
  if (!verified.includes(service)) throw new UsageBlockedError('BLOCKED_BILLING', service);
  const estimate = units ?? (service === 'sarvam' && characters > 0 ? characters * 0.006 : 1);
  const breaker = breakerFor(service);
  if (!breaker.canAttempt()) throw new UsageBlockedError('PROVIDER_TRANSPORT_FAILED', service);
  const ledger = new UsageLedger();
  let reserved = false;
  let response: Response;
  try {
    const waitMs = ledger.intervalDelayMs(service, limits.interval);
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    ledger.reserve(service, estimate, limits.cap, limits.calls, characters, limits.interval, 0);
    reserved = true;
    const deadline = AbortSignal.timeout(20000);
    response = await fetch(url, { ...init, redirect: 'error', signal: init.signal ? AbortSignal.any([init.signal, deadline]) : deadline });
    if (response.status >= 500) breaker.recordFailure(); else breaker.recordSuccess();
    const quota = response.status === 429 || response.status === 402;
    if (quota) {
      ledger.finish(service, true, Number(response.headers.get('retry-after') ?? 60));
      reserved = false;
      await response.body?.cancel();
      throw new UsageBlockedError('BLOCKED_QUOTA', service);
    }
  } catch (err) {
    if (reserved) { ledger.finish(service); reserved = false; }
    ledger.close();
    if (err instanceof UsageBlockedError) throw err;
    breaker.recordFailure();
    throw new UsageBlockedError('PROVIDER_TRANSPORT_FAILED', service);
  }

  if (!response.body) {
    ledger.finish(service);
    ledger.close();
    return response;
  }
  const reader = response.body.getReader();
  let size = 0;
  let settled = false;
  const settle = (quota = false) => {
    if (settled) return;
    settled = true;
    try { ledger.finish(service, quota); } finally { ledger.close(); }
  };
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          settle(false);
          controller.close();
          return;
        }
        size += value.length;
        if (size > 2097152) {
          settle(false);
          await reader.cancel();
          controller.error(new UsageBlockedError('BLOCKED_RESPONSE_CAP', service));
          return;
        }
        controller.enqueue(value);
      } catch (err) {
        settle(false);
        controller.error(err);
      }
    },
    async cancel() {
      settle(false);
      await reader.cancel().catch(() => undefined);
    },
  });
  const headers = new Headers(response.headers);
  headers.set('x-aureka-first-byte-ms-pending', '1');
  return new Response(stream, { status: response.status, statusText: response.statusText, headers });
}
