import { createHmac } from 'node:crypto';
import pg from 'pg';
import { AuditLog, GENESIS_HASH, hashEntry } from './auditLog.ts';
import { buildSignedCheckpointExport, type SignedCheckpointExport } from './checkpointExport.ts';
import { computeAnchorHash, ExternalAnchorStore, safeEqualHex, signAnchorHash } from './externalAnchor.ts';
import type {
  AuditEntry,
  CaseRecord,
  ChainVerificationResult,
  FrictionSummary,
  InteractionRecord,
  LatencySpanRecord,
} from './types.ts';

function pct(arr: number[], p: number): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

/**
 * Postgres-backed audit + friction store (21 Dec 2026 scale-out): same
 * surface as SqliteAuditAndFrictionStore behind the existing callers.
 *
 * - Appends buffer in memory and flush in batched transactions
 *   (>=100 entries, or immediately on outcome/kill-switch entries);
 *   seqs are reassigned chained from the durable head inside an
 *   advisory-locked transaction, so multiple writer processes share one
 *   gapless chain (the SQLite shared-file path does the same under
 *   BEGIN IMMEDIATE). Anchors are written only after COMMIT.
 * - Synchronous reads serve in-memory caches loaded at init (interactions,
 *   cases, latency tail, audit tail window) and updated on writes —
 *   read-your-writes within the process; other instances' writes become
 *   visible on cache refresh (periodic + after own flushes). Full-chain
 *   verification is verifyChainAsync() (used by /api/audit/verify);
 *   verifyChain() returns the last computed cached result (health-safe).
 * - listAuditEntries() returns the cached tail window in PG mode
 *   (documented); full exports go through exportSignedCheckpointAsync().
 */
export class PgAuditStore {
  readonly anchor: ExternalAnchorStore;
  readonly pseudonymSecret: string;
  private pool: pg.Pool;
  private pendingAudit: AuditEntry[] = [];
  private pendingInteractions = new Map<string, InteractionRecord>();
  private pendingCases = new Map<string, CaseRecord>();
  private pendingLatency: LatencySpanRecord[] = [];
  private pendingAnchorEvery = 5;
  private flushInFlight: Promise<void> | null = null;
  private interactions = new Map<string, InteractionRecord>();
  private cases = new Map<string, CaseRecord>();
  private latency: LatencySpanRecord[] = [];
  private tail: AuditEntry[] = [];
  private tailTotal = 0;
  private chainCache: { result: ChainVerificationResult; at: number } | null = null;
  private chainRefreshTimer: ReturnType<typeof setInterval> | null = null;
  private ready = false;

  constructor(connectionString: string, anchorPath: string | null, secret?: string) {
    this.pool = new pg.Pool({ connectionString, max: 8, connectionTimeoutMillis: 30000 });
    this.pool.on('error', (err: unknown) => {
      console.error('[pg-audit] pool error (kept serving):', err instanceof Error ? err.message : String(err));
    });
    this.anchor = new ExternalAnchorStore(anchorPath, secret);
    this.pseudonymSecret = createHmac('sha256', this.anchor.secret).update('aureka:dpdp-pseudonym:v1').digest('hex');
  }

