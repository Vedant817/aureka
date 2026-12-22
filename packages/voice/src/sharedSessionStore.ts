import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import pg from 'pg';
import { DatabaseSync } from 'node:sqlite';
import type { Session } from '@aureka/gateway';
import type { DialogueSessionState } from './dialogueManager.ts';

/**
 * Shared (cross-process) dialogue session store (21 Dec 2026).
 *
 * Sessions were process-local maps, forcing sticky routing. This store
 * persists each DialogueSessionState + Gateway Session (+ per-session
 * Phone/OTP slices) as JSON in a shared SQLite file (WAL), with a
 * lease-based distributed lock per session:
 *  - acquire: BEGIN IMMEDIATE claim (owner + expiry), retry by caller;
 *  - heartbeat extends the lease while a long turn runs;
 *  - release clears ownership. A crashed holder's lease expires and
 *    another instance takes over; state is saved at turn boundaries.
 * Gateway `chain` (in-process promise queue) is NOT serialized: on
 * restore it resets to a resolved promise — cross-process serialization
 * is provided by the lease instead. Sets/Maps in the gateway session
 * revive to real Set/Map instances.
 *
 * Phone inbox slice note: the simulated phone holds mock OTP codes by
 * design (same trust domain as the existing in-memory phone + UI pane);
 * OTP records themselves remain digest-only and are serialized as such.
 */
export interface SessionLeaseStore {
  load(sessionId: string): Promise<string | null>;
  save(sessionId: string, json: string): Promise<void>;
  delete(sessionId: string): Promise<void>;
  tryAcquire(sessionId: string, owner: string, ttlMs: number): Promise<boolean>;
  heartbeat(sessionId: string, owner: string, ttlMs: number): Promise<void>;
  release(sessionId: string, owner: string): Promise<void>;
  deleteExpired(beforeMs: number): Promise<void>;
  close(): Promise<void> | void;
}

/** Read-only-filesystem fallback (21 Dec 2026): serverless deploys (Vercel)
 * mount the project read-only; fall back to os.tmpdir() so stores still open. */
function writableDbPath(dbPath: string): string {
  if (dbPath === ':memory:') return dbPath;
  const resolved = path.resolve(dbPath);
  try {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    return resolved;
  } catch {
    const fb = path.join(os.tmpdir(), 'aureka', path.basename(resolved));
    fs.mkdirSync(path.dirname(fb), { recursive: true });
    return fb;
  }
}

