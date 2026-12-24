import { DatabaseSync } from 'node:sqlite';
import { applySqlitePragmas, writableDbPath } from '@aureka/core';
import { SYNTHETIC_KB_CHUNKS, SYNTHETIC_KB_PROVENANCE } from './syntheticSeed.ts';
import { getKbSearchIndex, type KbSearchIndex } from './indexEngine.ts';
import { answerKbQuery } from './retriever.ts';
import type { KbAnswerResult, KbChunk, KbDialogueContext, KbProvenance } from './types.ts';

export class SqliteKbStore {
  readonly db: DatabaseSync;
  private cachedChunks: KbChunk[] = [];
  private cachedById = new Map<string, KbChunk>();
  private cachedIndex: KbSearchIndex | null = null;
  private ftsAvailable = false;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(writableDbPath(dbPath));
    applySqlitePragmas(this.db, { synchronous: 'FULL', busyTimeoutMs: 5000 });
    this.initSchema();
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM kb_chunks').get() as { cnt: number };
    if (row.cnt === 0) {
      this.loadChunks(SYNTHETIC_KB_CHUNKS, SYNTHETIC_KB_PROVENANCE);
    } else if (this.getProvenance().sourceKind === 'SYNTHETIC_KB_SEED') {
      // Reseed a stale synthetic DB when the built-in seed chunk set has changed
      // (e.g. public-AU chunks added). Officially-loaded KBs are never clobbered.
      const existingIds = (this.db.prepare('SELECT id FROM kb_chunks').all() as { id: string }[])
        .map((r) => r.id).sort().join(',');
      const seedIds = SYNTHETIC_KB_CHUNKS.map((c) => c.id).sort().join(',');
      if (existingIds !== seedIds) this.loadChunks(SYNTHETIC_KB_CHUNKS, SYNTHETIC_KB_PROVENANCE);
      else this.refreshCache();
    } else {
      this.refreshCache();
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS kb_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS kb_chunks (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        doc_title TEXT NOT NULL,
        source_file TEXT NOT NULL,
        as_of TEXT NOT NULL,
        is_official INTEGER NOT NULL,
        text TEXT NOT NULL,
        keywords_json TEXT NOT NULL,
        profile_dependent INTEGER NOT NULL,
        sanitization_flags_json TEXT NOT NULL,
        source_url TEXT,
        fetched_at TEXT
      );
    `);
    for (const col of ['source_url TEXT', 'fetched_at TEXT']) {
      try { this.db.exec(`ALTER TABLE kb_chunks ADD COLUMN ${col}`); } catch { /* column already exists */ }
    }
    try {
      this.db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS kb_chunks_fts USING fts5(
          id UNINDEXED,
          doc_title,
          text,
          keywords,
          tokenize = 'unicode61'
        );
      `);
      this.ftsAvailable = true;
    } catch {
      this.ftsAvailable = false;
    }
  }

  private refreshCache(): void {
    const rows = this.db.prepare('SELECT * FROM kb_chunks ORDER BY category, id').all() as Record<string, unknown>[];
    this.cachedChunks = rows.map((r) => ({
      id: String(r.id),
      category: String(r.category) as KbChunk['category'],
      docTitle: String(r.doc_title),
      sourceFile: String(r.source_file),
      asOf: String(r.as_of),
      isOfficial: Boolean(r.is_official),
      text: String(r.text),
      keywords: JSON.parse(String(r.keywords_json)) as string[],
      profileDependent: Boolean(r.profile_dependent),
      sanitizationFlags: JSON.parse(String(r.sanitization_flags_json)) as string[],
      sourceUrl: r.source_url == null ? undefined : String(r.source_url),
      fetchedAt: r.fetched_at == null ? undefined : String(r.fetched_at),
    }));
    this.cachedById = new Map(this.cachedChunks.map((c) => [c.id, c]));
    this.cachedIndex = getKbSearchIndex(this.cachedChunks);
  }

  loadChunks(chunks: KbChunk[], provenance: KbProvenance): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec('DELETE FROM kb_chunks');
      if (this.ftsAvailable) this.db.exec('DELETE FROM kb_chunks_fts');
      const ins = this.db.prepare(`
        INSERT INTO kb_chunks (
          id, category, doc_title, source_file, as_of, is_official,
          text, keywords_json, profile_dependent, sanitization_flags_json,
          source_url, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insFts = this.ftsAvailable
        ? this.db.prepare('INSERT INTO kb_chunks_fts (id, doc_title, text, keywords) VALUES (?, ?, ?, ?)')
        : null;
      for (const c of chunks) {
        ins.run(
          c.id,
          c.category,
          c.docTitle,
          c.sourceFile,
          c.asOf,
          c.isOfficial ? 1 : 0,
          c.text,
          JSON.stringify(c.keywords),
          c.profileDependent ? 1 : 0,
          JSON.stringify(c.sanitizationFlags),
          c.sourceUrl ?? null,
          c.fetchedAt ?? null,
        );
        insFts?.run(c.id, c.docTitle, c.text, c.keywords.join(' '));
      }
      this.db
        .prepare('INSERT OR REPLACE INTO kb_meta (key, value) VALUES (?, ?)')
        .run('kb_provenance', JSON.stringify(provenance));
      this.db.exec('COMMIT');
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore if no active tx */ }
      throw err;
    }
    this.refreshCache();
  }

  getProvenance(): KbProvenance {
    const row = this.db.prepare('SELECT value FROM kb_meta WHERE key = ?').get('kb_provenance') as
      | { value: string }
      | undefined;
    return row ? (JSON.parse(row.value) as KbProvenance) : SYNTHETIC_KB_PROVENANCE;
  }

  listChunks(): KbChunk[] {
    return this.cachedChunks;
  }

  getChunkById(id: string): KbChunk | undefined {
    return this.cachedById.get(id);
  }

  getIndexStats(): { chunkCount: number; termCount: number; ftsEnabled: boolean } {
    return {
      chunkCount: this.cachedChunks.length,
      termCount: this.cachedIndex?.termCount ?? 0,
      ftsEnabled: this.ftsAvailable,
    };
  }

  /** Large-corpus SQLite FTS5 BM25 query helper (returns matching chunk IDs). */
  searchFts(query: string, limit = 10): KbChunk[] {
    if (!this.ftsAvailable) return [];
    const tokens = query
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^a-z0-9\u0900-\u097F\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2)
      .slice(0, 12);
    if (tokens.length === 0) return [];
    const matchExpr = tokens.map((t) => `"${t}"`).join(' OR ');
    const rows = this.db
      .prepare('SELECT id FROM kb_chunks_fts WHERE kb_chunks_fts MATCH ? ORDER BY bm25(kb_chunks_fts) LIMIT ?')
      .all(matchExpr, Math.max(1, Math.min(100, limit))) as { id: string }[];
    return rows.map((r) => this.cachedById.get(r.id)).filter((c): c is KbChunk => Boolean(c));
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      // Ignore already-closed handle
    }
  }

  answer(query: string, context: KbDialogueContext = {}): KbAnswerResult {
    return answerKbQuery(this.cachedChunks, query, context);
  }
}
