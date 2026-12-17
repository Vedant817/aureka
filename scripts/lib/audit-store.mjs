/**
 * Read-only helpers for the AUreka audit/friction SQLite store.
 *
 * The store schema is owned by packages/audit/src/sqliteStore.ts (tables:
 * audit_entries, interactions, cases, latency_spans). Everything here opens
 * the database READ-ONLY: the demo/seed database is never mutated by the
 * readout scripts, and outputs only ever contain masked references.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Default demo/seed store used by the server (apps/server/data/aureka.db). */
export const DEFAULT_STORE_PATH = path.resolve('apps/server/data/aureka.db');

/**
 * Open the audit/friction store read-only. `:memory:` is allowed for tests.
 * Throws a clear error when the file is missing instead of silently creating it.
 */
export function openStoreReadOnly(dbPath = process.env.AUREKA_DB_PATH ?? DEFAULT_STORE_PATH) {
  const resolved = dbPath === ':memory:' ? dbPath : path.resolve(dbPath);
  if (resolved !== ':memory:' && !fs.existsSync(resolved)) {
    throw new Error(`Audit/friction store not found: ${resolved}`);
  }
  const db = new DatabaseSync(resolved, resolved === ':memory:' ? {} : { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
  } catch {
    // busy_timeout is best-effort; a read-only handle can still be used without it.
  }
  return db;
}

/** Table and view names present in the store. */
export function listStoreObjects(db) {
  return db
    .prepare("SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name")
    .all()
    .map((r) => ({ name: String(r.name), type: String(r.type) }));
}

export function hasTable(db, name) {
  return listStoreObjects(db).some((o) => o.name === name && o.type === 'table');
}

/** Fail early with a useful message if this is not an AUreka audit/friction store. */
export function requireStoreTables(db, names = ['audit_entries', 'interactions']) {
  const present = new Set(listStoreObjects(db).filter((o) => o.type === 'table').map((o) => o.name));
  const missing = names.filter((n) => !present.has(n));
  if (missing.length > 0) {
    throw new Error(`Not an AUreka audit/friction store: missing table(s) ${missing.join(', ')}`);
  }
}

/**
 * Mask a reference for output while keeping a recognisable tail.
 *   CASE-26EC2676  -> CASE-••••2676
 *   BNK-23529EC4B5 -> BNK-••••EC4B5
 * Non-prefixed values keep their last `keep` characters.
 */
export function maskRef(value, { keep = 4 } = {}) {
  if (value === null || value === undefined || value === '') return null;
  const s = String(value);
  if (s.length <= keep + 1) return '•'.repeat(Math.max(2, s.length - 1)) + s.slice(-1);
  const dash = s.indexOf('-');
  const prefix = dash > 0 ? s.slice(0, dash + 1) : '';
  const tail = s.slice(prefix.length).slice(-keep);
  return `${prefix}${'•'.repeat(4)}${tail}`;
}

/** Pseudonymous customer ids are already HMAC-derived; shorten them further for output. */
export function maskPseudo(value) {
  return maskRef(value, { keep: 4 });
}

/** Session ids are random UUIDs; publish only a short masked handle. */
export function maskSession(value) {
  return maskRef(value, { keep: 4 });
}

const SECRET_KEY = /^(otp|otp_?code|otp_?digits|code|passcode|pin|cvv|password|secret|token|keypad)$/i;

/**
 * Defensive scrubber for anything that reaches a customer-facing receipt.
 * The audit store never records keypad digits (Rule 4), but a receipt must
 * still refuse to print a secret if a caller passes one in.
 */
export function scrubSecrets(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(scrubSecrets);
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY.test(k)) continue;
      out[k] = scrubSecrets(v);
    }
    return out;
  }
  if (typeof value !== 'string') return value;
  return value
    .replace(/\[KEYPAD:[^\]]*\]/gi, '[KEYPAD:REDACTED]')
    .replace(/\b(otp|passcode|one[- ]time code|pin|cvv|code)\b\s*(?:is|hai|=|:|#|-)?\s*\d{4,8}\b/gi, '$1 [REDACTED]')
    .replace(/\b\d{4,8}\b(?=\s*(?:is|hai)?\s*(?:my|mera|meri)?\s*(?:otp|passcode|pin|cvv)\b)/gi, '[REDACTED]');
}

/** True when `text` contains any of the given secret digit strings. */
export function containsSecret(text, secrets) {
  const haystack = String(text);
  return secrets.some((s) => s && haystack.includes(String(s)));
}

/** Read audit entries, optionally for one session, oldest first. */
export function readAuditEntries(db, { session } = {}) {
  if (!hasTable(db, 'audit_entries')) return [];
  const rows = session
    ? db.prepare('SELECT seq, ts, session, event, data_json FROM audit_entries WHERE session = ? ORDER BY seq ASC').all(session)
    : db.prepare('SELECT seq, ts, session, event, data_json FROM audit_entries ORDER BY seq ASC').all();
  return rows.map((r) => ({
    seq: Number(r.seq),
    ts: String(r.ts),
    session: String(r.session),
    event: String(r.event),
    data: safeJson(r.data_json),
  }));
}

function safeJson(value) {
  try {
    return JSON.parse(String(value));
  } catch {
    return {};
  }
}

/** Read interactions with defensive defaults so a minimal test schema also works. */
export function readInteractions(db) {
  if (!hasTable(db, 'interactions')) return [];
  return db
    .prepare('SELECT * FROM interactions ORDER BY started_at ASC')
    .all()
    .map((r) => ({
      sessionId: String(r.session_id),
      customerPseudoId: r.customer_pseudo_id ? String(r.customer_pseudo_id) : null,
      lang: r.lang ? String(r.lang) : 'unknown',
      startedAt: r.started_at ? String(r.started_at) : null,
      endedAt: r.ended_at ? String(r.ended_at) : null,
      outcomeStatus: r.outcome_status ? String(r.outcome_status) : 'unknown',
      completed: Boolean(r.completed),
      turns: Number(r.turns ?? 0),
      clarificationCount: Number(r.clarification_count ?? 0),
      repeatClarificationCount: Number(r.repeat_clarification_count ?? 0),
      bargeInCount: Number(r.barge_in_count ?? 0),
      unresolvedIntent: r.unresolved_intent ? String(r.unresolved_intent) : null,
      transferDept: r.transfer_dept ? String(r.transfer_dept) : null,
      transferReason: r.transfer_reason ? String(r.transfer_reason) : null,
      riskSignals: safeJsonArray(r.risk_signals_json),
      consentRecorded: Boolean(r.consent_recorded),
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      erasedAt: r.erased_at ? String(r.erased_at) : null,
    }));
}

function safeJsonArray(value) {
  try {
    const parsed = JSON.parse(String(value ?? '[]'));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/** Read persistent case records (done actions, pending disputes, handoffs). */
export function readCases(db) {
  if (!hasTable(db, 'cases')) return [];
  return db
    .prepare('SELECT * FROM cases ORDER BY updated_at ASC')
    .all()
    .map((r) => ({
      customerPseudoId: String(r.customer_pseudo_id),
      caseRef: String(r.case_ref),
      problem: r.problem ? String(r.problem) : null,
      language: r.language ? String(r.language) : null,
      doneActions: safeJsonArrayOf(r.done_json),
      pendingDisputes: safeJsonArrayOf(r.pending_json),
      handoffs: safeJsonArrayOf(r.handoff_json),
      updatedAt: r.updated_at ? String(r.updated_at) : null,
    }));
}

function safeJsonArrayOf(value) {
  try {
    const parsed = JSON.parse(String(value ?? '[]'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Map a session id to its language, using interactions and the call_started audit event. */
export function sessionLanguages(db) {
  const map = new Map();
  for (const i of readInteractions(db)) map.set(i.sessionId, i.lang);
  for (const e of readAuditEntries(db)) {
    if (e.event === 'call_started' && e.data?.lang) map.set(e.session, String(e.data.lang));
  }
  return map;
}

/** Pretty JSON with sorted keys removed (stable enough for evidence files). */
export function toJson(value) {
  return JSON.stringify(value, null, 2) + '\n';
}