  async init(): Promise<this> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS audit_entries (
        seq BIGINT PRIMARY KEY, ts TEXT NOT NULL, session TEXT NOT NULL,
        event TEXT NOT NULL, data_json TEXT NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS interactions (
        session_id TEXT PRIMARY KEY, customer_pseudo_id TEXT, lang TEXT NOT NULL,
        started_at TEXT NOT NULL, ended_at TEXT, outcome_status TEXT NOT NULL,
        completed INTEGER NOT NULL, turns INTEGER NOT NULL, clarification_count INTEGER NOT NULL,
        repeat_clarification_count INTEGER NOT NULL, barge_in_count INTEGER NOT NULL,
        unresolved_intent TEXT, transfer_dept TEXT, transfer_reason TEXT,
        risk_signals_json TEXT NOT NULL, masked_transcript_json TEXT NOT NULL,
        consent_recorded INTEGER NOT NULL, expires_at TEXT NOT NULL, erased_at TEXT
      );
      CREATE TABLE IF NOT EXISTS cases (
        customer_pseudo_id TEXT PRIMARY KEY, case_ref TEXT NOT NULL, problem TEXT,
        language TEXT, done_json TEXT NOT NULL, pending_json TEXT NOT NULL,
        handoff_json TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS latency_spans (
        id SERIAL PRIMARY KEY, session_id TEXT NOT NULL, turn INTEGER NOT NULL,
        speech_provider TEXT NOT NULL, llm_provider TEXT NOT NULL, condition TEXT NOT NULL,
        vad_ms DOUBLE PRECISION, asr_ms DOUBLE PRECISION, nlu_ms DOUBLE PRECISION,
        gateway_ms DOUBLE PRECISION, bank_ms DOUBLE PRECISION,
        tts_first_byte_ms DOUBLE PRECISION, e2e_ms DOUBLE PRECISION, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_session ON audit_entries (session, seq);
      CREATE INDEX IF NOT EXISTS idx_interactions_pseudo ON interactions (customer_pseudo_id);
      CREATE INDEX IF NOT EXISTS idx_interactions_expires ON interactions (expires_at);
      CREATE INDEX IF NOT EXISTS idx_cases_updated ON cases (updated_at);
      CREATE INDEX IF NOT EXISTS idx_latency_session ON latency_spans (session_id);
    `);
    await this.reloadCaches();
    this.ready = true;
    await this.refreshChainCache();
    this.chainRefreshTimer = setInterval(() => { void this.refreshChainCache(); }, 5000);
    this.chainRefreshTimer.unref?.();
    return this;
  }

  private assertReady(): void {
    if (!this.ready) throw new Error('PgAuditStore not initialized (await init() first)');
  }

  private async reloadCaches(): Promise<void> {
    const [tailRes, countRes, intRes, caseRes, latRes] = await Promise.all([
      this.pool.query('SELECT * FROM audit_entries ORDER BY seq DESC LIMIT 5000'),
      this.pool.query('SELECT COUNT(*) AS n FROM audit_entries'),
      this.pool.query('SELECT * FROM interactions'),
      this.pool.query('SELECT * FROM cases'),
      this.pool.query('SELECT * FROM latency_spans ORDER BY id DESC LIMIT 5000'),
    ]);
    this.tail = tailRes.rows.map((r: Record<string, unknown>) => this.mapEntryRow(r)).reverse();
    this.tailTotal = Number(countRes.rows[0].n);
    this.interactions = new Map(intRes.rows.map((r: Record<string, unknown>) => {
      const rec = this.mapInteractionRow(r);
      return [rec.sessionId, rec] as const;
    }));
    this.cases = new Map(caseRes.rows.map((r: Record<string, unknown>) => {
      const rec = this.mapCaseRow(r);
      return [rec.customerPseudoId, rec] as const;
    }));
    this.latency = latRes.rows.map((r: Record<string, unknown>) => this.mapLatencyRow(r)).reverse();
  }

  private mapEntryRow(r: Record<string, unknown>): AuditEntry {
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

  private mapInteractionRow(r: Record<string, unknown>): InteractionRecord {
    return {
      sessionId: String(r.session_id),
      customerPseudoId: r.customer_pseudo_id == null ? null : String(r.customer_pseudo_id),
      lang: String(r.lang) as InteractionRecord['lang'],
      startedAt: String(r.started_at),
      endedAt: r.ended_at == null ? null : String(r.ended_at),
      outcomeStatus: String(r.outcome_status) as InteractionRecord['outcomeStatus'],
      completed: Boolean(r.completed),
      turns: Number(r.turns),
      clarificationCount: Number(r.clarification_count),
      repeatClarificationCount: Number(r.repeat_clarification_count),
      bargeInCount: Number(r.barge_in_count),
      unresolvedIntent: r.unresolved_intent == null ? null : String(r.unresolved_intent),
      transferDept: r.transfer_dept == null ? null : String(r.transfer_dept),
      transferReason: r.transfer_reason == null ? null : String(r.transfer_reason),
      riskSignals: JSON.parse(String(r.risk_signals_json)) as string[],
      maskedTranscript: JSON.parse(String(r.masked_transcript_json)) as string[],
      consentRecorded: Boolean(r.consent_recorded),
      expiresAt: String(r.expires_at),
      erasedAt: r.erased_at == null ? null : String(r.erased_at),
    };
  }

  private mapCaseRow(r: Record<string, unknown>): CaseRecord {
    return {
      customerPseudoId: String(r.customer_pseudo_id),
      caseRef: String(r.case_ref),
      problem: r.problem == null ? null : String(r.problem),
      language: r.language == null ? null : String(r.language),
      doneActions: JSON.parse(String(r.done_json)) as CaseRecord['doneActions'],
      pendingDisputes: JSON.parse(String(r.pending_json)) as CaseRecord['pendingDisputes'],
      handoffs: JSON.parse(String(r.handoff_json)) as CaseRecord['handoffs'],
      updatedAt: String(r.updated_at),
    };
  }

  private mapLatencyRow(r: Record<string, unknown>): LatencySpanRecord {
    return {
      sessionId: String(r.session_id),
      turn: Number(r.turn),
      speechProvider: String(r.speech_provider),
      llmProvider: String(r.llm_provider),
      condition: String(r.condition),
      vadMs: r.vad_ms == null ? 0 : Number(r.vad_ms),
      asrMs: r.asr_ms == null ? 0 : Number(r.asr_ms),
      nluMs: r.nlu_ms == null ? 0 : Number(r.nlu_ms),
      gatewayMs: r.gateway_ms == null ? 0 : Number(r.gateway_ms),
      bankMs: r.bank_ms == null ? 0 : Number(r.bank_ms),
      ttsFirstByteMs: r.tts_first_byte_ms == null ? 0 : Number(r.tts_first_byte_ms),
      e2eMs: r.e2e_ms == null ? 0 : Number(r.e2e_ms),
      createdAt: String(r.created_at),
    };
  }

  pseudonymizeCustomer(customerId: string): string {
    return 'PSE-' + createHmac('sha256', this.pseudonymSecret).update(customerId).digest('hex').slice(0, 16);
  }

  createSyncedAuditLog(now: () => number = () => Date.now(), anchorEvery = 5, opts: { maxRetainedEntries?: number } = {}): AuditLog {
    this.assertReady();
    this.pendingAnchorEvery = anchorEvery;
    const retention = Math.max(16, opts.maxRetainedEntries ?? Number(process.env.AUREKA_AUDIT_RETAINED_ENTRIES ?? 5000));
    const log = new AuditLog(
      now,
      (entry) => {
        this.pendingAudit.push(entry);
        if (this.pendingAudit.length >= 100 || entry.event === 'outcome' || entry.event === 'kill_switch_changed') {
          void this.flushPendingAudit().catch((err) => console.error('[pg-audit] flush failed:', err instanceof Error ? err.message : String(err)));
        }
      },
      undefined,
      { maxRetainedEntries: retention },
    );
    log.restoreTail(this.tail.slice(-retention), this.tailTotal);
    return log;
  }

  private triggerFlushIfNeeded(): void {
    if (this.pendingInteractions.size >= 100 || this.pendingCases.size >= 100 || this.pendingLatency.length >= 100) {
      void this.flushPendingAudit().catch((err) => console.error('[pg-audit] flush failed:', err instanceof Error ? err.message : String(err)));
    }
  }

  async flushPendingAudit(): Promise<void> {
    if (this.flushInFlight) return this.flushInFlight;
    if (this.pendingAudit.length === 0 && this.pendingInteractions.size === 0 && this.pendingCases.size === 0 && this.pendingLatency.length === 0) return;
    this.flushInFlight = this.doFlush().finally(() => { this.flushInFlight = null; });
    return this.flushInFlight;
  }

  private async doFlush(): Promise<void> {
    const batch = this.pendingAudit;
    const pendingInteractions = [...this.pendingInteractions.values()];
    const pendingCases = [...this.pendingCases.values()];
    const pendingLatency = [...this.pendingLatency];
    this.pendingAudit = [];
    this.pendingInteractions.clear();
    this.pendingCases.clear();
    this.pendingLatency = [];
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(424244)');
      const headRes = await client.query('SELECT seq, hash FROM audit_entries ORDER BY seq DESC LIMIT 1');
      let headSeq = headRes.rows[0] ? Number(headRes.rows[0].seq) : -1;
      let headHash = headRes.rows[0] ? String(headRes.rows[0].hash) : '0'.repeat(64);
      for (const entry of batch) {
        entry.seq = ++headSeq;
        entry.prev = headHash;
        entry.hash = hashEntry({ seq: entry.seq, ts: entry.ts, session: entry.session, event: entry.event, data: entry.data, prev: entry.prev });
        headHash = entry.hash;
      }
      const INSERT_BATCH_SIZE = 1000;
      for (let start = 0; start < batch.length; start += INSERT_BATCH_SIZE) {
        const chunk = batch.slice(start, start + INSERT_BATCH_SIZE);
        const values: unknown[] = [];
        const tuples: string[] = [];
        chunk.forEach((e, i) => {
          const b = i * 7;
          tuples.push(`($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7})`);
          values.push(e.seq, e.ts, e.session, e.event, JSON.stringify(e.data), e.prev, e.hash);
        });
        await client.query(`INSERT INTO audit_entries (seq, ts, session, event, data_json, prev, hash) VALUES ${tuples.join(',')}`, values);
      }
      for (const rec of pendingInteractions) {
        await client.query(`
          INSERT INTO interactions (
            session_id, customer_pseudo_id, lang, started_at, ended_at,
            outcome_status, completed, turns, clarification_count,
            repeat_clarification_count, barge_in_count, unresolved_intent,
            transfer_dept, transfer_reason, risk_signals_json,
            masked_transcript_json, consent_recorded, expires_at, erased_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
          ON CONFLICT (session_id) DO UPDATE SET
            customer_pseudo_id = CASE WHEN interactions.erased_at IS NOT NULL THEN NULL ELSE excluded.customer_pseudo_id END,
            lang = excluded.lang, ended_at = excluded.ended_at, outcome_status = excluded.outcome_status,
            completed = excluded.completed, turns = excluded.turns,
            clarification_count = excluded.clarification_count,
            repeat_clarification_count = excluded.repeat_clarification_count,
            barge_in_count = excluded.barge_in_count, unresolved_intent = excluded.unresolved_intent,
            transfer_dept = excluded.transfer_dept, transfer_reason = excluded.transfer_reason,
            risk_signals_json = excluded.risk_signals_json,
            masked_transcript_json = CASE WHEN interactions.erased_at IS NOT NULL THEN interactions.masked_transcript_json ELSE excluded.masked_transcript_json END,
            consent_recorded = excluded.consent_recorded
        `, [
          rec.sessionId, rec.customerPseudoId, rec.lang, rec.startedAt, rec.endedAt ?? null,
          rec.outcomeStatus, rec.completed ? 1 : 0, rec.turns, rec.clarificationCount,
          rec.repeatClarificationCount, rec.bargeInCount, rec.unresolvedIntent,
          rec.transferDept, rec.transferReason, JSON.stringify(rec.riskSignals),
          JSON.stringify(rec.maskedTranscript), rec.consentRecorded ? 1 : 0, rec.expiresAt, rec.erasedAt ?? null,
        ]);
      }
      for (const rec of pendingCases) {
        await client.query(`
          INSERT INTO cases (customer_pseudo_id, case_ref, problem, language, done_json, pending_json, handoff_json, updated_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
          ON CONFLICT (customer_pseudo_id) DO UPDATE SET
            case_ref = excluded.case_ref, problem = excluded.problem, language = excluded.language,
            done_json = excluded.done_json, pending_json = excluded.pending_json,
            handoff_json = excluded.handoff_json, updated_at = excluded.updated_at
        `, [rec.customerPseudoId, rec.caseRef, rec.problem, rec.language, JSON.stringify(rec.doneActions), JSON.stringify(rec.pendingDisputes), JSON.stringify(rec.handoffs), rec.updatedAt]);
      }
      for (const span of pendingLatency) {
        await client.query(
          'INSERT INTO latency_spans (session_id, turn, speech_provider, llm_provider, condition, vad_ms, asr_ms, nlu_ms, gateway_ms, bank_ms, tts_first_byte_ms, e2e_ms, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
          [span.sessionId, span.turn, span.speechProvider, span.llmProvider, span.condition, span.vadMs, span.asrMs, span.nluMs, span.gatewayMs, span.bankMs, span.ttsFirstByteMs, span.e2eMs, span.createdAt],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      this.pendingAudit = [...batch, ...this.pendingAudit];
      for (const rec of pendingInteractions) if (!this.pendingInteractions.has(rec.sessionId)) this.pendingInteractions.set(rec.sessionId, rec);
      for (const rec of pendingCases) if (!this.pendingCases.has(rec.customerPseudoId)) this.pendingCases.set(rec.customerPseudoId, rec);
      this.pendingLatency = [...pendingLatency, ...this.pendingLatency];
      throw err;
    } finally {
      client.release();
    }
    // Post-commit: tail cache + anchors (never ahead of durable data).
    for (const entry of batch) {
      this.tail.push(entry);
      if (this.tail.length > 5000) this.tail.splice(0, this.tail.length - 5000);
    }
    this.tailTotal += batch.length;
    if (this.pendingAnchorEvery > 0) {
      for (const entry of batch) {
        if ((entry.seq + 1) % this.pendingAnchorEvery === 0 || entry.event === 'outcome' || entry.event === 'kill_switch_changed') {
          try {
            this.anchor.anchorHead(entry, new Date().toISOString());
          } catch (err) {
            console.error('[pg-audit] post-commit anchor failed:', err instanceof Error ? err.message : String(err));
          }
        }
      }
    }
    // Keep last verified result served (throttled refresh updates it);
    // nulling here would make health flap false between flushes.
    void this.refreshChainCache();
  }

  /** Sync API compatibility: triggers an async flush (durable within ms). */
  flushAudit(): void {
    void this.flushPendingAudit().catch(() => undefined);
  }

  async flushAuditAsync(): Promise<void> {
    await this.flushPendingAudit();
  }

  listAuditEntries(): AuditEntry[] {
    this.assertReady();
    return [...this.tail, ...this.pendingAudit];
  }

  listAuditEntriesForSession(sessionId: string, limit = 5000): AuditEntry[] {
    this.assertReady();
    return [...this.tail, ...this.pendingAudit].filter((e) => e.session === sessionId).slice(0, limit);
  }

  /** Latest N entries for one session from the in-memory tail (hot path). */
  listRecentAuditEntriesForSession(sessionId: string, limit = 6): AuditEntry[] {
    this.assertReady();
    const all = [...this.tail, ...this.pendingAudit];
    const out: AuditEntry[] = [];
    for (let i = all.length - 1; i >= 0 && out.length < limit; i--) {
      const e = all[i]!;
      if (e.session === sessionId) out.push(e);
    }
    return out.reverse();
  }

  async listAuditEntriesForSessionAsync(sessionId: string, limit = 5000): Promise<AuditEntry[]> {
    await this.flushPendingAudit();
    const res = await this.pool.query('SELECT * FROM audit_entries WHERE session = $1 ORDER BY seq ASC LIMIT $2', [sessionId, limit]);
    return res.rows.map((r: Record<string, unknown>) => this.mapEntryRow(r));
  }

  anchorNow(): ReturnType<ExternalAnchorStore['anchorHead']> | null {
    this.assertReady();
    const head = this.tail[this.tail.length - 1] ?? this.pendingAudit[this.pendingAudit.length - 1];
    if (!head) return null;
    return this.anchor.anchorHead(head, new Date().toISOString());
  }

  private chainRefreshInFlight: Promise<void> | null = null;
  private lastChainRefreshAt = 0;

  private lastVerifiedSeq = -1;
  private lastVerifiedHash: string = GENESIS_HASH;
  private lastVerifiedAnchorIdx = 0;
  private lastVerifiedAnchorHash: string = GENESIS_HASH;
  private lastVerifiedAnchorEntrySeq = -1;

  private async refreshChainCache(): Promise<void> {
    if (!this.ready) return;
    // Incremental verification (21 Dec 2026 soak fix): full rescans every
    // 30s became O(chain) CPU storms as the table grew (p95 blowup in the
    // 100k-turn soak). Verify only entries/anchors appended since the last
    // verified point, chained from the last verified hash; any mismatch
    // falls back to one full verifyChainAsync scan.
    const now = Date.now();
    if (now - this.lastChainRefreshAt < 30000) return;
    if (this.chainRefreshInFlight) return this.chainRefreshInFlight;
    this.lastChainRefreshAt = now;
    this.chainRefreshInFlight = (async () => {
      try {
        const rows = (await this.pool.query(
          'SELECT seq, ts, session, event, data_json, prev, hash FROM audit_entries WHERE seq > $1 ORDER BY seq ASC',
          [this.lastVerifiedSeq],
        )).rows as Record<string, unknown>[];
        let prev = this.lastVerifiedHash;
        let expectedSeq = this.lastVerifiedSeq + 1;
        for (const r of rows) {
          const e = this.mapEntryRow(r);
          const recomputed = hashEntry({ seq: e.seq, ts: e.ts, session: e.session, event: e.event, data: e.data, prev: e.prev });
          if (e.seq !== expectedSeq || e.prev !== prev || e.hash !== recomputed) {
            throw new Error('incremental chain mismatch');
          }
          prev = e.hash;
          expectedSeq++;
        }
        const anchors = this.anchor.list();
        let prevAnchor = this.lastVerifiedAnchorHash;
        let lastEntrySeq = this.lastVerifiedAnchorEntrySeq;
        for (let i = this.lastVerifiedAnchorIdx; i < anchors.length; i++) {
          const a = anchors[i];
          const expectedAnchorHash = computeAnchorHash({
            checkpointId: a.checkpointId, seq: a.seq, anchoredAt: a.anchoredAt,
            entrySeq: a.entrySeq, headHash: a.headHash, prevAnchorHash: a.prevAnchorHash,
          });
          if (a.seq !== i || a.prevAnchorHash !== prevAnchor || a.anchorHash !== expectedAnchorHash) {
            throw new Error('incremental anchor mismatch');
          }
          if (!safeEqualHex(a.signature, signAnchorHash(expectedAnchorHash, this.anchor.secret))) {
            throw new Error('incremental anchor signature mismatch');
          }
          if (a.entrySeq <= lastEntrySeq) throw new Error('incremental anchor non-monotonic');
          const headRow = (await this.pool.query('SELECT hash FROM audit_entries WHERE seq = $1', [a.entrySeq])).rows[0] as { hash: string } | undefined;
          if (!headRow || String(headRow.hash) !== a.headHash) throw new Error('incremental anchor divergence');
          prevAnchor = a.anchorHash;
          lastEntrySeq = a.entrySeq;
        }
        if (rows.length > 0) {
          this.lastVerifiedSeq = Number(rows[rows.length - 1].seq);
          this.lastVerifiedHash = prev;
        }
        this.lastVerifiedAnchorIdx = anchors.length;
        this.lastVerifiedAnchorHash = prevAnchor;
        this.lastVerifiedAnchorEntrySeq = lastEntrySeq;
        const countRes = await this.pool.query('SELECT COUNT(*) AS n FROM audit_entries');
        this.chainCache = {
          result: { ok: true, entryCount: Number(countRes.rows[0].n), anchorCount: anchors.length, latestAnchoredSeq: lastEntrySeq >= 0 ? lastEntrySeq : null },
          at: Date.now(),
        };
      } catch {
        try {
          const result = await this.verifyChainAsync();
          this.chainCache = { result, at: Date.now() };
          if (result.ok) {
            const tailRow = (await this.pool.query('SELECT seq, hash FROM audit_entries ORDER BY seq DESC LIMIT 1')).rows[0] as { seq: string | number; hash: string } | undefined;
            if (tailRow) {
              this.lastVerifiedSeq = Number(tailRow.seq);
              this.lastVerifiedHash = String(tailRow.hash);
            }
            const anchorsNow = this.anchor.list();
            this.lastVerifiedAnchorIdx = anchorsNow.length;
            this.lastVerifiedAnchorHash = anchorsNow.length ? anchorsNow[anchorsNow.length - 1].anchorHash : GENESIS_HASH;
            this.lastVerifiedAnchorEntrySeq = anchorsNow.length ? anchorsNow[anchorsNow.length - 1].entrySeq : -1;
          }
        } catch { /* keep last cached result */ }
      }
    })().finally(() => { this.chainRefreshInFlight = null; });
    return this.chainRefreshInFlight;
  }

  verifyChain(): ChainVerificationResult {
    this.assertReady();
    if (this.chainCache && Date.now() - this.chainCache.at < 5000) return this.chainCache.result;
    void this.refreshChainCache();
    return this.chainCache?.result ?? { ok: false, entryCount: this.tailTotal, anchorCount: this.anchor.list().length, brokenAt: -1 } as ChainVerificationResult;
  }

  async verifyChainAsync(): Promise<ChainVerificationResult> {
    this.assertReady();
    await this.flushPendingAudit();
    // Chunked streaming verification (21 Dec 2026 soak fix): loading the
    // full table into memory (300k+ rows) caused endpoint 500s under load.
    // Scan in 5000-row pages, verifying linkage incrementally; capture
    // hashes only for anchored seqs, then verify anchors against them.
    const anchors = this.anchor.list();
    const anchoredSeqs = new Set(anchors.map((a) => a.entrySeq));
    const anchoredHashes = new Map<number, string>();
    let prev = GENESIS_HASH;
    let expectedSeq = 0;
    let entryCount = 0;
    let cursor = -1;
    for (;;) {
      const res = await this.pool.query(
        'SELECT seq, ts, session, event, data_json, prev, hash FROM audit_entries WHERE seq > $1 ORDER BY seq ASC LIMIT 5000',
        [cursor],
      );
      if (res.rows.length === 0) break;
      for (const r of res.rows as Record<string, unknown>[]) {
        const e = this.mapEntryRow(r);
        const recomputed = hashEntry({ seq: e.seq, ts: e.ts, session: e.session, event: e.event, data: e.data, prev: e.prev });
        if (e.seq !== expectedSeq || e.prev !== prev || e.hash !== recomputed) {
          const result: ChainVerificationResult = {
            ok: false,
            entryCount,
            anchorCount: anchors.length,
            latestAnchoredSeq: null,
            brokenAt: entryCount,
            error: `Audit hash chain broken at seq=${e.seq}`,
          } as ChainVerificationResult;
          this.chainCache = { result, at: Date.now() };
          return result;
        }
        if (anchoredSeqs.has(e.seq)) anchoredHashes.set(e.seq, e.hash);
        prev = e.hash;
        expectedSeq++;
        entryCount++;
        cursor = e.seq;
      }
      if (res.rows.length < 5000) break;
    }
    // Anchor linkage + signatures + head divergence (mirrors
    // verifyChainAgainstAnchor semantics over the streamed scan).
    let prevAnchor = GENESIS_HASH;
    let lastEntrySeq = -1;
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      const expectedAnchorHash = computeAnchorHash({
        checkpointId: a.checkpointId, seq: a.seq, anchoredAt: a.anchoredAt,
        entrySeq: a.entrySeq, headHash: a.headHash, prevAnchorHash: a.prevAnchorHash,
      });
      const fail = (error: string, brokenAt?: number): ChainVerificationResult => {
        const result = { ok: false, entryCount, anchorCount: anchors.length, latestAnchoredSeq: lastEntrySeq >= 0 ? lastEntrySeq : null, brokenAt, error } as ChainVerificationResult;
        this.chainCache = { result, at: Date.now() };
        return result;
      };
      if (a.seq !== i || a.prevAnchorHash !== prevAnchor || a.anchorHash !== expectedAnchorHash) {
        return fail(`External anchor chain tampered at checkpoint seq=${i}`);
      }
      if (!safeEqualHex(a.signature, signAnchorHash(expectedAnchorHash, this.anchor.secret))) {
        return fail(`External anchor signature mismatch at checkpoint ${a.checkpointId}`);
      }
      if (a.entrySeq <= lastEntrySeq) {
        return fail(`Non-monotonic anchored entrySeq ${a.entrySeq} at checkpoint ${a.checkpointId}`);
      }
      if (anchoredHashes.get(a.entrySeq) !== a.headHash) {
        return fail(`DB chain head at seq=${a.entrySeq} diverges from external anchor ${a.checkpointId}`, a.entrySeq);
      }
      prevAnchor = a.anchorHash;
      lastEntrySeq = a.entrySeq;
    }
    const result: ChainVerificationResult = {
      ok: true,
      entryCount,
      anchorCount: anchors.length,
      latestAnchoredSeq: lastEntrySeq >= 0 ? lastEntrySeq : null,
    } as ChainVerificationResult;
    this.chainCache = { result, at: Date.now() };
    // Realign incremental pointers after a full scan.
    if (entryCount > 0) {
      this.lastVerifiedSeq = expectedSeq - 1;
      this.lastVerifiedHash = prev;
    }
    this.lastVerifiedAnchorIdx = anchors.length;
    this.lastVerifiedAnchorHash = anchors.length ? anchors[anchors.length - 1].anchorHash : GENESIS_HASH;
    this.lastVerifiedAnchorEntrySeq = lastEntrySeq;
    return result;
  }

  exportSignedCheckpoint(exportedAt?: string): SignedCheckpointExport {
    this.assertReady();
    return buildSignedCheckpointExport({
      entries: this.listAuditEntries(),
      checkpoints: this.anchor.list(),
      secret: this.anchor.secret,
      exportedAt,
    });
  }

  async exportSignedCheckpointAsync(exportedAt?: string): Promise<SignedCheckpointExport> {
    await this.flushPendingAudit();
    const res = await this.pool.query('SELECT * FROM audit_entries ORDER BY seq ASC');
    return buildSignedCheckpointExport({
      entries: res.rows.map((r: Record<string, unknown>) => this.mapEntryRow(r)),
      checkpoints: this.anchor.list(),
      secret: this.anchor.secret,
      exportedAt,
    });
  }

  upsertInteraction(rec: InteractionRecord): void {
    this.assertReady();
    this.pendingInteractions.set(rec.sessionId, rec);
    this.interactions.set(rec.sessionId, rec);
    this.triggerFlushIfNeeded();
  }

  getCase(customerPseudoId: string): CaseRecord | null {
    this.assertReady();
    return this.cases.get(customerPseudoId) ?? null;
  }

  upsertCase(rec: CaseRecord): void {
    this.assertReady();
    this.pendingCases.set(rec.customerPseudoId, rec);
    this.cases.set(rec.customerPseudoId, rec);
    this.triggerFlushIfNeeded();
  }

  listInteractions(): InteractionRecord[] {
    this.assertReady();
    return [...this.interactions.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  recordLatencySpan(span: LatencySpanRecord): void {
    this.assertReady();
    this.pendingLatency.push(span);
    this.latency.push(span);
    if (this.latency.length > 5000) this.latency.splice(0, this.latency.length - 5000);
    this.triggerFlushIfNeeded();
  }

  listLatencySpans(limit = 200): LatencySpanRecord[] {
    this.assertReady();
    return this.latency.slice(-Math.max(0, limit)).reverse();
  }

  private async runErasureTx(
    updateSql: string,
    updateParams: unknown[],
    deleteSql: string,
    deleteParams: unknown[],
  ): Promise<void> {
    await this.flushPendingAudit();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(updateSql, updateParams);
      await client.query(deleteSql, deleteParams);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async eraseCustomerDataAsync(customerId: string, nowIso = new Date().toISOString()): Promise<number> {
    this.assertReady();
    const pseudo = this.pseudonymizeCustomer(customerId);
    let changed = 0;
    for (const rec of this.interactions.values()) {
      if (rec.customerPseudoId === pseudo) {
        rec.customerPseudoId = null;
        rec.maskedTranscript = ['[ERASED_UNDER_DPDP]'];
        rec.erasedAt = nowIso;
        changed++;
      }
    }
    if (this.cases.delete(pseudo)) changed++;
    await this.runErasureTx(
      "UPDATE interactions SET customer_pseudo_id = NULL, masked_transcript_json = '[\"[ERASED_UNDER_DPDP]\"]', erased_at = $1 WHERE customer_pseudo_id = $2",
      [nowIso, pseudo],
      'DELETE FROM cases WHERE customer_pseudo_id = $1',
      [pseudo],
    );
    return changed;
  }

  eraseCustomerData(customerId: string, nowIso = new Date().toISOString()): number {
    this.assertReady();
    const pseudo = this.pseudonymizeCustomer(customerId);
    let changed = 0;
    for (const rec of this.interactions.values()) {
      if (rec.customerPseudoId === pseudo) {
        rec.customerPseudoId = null;
        rec.maskedTranscript = ['[ERASED_UNDER_DPDP]'];
        rec.erasedAt = nowIso;
        changed++;
      }
    }
    if (this.cases.delete(pseudo)) changed++;
    void this.runErasureTx(
      "UPDATE interactions SET customer_pseudo_id = NULL, masked_transcript_json = '[\"[ERASED_UNDER_DPDP]\"]', erased_at = $1 WHERE customer_pseudo_id = $2",
      [nowIso, pseudo],
      'DELETE FROM cases WHERE customer_pseudo_id = $1',
      [pseudo],
    ).catch((err) => {
      console.error('[pg-audit] eraseCustomerData persist failed:', err instanceof Error ? err.message : String(err));
    });
    return changed;
  }

  purgeExpired(nowIso = new Date().toISOString()): number {
    this.assertReady();
    let changed = 0;
    for (const rec of this.interactions.values()) {
      if (rec.expiresAt <= nowIso && !rec.erasedAt) {
        rec.customerPseudoId = null;
        rec.maskedTranscript = ['[EXPIRED_BY_RETENTION_TTL]'];
        rec.erasedAt = nowIso;
        changed++;
      }
    }
    const cutoff = new Date(new Date(nowIso).getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();
    for (const [pseudo, rec] of [...this.cases.entries()]) {
      if (rec.updatedAt <= cutoff) {
        this.cases.delete(pseudo);
        changed++;
      }
    }
    void this.runErasureTx(
      "UPDATE interactions SET customer_pseudo_id = NULL, masked_transcript_json = '[\"[EXPIRED_BY_RETENTION_TTL]\"]', erased_at = $1 WHERE expires_at <= $1 AND erased_at IS NULL",
      [nowIso],
      'DELETE FROM cases WHERE updated_at <= $1',
      [cutoff],
    ).catch((err) => {
      console.error('[pg-audit] purgeExpired persist failed:', err instanceof Error ? err.message : String(err));
    });
    return changed;
  }

  getFrictionSummary(): FrictionSummary {
    this.assertReady();
    const all = [...this.interactions.values()];
    const totalCalls = all.length;
    const completedCalls = all.filter((r) => r.completed).length;
    const byLang = new Map<string, { calls: number; completed: number; transfers: number; clarifications: number }>();
    const unresolved = new Map<string, number>();
    const transfers = new Map<string, number>();
    for (const r of all) {
      const g = byLang.get(r.lang) ?? { calls: 0, completed: 0, transfers: 0, clarifications: 0 };
      g.calls++;
      if (r.completed) g.completed++;
      if (r.transferDept) g.transfers++;
      g.clarifications += r.clarificationCount;
      byLang.set(r.lang, g);
      if (r.unresolvedIntent) unresolved.set(r.unresolvedIntent, (unresolved.get(r.unresolvedIntent) ?? 0) + 1);
      if (r.transferDept) {
        const k = `${r.transferDept}|${r.transferReason ?? 'unspecified'}`;
        transfers.set(k, (transfers.get(k) ?? 0) + 1);
      }
    }
    const spans = this.listLatencySpans(500);
    const groups = new Map<string, LatencySpanRecord[]>();
    for (const sp of spans) {
      const k = `${sp.speechProvider}|${sp.llmProvider}|${sp.condition}`;
      const list = groups.get(k) ?? [];
      list.push(sp);
      groups.set(k, list);
    }
    return {
      totalCalls,
      completedCalls,
      completionRatePct: totalCalls > 0 ? Math.round((completedCalls / totalCalls) * 1000) / 10 : 0,
      avgClarifications: totalCalls > 0 ? Math.round((all.reduce((n, r) => n + r.clarificationCount, 0) / totalCalls) * 100) / 100 : 0,
      repeatClarificationCalls: all.filter((r) => r.repeatClarificationCount > 0).length,
      bargeInTotal: all.reduce((n, r) => n + r.bargeInCount, 0),
      byLanguage: [...byLang.entries()].map(([lang, g]) => ({
        lang,
        calls: g.calls,
        completed: g.completed,
        transfers: g.transfers,
        avgClarifications: g.calls > 0 ? Math.round((g.clarifications / g.calls) * 100) / 100 : 0,
      })),
      unresolvedIntents: [...unresolved.entries()].map(([intent, count]) => ({ intent, count })).sort((a, b) => b.count - a.count),
      transfersByReason: [...transfers.entries()].map(([k, count]) => {
        const [dept, reason] = k.split('|');
        return { dept, reason, count };
      }).sort((a, b) => b.count - a.count),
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

  async close(): Promise<void> {
    if (this.chainRefreshTimer) clearInterval(this.chainRefreshTimer);
    try { await this.flushPendingAudit(); } catch { /* best-effort on close */ }
    if (this.chainRefreshInFlight) {
      try { await this.chainRefreshInFlight; } catch { /* best-effort on close */ }
    }
    await this.pool.end();
  }
}
