import fs from 'node:fs';
import path from 'node:path';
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
  load(sessionId: string): string | null;
  save(sessionId: string, json: string): void;
  delete(sessionId: string): void;
  tryAcquire(sessionId: string, owner: string, ttlMs: number): boolean;
  heartbeat(sessionId: string, owner: string, ttlMs: number): void;
  release(sessionId: string, owner: string): void;
  deleteExpired(beforeMs: number): void;
}

export class SqliteSessionStore implements SessionLeaseStore {
  readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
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

  load(sessionId: string): string | null {
    const row = this.db.prepare('SELECT state_json FROM shared_sessions WHERE id = ?').get(sessionId) as { state_json: string } | undefined;
    return row && row.state_json ? row.state_json : null;
  }

  save(sessionId: string, json: string): void {
    this.db.prepare(`
      INSERT INTO shared_sessions (id, state_json, updated_ms) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_ms = excluded.updated_ms
    `).run(sessionId, json, Date.now());
  }

  delete(sessionId: string): void {
    this.db.prepare('DELETE FROM shared_sessions WHERE id = ?').run(sessionId);
  }

  tryAcquire(sessionId: string, owner: string, ttlMs: number): boolean {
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

  heartbeat(sessionId: string, owner: string, ttlMs: number): void {
    this.db.prepare('UPDATE shared_sessions SET lock_expires_ms = ? WHERE id = ? AND owner = ?')
      .run(Date.now() + ttlMs, sessionId, owner);
  }

  release(sessionId: string, owner: string): void {
    this.db.prepare('UPDATE shared_sessions SET owner = NULL, lock_expires_ms = 0 WHERE id = ? AND owner = ?')
      .run(sessionId, owner);
  }

  deleteExpired(beforeMs: number): void {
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
