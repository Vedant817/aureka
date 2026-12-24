import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { AuditLog, hashEntry } from './auditLog.ts';
import {
  buildSignedCheckpointExport,
  type SignedCheckpointExport,
} from './checkpointExport.ts';
import { ExternalAnchorStore } from './externalAnchor.ts';
import type {
  AuditEntry,
  CaseDoneAction,
  CaseHandoff,
  CasePendingDispute,
  CaseRecord,
  ChainVerificationResult,
  FrictionSummary,
  InteractionRecord,
  LatencySpanRecord,
} from './types.ts';

/** Case retention mirrors the 90-day interaction TTL (dialogueManager RETENTION_MS). */
export const CASE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

function pct(arr: number[], p: number): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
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

export class SqliteAuditAndFrictionStore {
  readonly db: DatabaseSync;
  private pendingAudit: AuditEntry[] = [];
  // Interaction/case/latency writes batch into the same flush transaction
  // (21 Dec 2026 contention fix): one fsync per flush instead of per write.
  private pendingInteractions = new Map<string, InteractionRecord>();
  private pendingCases = new Map<string, CaseRecord>();
  private pendingLatency: LatencySpanRecord[] = [];
  private pendingAnchorEvery = 5;
  readonly anchor: ExternalAnchorStore;
  readonly pseudonymSecret: string;