export class SqliteSessionStore implements SessionLeaseStore {
  readonly db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(writableDbPath(dbPath));
    try { this.db.exec('PRAGMA journal_mode=WAL'); } catch { /* in-memory */ }
    try { this.db.exec('PRAGMA synchronous=FULL'); } catch { /* in-memory */ }
    try { this.db.exec('PRAGMA busy_timeout=5000'); } catch { /* in-memory */ }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS shared_sessions (
        id TEXT PRIMARY KEY,
        state_json TEXT NOT NULL DEFAULT '',
        owner TEXT,
        lock_expires_ms INTEGER NOT NULL DEFAULT 0,
        updated_ms INTEGER NOT NULL DEFAULT 0
      );
    `);
  }

  async load(sessionId: string): Promise<string | null> {
    const row = this.db.prepare('SELECT state_json FROM shared_sessions WHERE id = ?').get(sessionId) as { state_json: string } | undefined;
    return row && row.state_json ? row.state_json : null;
  }

  async save(sessionId: string, json: string): Promise<void> {
    this.db.prepare(`
      INSERT INTO shared_sessions (id, state_json, updated_ms) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_ms = excluded.updated_ms
    `).run(sessionId, json, Date.now());
  }

  async delete(sessionId: string): Promise<void> {
    this.db.prepare('DELETE FROM shared_sessions WHERE id = ?').run(sessionId);
  }

  async tryAcquire(sessionId: string, owner: string, ttlMs: number): Promise<boolean> {
    const now = Date.now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT owner, lock_expires_ms FROM shared_sessions WHERE id = ?').get(sessionId) as { owner: string | null; lock_expires_ms: number } | undefined;
      if (!row) {
        this.db.prepare('INSERT INTO shared_sessions (id, state_json, owner, lock_expires_ms, updated_ms) VALUES (?, ?, ?, ?, ?)')
          .run(sessionId, '', owner, now + ttlMs, now);
        this.db.exec('COMMIT');
        return true;
      }
      if (row.owner === null || row.owner === owner || row.lock_expires_ms <= now) {
        this.db.prepare('UPDATE shared_sessions SET owner = ?, lock_expires_ms = ?, updated_ms = ? WHERE id = ?')
          .run(owner, now + ttlMs, now, sessionId);
        this.db.exec('COMMIT');
        return true;
      }
      this.db.exec('COMMIT');
      return false;
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch { /* no active txn */ }
      throw err;
    }
  }

  async heartbeat(sessionId: string, owner: string, ttlMs: number): Promise<void> {
    this.db.prepare('UPDATE shared_sessions SET lock_expires_ms = ? WHERE id = ? AND owner = ?')
      .run(Date.now() + ttlMs, sessionId, owner);
  }

  async release(sessionId: string, owner: string): Promise<void> {
    this.db.prepare('UPDATE shared_sessions SET owner = NULL, lock_expires_ms = 0 WHERE id = ? AND owner = ?')
      .run(sessionId, owner);
  }

  async deleteExpired(beforeMs: number): Promise<void> {
    this.db.prepare('DELETE FROM shared_sessions WHERE lock_expires_ms < ? AND updated_ms < ?')
      .run(beforeMs, beforeMs);
  }

  close(): void {
    this.db.close();
  }
}

export interface SessionBundleExtras {
  phoneInbox: unknown[];
  otpRecs: unknown[];
  otpFails: number;
  otpCounter: number;
  handoffTransfers: unknown[];
}

export interface SessionBundle {
  state: DialogueSessionState;
  extras: SessionBundleExtras;
}

function serializeGatewaySession(s: Session): Record<string, unknown> {
  const { chain: _chain, signals, turnSignals, spokenLast4, verifiedReadScopes, unresolved, ...rest } = s;
  return {
    ...rest,
    signals: [...signals],
    turnSignals: turnSignals ? [...turnSignals] : undefined,
    spokenLast4: [...spokenLast4],
    verifiedReadScopes: [...verifiedReadScopes.entries()],
    unresolved: [...unresolved.entries()],
  };
}

function reviveGatewaySession(raw: Record<string, unknown>): Session {
  const s = { ...raw } as Record<string, unknown>;
  s.signals = new Set(s.signals as string[]);
  s.turnSignals = s.turnSignals ? new Set(s.turnSignals as string[]) : undefined;
  s.spokenLast4 = new Set(s.spokenLast4 as string[]);
  s.verifiedReadScopes = new Map(s.verifiedReadScopes as [string, number][]);
  s.unresolved = new Map(s.unresolved as [string, { idemKey: string }][]);
  s.chain = Promise.resolve();
  return s as unknown as Session;
}

export function serializeSessionBundle(state: DialogueSessionState, extras: SessionBundleExtras): string {
  const { gwSession, ...rest } = state;
  return JSON.stringify({ state: { ...rest, gwSession: serializeGatewaySession(gwSession) }, extras });
}

export function deserializeSessionBundle(json: string): SessionBundle {
  const parsed = JSON.parse(json) as { state: Record<string, unknown>; extras: SessionBundleExtras };
  const { gwSession, ...rest } = parsed.state;
  const state = { ...rest, gwSession: reviveGatewaySession(gwSession as Record<string, unknown>) } as unknown as DialogueSessionState;
  return { state, extras: parsed.extras };
}

/**
 * Postgres-backed session lease store (21 Dec 2026): same semantics as the
 * SQLite store, with the lease claim as a single atomic
 * INSERT ... ON CONFLICT ... WHERE statement (no transaction juggling).
 * Selected when the shared-session DSN starts with postgres://.
 */
export class PgSessionStore implements SessionLeaseStore {
  private pool: import('pg').Pool;
  private readyPromise: Promise<void> | null = null;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: 30000 });
    this.pool.on('error', (err: unknown) => {
      console.error('[pg-session-store] pool error (kept serving):', err instanceof Error ? err.message : String(err));
    });
  }

  async init(): Promise<void> {
    this.readyPromise ??= (async () => {
      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS shared_sessions (
          id TEXT PRIMARY KEY,
          state_json TEXT NOT NULL DEFAULT '',
          owner TEXT,
          lock_expires_ms BIGINT NOT NULL DEFAULT 0,
          updated_ms BIGINT NOT NULL DEFAULT 0
        );
      `);
    })();
    return this.readyPromise;
  }

  async load(sessionId: string): Promise<string | null> {
    await this.init();
    const res = await this.pool.query('SELECT state_json FROM shared_sessions WHERE id = $1', [sessionId]);
    const value = (res.rows[0] as { state_json?: string } | undefined)?.state_json;
    return value ? value : null;
  }

  async save(sessionId: string, json: string): Promise<void> {
    await this.init();
    await this.pool.query(
      'INSERT INTO shared_sessions (id, state_json, updated_ms) VALUES ($1, $2, $3) ON CONFLICT (id) DO UPDATE SET state_json = EXCLUDED.state_json, updated_ms = EXCLUDED.updated_ms',
      [sessionId, json, Date.now()],
    );
  }

  async delete(sessionId: string): Promise<void> {
    await this.init();
    await this.pool.query('DELETE FROM shared_sessions WHERE id = $1', [sessionId]);
  }

  async tryAcquire(sessionId: string, owner: string, ttlMs: number): Promise<boolean> {
    await this.init();
    const now = Date.now();
    const res = await this.pool.query(
      `INSERT INTO shared_sessions (id, state_json, owner, lock_expires_ms, updated_ms)
       VALUES ($1, '', $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET owner = EXCLUDED.owner, lock_expires_ms = EXCLUDED.lock_expires_ms, updated_ms = EXCLUDED.updated_ms
       WHERE shared_sessions.owner IS NULL OR shared_sessions.lock_expires_ms <= $4 OR shared_sessions.owner = EXCLUDED.owner
       RETURNING id`,
      [sessionId, owner, now + ttlMs, now],
    );
    return res.rowCount === 1;
  }

  async heartbeat(sessionId: string, owner: string, ttlMs: number): Promise<void> {
    await this.init();
    await this.pool.query('UPDATE shared_sessions SET lock_expires_ms = $1 WHERE id = $2 AND owner = $3', [Date.now() + ttlMs, sessionId, owner]);
  }

  async release(sessionId: string, owner: string): Promise<void> {
    await this.init();
    await this.pool.query('UPDATE shared_sessions SET owner = NULL, lock_expires_ms = 0 WHERE id = $1 AND owner = $2', [sessionId, owner]);
  }

  async deleteExpired(beforeMs: number): Promise<void> {
    await this.init();
    await this.pool.query('DELETE FROM shared_sessions WHERE lock_expires_ms < $1 AND updated_ms < $1', [beforeMs]);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