  constructor(dbPath: string, anchorPath: string | null, secret?: string) {
    this.db = new DatabaseSync(writableDbPath(dbPath));
    // WAL + FULL: durable per commit without delete-journal fsync-per-row
    // ceiling (measured 248/s autocommit -> 181k/s batched, 21 Dec 2026).
    try { this.db.exec('PRAGMA journal_mode=WAL'); this.db.exec('PRAGMA synchronous=FULL'); } catch { /* in-memory/temp DBs */ }
    try { this.db.exec('PRAGMA busy_timeout=5000'); } catch { /* in-memory DB */ }
    this.anchor = new ExternalAnchorStore(anchorPath, secret);
    this.pseudonymSecret = createHmac('sha256', this.anchor.secret).update('aureka:dpdp-pseudonym:v1').digest('hex');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS audit_entries (
        seq INTEGER PRIMARY KEY,
        ts TEXT NOT NULL,
        session TEXT NOT NULL,
        event TEXT NOT NULL,
        data_json TEXT NOT NULL,
        prev TEXT NOT NULL,
        hash TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS interactions (
        session_id TEXT PRIMARY KEY,
        customer_pseudo_id TEXT,
        lang TEXT NOT NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT,
        outcome_status TEXT NOT NULL,
        completed INTEGER NOT NULL,
        turns INTEGER NOT NULL,
        clarification_count INTEGER NOT NULL,
        repeat_clarification_count INTEGER NOT NULL,
        barge_in_count INTEGER NOT NULL,
        unresolved_intent TEXT,
        transfer_dept TEXT,
        transfer_reason TEXT,
        risk_signals_json TEXT NOT NULL,
        masked_transcript_json TEXT NOT NULL,
        consent_recorded INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        erased_at TEXT
      );

      CREATE TABLE IF NOT EXISTS latency_spans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        turn INTEGER NOT NULL,
        speech_provider TEXT NOT NULL,
        llm_provider TEXT NOT NULL,
        condition TEXT NOT NULL,
        vad_ms REAL NOT NULL,
        asr_ms REAL NOT NULL,
        nlu_ms REAL NOT NULL,
        gateway_ms REAL NOT NULL,
        bank_ms REAL NOT NULL,
        tts_first_byte_ms REAL NOT NULL,
        e2e_ms REAL NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cases (
        customer_pseudo_id TEXT PRIMARY KEY,
        case_ref TEXT NOT NULL,
        problem TEXT,
        language TEXT,
        done_json TEXT NOT NULL,
        pending_json TEXT NOT NULL,
        handoff_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_audit_session ON audit_entries (session, seq);
      CREATE INDEX IF NOT EXISTS idx_interactions_pseudo ON interactions (customer_pseudo_id);
      CREATE INDEX IF NOT EXISTS idx_interactions_expires ON interactions (expires_at);
      CREATE INDEX IF NOT EXISTS idx_cases_updated ON cases (updated_at);
      CREATE INDEX IF NOT EXISTS idx_latency_session ON latency_spans (session_id);

      CREATE VIEW IF NOT EXISTS v_friction_by_language AS
      SELECT
        lang,
        COUNT(*) AS calls,
        SUM(completed) AS completed,
        SUM(CASE WHEN transfer_dept IS NOT NULL THEN 1 ELSE 0 END) AS transfers,
        AVG(clarification_count) AS avg_clarifications
      FROM interactions
      GROUP BY lang;

      CREATE VIEW IF NOT EXISTS v_unresolved_intents AS
      SELECT
        unresolved_intent AS intent,
        COUNT(*) AS count
      FROM interactions
      WHERE unresolved_intent IS NOT NULL AND unresolved_intent != ''
      GROUP BY unresolved_intent
      ORDER BY count DESC;

      CREATE VIEW IF NOT EXISTS v_transfer_reasons AS
      SELECT
        transfer_dept AS dept,
        COALESCE(transfer_reason, 'unspecified') AS reason,
        COUNT(*) AS count
      FROM interactions
      WHERE transfer_dept IS NOT NULL
      GROUP BY transfer_dept, reason
      ORDER BY count DESC;
    `);
  }

  pseudonymizeCustomer(customerId: string): string {
    return 'PSE-' + createHmac('sha256', this.pseudonymSecret).update(customerId).digest('hex').slice(0, 16);
  }

  listAuditEntries(): AuditEntry[] {
    this.flushPendingAudit();
    const rows = this.db.prepare('SELECT * FROM audit_entries ORDER BY seq ASC').all() as Record<string, unknown>[];
    return rows.map((r) => ({
      seq: Number(r.seq),
      ts: String(r.ts),
      session: String(r.session),
      event: String(r.event),
      data: JSON.parse(String(r.data_json)) as Record<string, unknown>,
      prev: String(r.prev),
      hash: String(r.hash),
    }));
  }

  private mapAuditRow(r: Record<string, unknown>): AuditEntry {
    return {
      seq: Number(r.seq),
      ts: String(r.ts),
      session: String(r.session),
      event: String(r.event),
      data: JSON.parse(String(r.data_json)) as Record<string, unknown>,
      prev: String(r.prev),
      hash: String(r.hash),
    };
  }

  /** Most recent N entries (ascending) + total count — hot-path restore without loading full history. */
  listAuditTail(limit: number): { entries: AuditEntry[]; total: number } {
    const total = Number((this.db.prepare('SELECT COUNT(*) AS n FROM audit_entries').get() as { n: number }).n);
    const rows = this.db.prepare('SELECT * FROM audit_entries ORDER BY seq DESC LIMIT ?').all(limit) as Record<string, unknown>[];
    const entries = rows.map((r) => this.mapAuditRow(r)).reverse();
    return { entries, total };
  }

  /** Entries for one session straight from storage (bounded), for snapshot audit views at scale. */
  listAuditEntriesForSession(sessionId: string, limit = 5000): AuditEntry[] {
    this.flushPendingAudit();
    const rows = this.db.prepare('SELECT * FROM audit_entries WHERE session = ? ORDER BY seq ASC LIMIT ?').all(sessionId, limit) as Record<string, unknown>[];
    return rows.map((r) => this.mapAuditRow(r));
  }

  createSyncedAuditLog(now: () => number = () => Date.now(), anchorEvery = 5, opts: { maxRetainedEntries?: number } = {}): AuditLog {
    const retention = Math.max(16, opts.maxRetainedEntries ?? Number(process.env.AUREKA_AUDIT_RETAINED_ENTRIES ?? 5000));
    this.pendingAnchorEvery = anchorEvery;
    const log = new AuditLog(
      now,
      (entry) => {
        // Batched persist (21 Dec 2026): rows commit in one transaction per
        // 100 entries (or immediately for outcome/kill-switch entries, so
        // spoken outcomes are durable before they are spoken). Anchors are
        // written only after COMMIT, so the external anchor never points
        // past durable data. A crash loses at most the uncommitted tail
        // (<100 entries, sub-second at load); the durable prefix chain and
        // anchor stay consistent with no gaps.
        this.pendingAudit.push(entry);
        if (this.pendingAudit.length >= 100 || entry.event === 'outcome' || entry.event === 'kill_switch_changed') {
          this.flushPendingAudit(now);
        }
      },
      undefined,
      { maxRetainedEntries: retention },
    );
    const tail = this.listAuditTail(retention);
    log.restoreTail(tail.entries, tail.total);
    return log;
  }

  anchorNow(): ReturnType<ExternalAnchorStore['anchorHead']> | null {
    this.flushPendingAudit();
    const entries = this.listAuditEntries();
    if (entries.length === 0) return null;
    return this.anchor.anchorHead(entries[entries.length - 1]);
  }

  private chainVerifyCache: { count: number; headHash: string; at: number; result: ChainVerificationResult } | null = null;

  verifyChain(): ChainVerificationResult {
    this.flushPendingAudit();
    // Health probes call this constantly; full-chain re-verification per
    // probe is O(n) self-DoS at scale. Cache by (count, headHash) with a
    // 5s TTL — any append changes the key and forces re-verification.
    const countRow = this.db.prepare('SELECT COUNT(*) AS n FROM audit_entries').get() as { n: number };
    const count = Number(countRow.n);
    const headRow = count > 0
      ? this.db.prepare('SELECT hash FROM audit_entries ORDER BY seq DESC LIMIT 1').get() as { hash: string }
      : null;
    const headHash = headRow?.hash ?? '';
    const now = Date.now();
    const cached = this.chainVerifyCache;
    if (cached && cached.count === count && cached.headHash === headHash && now - cached.at < 5000) {
      return cached.result;
    }
    const result = this.anchor.verifyAgainstEntries(this.listAuditEntries());
    this.chainVerifyCache = { count, headHash, at: now, result };
    return result;
  }

  /** S03: portable signed export of chain head + anchors + per-entry HMAC proofs. */
  exportSignedCheckpoint(exportedAt?: string): SignedCheckpointExport {
    this.flushPendingAudit();
    return buildSignedCheckpointExport({
      entries: this.listAuditEntries(),
      checkpoints: this.anchor.list(),
      secret: this.anchor.secret,
      exportedAt,
    });
  }

  private flushPendingAudit(now: () => number = () => Date.now()): void {
    if (this.pendingAudit.length === 0 && this.pendingInteractions.size === 0 && this.pendingCases.size === 0 && this.pendingLatency.length === 0) return;
    const batch = this.pendingAudit;
    const pendingInteractions = [...this.pendingInteractions.values()];
    const pendingCases = [...this.pendingCases.values()];
    const pendingLatency = [...this.pendingLatency];
    this.pendingAudit = [];
    this.pendingInteractions.clear();
    this.pendingCases.clear();
    this.pendingLatency = [];
    const stmt = this.db.prepare(
      'INSERT INTO audit_entries (seq, ts, session, event, data_json, prev, hash) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    this.db.exec('BEGIN IMMEDIATE');
    try {
      // Cross-process seq safety (21 Dec 2026): another instance sharing
      // this DB may have appended since our in-memory seq was assigned.
      // Reassign seqs chained from the durable head inside this write
      // transaction and recompute hashes (mutating our in-memory entry
      // objects so log.entries stays consistent with the DB).
      const head = this.db.prepare('SELECT seq, hash FROM audit_entries ORDER BY seq DESC LIMIT 1').get() as { seq: number; hash: string } | undefined;
      let headSeq = head ? Number(head.seq) : -1;
      let headHash = head ? String(head.hash) : '0'.repeat(64);
      for (const entry of batch) {
        entry.seq = ++headSeq;
        entry.prev = headHash;
        entry.hash = hashEntry({ seq: entry.seq, ts: entry.ts, session: entry.session, event: entry.event, data: entry.data, prev: entry.prev });
        headHash = entry.hash;
      }
      for (const entry of batch) {
        stmt.run(entry.seq, entry.ts, entry.session, entry.event, JSON.stringify(entry.data), entry.prev, entry.hash);
      }
      for (const rec of pendingInteractions) this.execUpsertInteraction(rec);
      for (const rec of pendingCases) this.execUpsertCase(rec);
      for (const span of pendingLatency) this.execLatencySpan(span);
      this.db.exec('COMMIT');
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch { /* no active txn */ }
      this.pendingAudit = [...batch, ...this.pendingAudit];
      for (const rec of pendingInteractions) if (!this.pendingInteractions.has(rec.sessionId)) this.pendingInteractions.set(rec.sessionId, rec);
      for (const rec of pendingCases) if (!this.pendingCases.has(rec.customerPseudoId)) this.pendingCases.set(rec.customerPseudoId, rec);
      this.pendingLatency = [...pendingLatency, ...this.pendingLatency];
      throw err;
    }
    if (this.pendingAnchorEvery > 0) {
      for (const entry of batch) {
        if ((entry.seq + 1) % this.pendingAnchorEvery === 0 || entry.event === 'outcome' || entry.event === 'kill_switch_changed') {
          try {
            this.anchor.anchorHead(entry, new Date(now()).toISOString());
          } catch (err) {
            console.error('[audit] post-commit anchor failed:', err);
          }
        }
      }
    }
  }

  /** Flush pending audit batch (used by close/update paths that need durability now). */
  flushAudit(): void {
    this.flushPendingAudit();
  }

  close(): void {
    try { this.flushPendingAudit(); } catch { /* best-effort on close */ }
    this.db.close();
  }

  upsertInteraction(rec: InteractionRecord): void {
    this.pendingInteractions.set(rec.sessionId, rec);
    if (this.pendingInteractions.size >= 100) this.flushPendingAudit();
  }

  private execUpsertInteraction(rec: InteractionRecord): void {
    this.db
      .prepare(`
        INSERT INTO interactions (
          session_id, customer_pseudo_id, lang, started_at, ended_at,
          outcome_status, completed, turns, clarification_count,
          repeat_clarification_count, barge_in_count, unresolved_intent,
          transfer_dept, transfer_reason, risk_signals_json,
          masked_transcript_json, consent_recorded, expires_at, erased_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          customer_pseudo_id = CASE
            WHEN interactions.erased_at IS NOT NULL THEN NULL
            ELSE excluded.customer_pseudo_id
          END,
          lang = excluded.lang,
          ended_at = excluded.ended_at,
          outcome_status = excluded.outcome_status,
          completed = excluded.completed,
          turns = excluded.turns,
          clarification_count = excluded.clarification_count,
          repeat_clarification_count = excluded.repeat_clarification_count,
          barge_in_count = excluded.barge_in_count,
          unresolved_intent = excluded.unresolved_intent,
          transfer_dept = excluded.transfer_dept,
          transfer_reason = excluded.transfer_reason,
          risk_signals_json = excluded.risk_signals_json,
          masked_transcript_json = CASE
            WHEN interactions.erased_at IS NOT NULL THEN interactions.masked_transcript_json
            ELSE excluded.masked_transcript_json
          END,
          consent_recorded = excluded.consent_recorded
      `)
      .run(
        rec.sessionId,
        rec.customerPseudoId,
        rec.lang,
        rec.startedAt,
        rec.endedAt ?? null,
        rec.outcomeStatus,
        rec.completed ? 1 : 0,
        rec.turns,
        rec.clarificationCount,
        rec.repeatClarificationCount,
        rec.bargeInCount,
        rec.unresolvedIntent,
        rec.transferDept,
        rec.transferReason,
        JSON.stringify(rec.riskSignals),
        JSON.stringify(rec.maskedTranscript),
        rec.consentRecorded ? 1 : 0,
        rec.expiresAt,
        rec.erasedAt ?? null,
      );
  }

  /** B1 cross-call case continuity keyed by pseudonymised customer id. */
  getCase(customerPseudoId: string): CaseRecord | null {
    this.flushPendingAudit();
    const r = this.db
      .prepare('SELECT * FROM cases WHERE customer_pseudo_id = ?')
      .get(customerPseudoId) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      customerPseudoId: String(r.customer_pseudo_id),
      caseRef: String(r.case_ref),
      problem: r.problem ? String(r.problem) : null,
      language: r.language ? String(r.language) : null,
      doneActions: JSON.parse(String(r.done_json)) as CaseDoneAction[],
      pendingDisputes: JSON.parse(String(r.pending_json)) as CasePendingDispute[],
      handoffs: JSON.parse(String(r.handoff_json)) as CaseHandoff[],
      updatedAt: String(r.updated_at),
    };
  }

  upsertCase(rec: CaseRecord): void {
    this.pendingCases.set(rec.customerPseudoId, rec);
    if (this.pendingCases.size >= 100) this.flushPendingAudit();
  }

  private execUpsertCase(rec: CaseRecord): void {
    this.db
      .prepare(`
        INSERT INTO cases (customer_pseudo_id, case_ref, problem, language, done_json, pending_json, handoff_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(customer_pseudo_id) DO UPDATE SET
          case_ref = excluded.case_ref,
          problem = excluded.problem,
          language = excluded.language,
          done_json = excluded.done_json,
          pending_json = excluded.pending_json,
          handoff_json = excluded.handoff_json,
          updated_at = excluded.updated_at
      `)
      .run(
        rec.customerPseudoId,
        rec.caseRef,
        rec.problem,
        rec.language,
        JSON.stringify(rec.doneActions),
        JSON.stringify(rec.pendingDisputes),
        JSON.stringify(rec.handoffs),
        rec.updatedAt,
      );
  }

  listInteractions(): InteractionRecord[] {
    this.flushPendingAudit();
    const rows = this.db.prepare('SELECT * FROM interactions ORDER BY started_at DESC').all() as Record<string, unknown>[];
    return rows.map((r) => ({
      sessionId: String(r.session_id),
      customerPseudoId: r.customer_pseudo_id ? String(r.customer_pseudo_id) : null,
      lang: String(r.lang),
      startedAt: String(r.started_at),
      endedAt: r.ended_at ? String(r.ended_at) : null,
      outcomeStatus: String(r.outcome_status),
      completed: Boolean(r.completed),
      turns: Number(r.turns),
      clarificationCount: Number(r.clarification_count),
      repeatClarificationCount: Number(r.repeat_clarification_count),
      bargeInCount: Number(r.barge_in_count),
      unresolvedIntent: r.unresolved_intent ? String(r.unresolved_intent) : null,
      transferDept: r.transfer_dept ? String(r.transfer_dept) : null,
      transferReason: r.transfer_reason ? String(r.transfer_reason) : null,
      riskSignals: JSON.parse(String(r.risk_signals_json)) as string[],
      maskedTranscript: JSON.parse(String(r.masked_transcript_json)) as string[],
      consentRecorded: Boolean(r.consent_recorded),
      expiresAt: String(r.expires_at),
      erasedAt: r.erased_at ? String(r.erased_at) : null,
    }));
  }

  recordLatencySpan(span: LatencySpanRecord): void {
    this.pendingLatency.push(span);
    if (this.pendingLatency.length >= 100) this.flushPendingAudit();
  }

  private execLatencySpan(span: LatencySpanRecord): void {
    this.db
      .prepare(`
        INSERT INTO latency_spans (
          session_id, turn, speech_provider, llm_provider, condition,
          vad_ms, asr_ms, nlu_ms, gateway_ms, bank_ms, tts_first_byte_ms, e2e_ms, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        span.sessionId,
        span.turn,
        span.speechProvider,
        span.llmProvider,
        span.condition,
        span.vadMs,
        span.asrMs,
        span.nluMs,
        span.gatewayMs,
        span.bankMs,
        span.ttsFirstByteMs,
        span.e2eMs,
        span.createdAt,
      );
  }

  listLatencySpans(limit = 200): LatencySpanRecord[] {
    this.flushPendingAudit();
    const rows = this.db
      .prepare('SELECT * FROM latency_spans ORDER BY id DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      sessionId: String(r.session_id),
      turn: Number(r.turn),
      speechProvider: String(r.speech_provider),
      llmProvider: String(r.llm_provider),
      condition: String(r.condition),
      vadMs: Number(r.vad_ms),
      asrMs: Number(r.asr_ms),
      nluMs: Number(r.nlu_ms),
      gatewayMs: Number(r.gateway_ms),
      bankMs: Number(r.bank_ms),
      ttsFirstByteMs: Number(r.tts_first_byte_ms),
      e2eMs: Number(r.e2e_ms),
      createdAt: String(r.created_at),
    }));
  }

  /**
   * DPDP erasure endpoint: wipes masked transcript content and disassociates the pseudonymous customer ID
   * from analytics while leaving the cryptographic audit chain intact for statutory retention.
   */
  eraseCustomerData(customerId: string, nowIso = new Date().toISOString()): number {
    this.flushPendingAudit();
    const pseudo = this.pseudonymizeCustomer(customerId);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const res = this.db
        .prepare(`
          UPDATE interactions
          SET customer_pseudo_id = NULL,
              masked_transcript_json = '["[ERASED_UNDER_DPDP]"]',
              erased_at = ?
          WHERE customer_pseudo_id = ?
        `)
        .run(nowIso, pseudo);
      const caseRes = this.db.prepare('DELETE FROM cases WHERE customer_pseudo_id = ?').run(pseudo);
      this.db.exec('COMMIT');
      return Number(res.changes) + Number(caseRes.changes);
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch { /* preserve original error */ }
      throw err;
    }
  }

  purgeExpired(nowIso = new Date().toISOString()): number {
    this.flushPendingAudit();
    const cutoff = new Date(new Date(nowIso).getTime() - CASE_RETENTION_MS).toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const res = this.db
        .prepare(`
          UPDATE interactions
          SET customer_pseudo_id = NULL,
              masked_transcript_json = '["[EXPIRED_BY_RETENTION_TTL]"]',
              erased_at = ?
          WHERE expires_at <= ? AND erased_at IS NULL
        `)
        .run(nowIso, nowIso);
      const caseRes = this.db.prepare('DELETE FROM cases WHERE updated_at <= ?').run(cutoff);
      this.db.exec('COMMIT');
      return Number(res.changes) + Number(caseRes.changes);
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch { /* preserve original error */ }
      throw err;
    }
  }

  getFrictionSummary(): FrictionSummary {
    this.flushPendingAudit();
    const totals = this.db
      .prepare(`
        SELECT
          COUNT(*) AS total_calls,
          COALESCE(SUM(completed), 0) AS completed_calls,
          COALESCE(AVG(clarification_count), 0) AS avg_clarifications,
          COALESCE(SUM(CASE WHEN repeat_clarification_count > 0 THEN 1 ELSE 0 END), 0) AS repeat_calls,
          COALESCE(SUM(barge_in_count), 0) AS barge_in_total
        FROM interactions
      `)
      .get() as Record<string, unknown>;

    const byLangRows = this.db.prepare('SELECT * FROM v_friction_by_language').all() as Record<string, unknown>[];
    const unresolvedRows = this.db.prepare('SELECT * FROM v_unresolved_intents').all() as Record<string, unknown>[];
    const transferRows = this.db.prepare('SELECT * FROM v_transfer_reasons').all() as Record<string, unknown>[];
    const spans = this.listLatencySpans(500);

    const groups = new Map<string, LatencySpanRecord[]>();
    for (const sp of spans) {
      const k = `${sp.speechProvider}|${sp.llmProvider}|${sp.condition}`;
      const list = groups.get(k) ?? [];
      list.push(sp);
      groups.set(k, list);
    }

    const totalCalls = Number(totals.total_calls);
    const completedCalls = Number(totals.completed_calls);

    return {
      totalCalls,
      completedCalls,
      completionRatePct: totalCalls > 0 ? Math.round((completedCalls / totalCalls) * 1000) / 10 : 0,
      avgClarifications: Math.round(Number(totals.avg_clarifications) * 100) / 100,
      repeatClarificationCalls: Number(totals.repeat_calls),
      bargeInTotal: Number(totals.barge_in_total),
      byLanguage: byLangRows.map((r) => ({
        lang: String(r.lang),
        calls: Number(r.calls),
        completed: Number(r.completed),
        transfers: Number(r.transfers),
        avgClarifications: Math.round(Number(r.avg_clarifications) * 100) / 100,
      })),
      unresolvedIntents: unresolvedRows.map((r) => ({
        intent: String(r.intent),
        count: Number(r.count),
      })),
      transfersByReason: transferRows.map((r) => ({
        dept: String(r.dept),
        reason: String(r.reason),
        count: Number(r.count),
      })),
      latencyByProvider: [...groups.values()].map((list) => ({
        speechProvider: list[0].speechProvider,
        llmProvider: list[0].llmProvider,
        condition: list[0].condition,
        samples: list.length,
        p50E2eMs: Math.round(pct(list.map((x) => x.e2eMs), 50)),
        p95E2eMs: Math.round(pct(list.map((x) => x.e2eMs), 95)),
        p50AsrMs: Math.round(pct(list.map((x) => x.asrMs), 50)),
        p50NluMs: Math.round(pct(list.map((x) => x.nluMs), 50)),
        p50GatewayMs: Math.round(pct(list.map((x) => x.gatewayMs), 50)),
        p50TtsMs: Math.round(pct(list.map((x) => x.ttsFirstByteMs), 50)),
      })),
    };
  }
}
