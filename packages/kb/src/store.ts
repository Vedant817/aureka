import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { SYNTHETIC_KB_CHUNKS, SYNTHETIC_KB_PROVENANCE } from './syntheticSeed.ts';
import { answerKbQuery } from './retriever.ts';
import type { KbAnswerResult, KbChunk, KbDialogueContext, KbProvenance } from './types.ts';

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

export class SqliteKbStore {
  readonly db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(writableDbPath(dbPath));
    try { this.db.exec('PRAGMA journal_mode=WAL'); this.db.exec('PRAGMA synchronous=FULL'); } catch { /* in-memory DB */ }
    try { this.db.exec('PRAGMA busy_timeout=5000'); } catch { /* in-memory DB */ }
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
  }

  loadChunks(chunks: KbChunk[], provenance: KbProvenance): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec('DELETE FROM kb_chunks');
      const ins = this.db.prepare(`
        INSERT INTO kb_chunks (
          id, category, doc_title, source_file, as_of, is_official,
          text, keywords_json, profile_dependent, sanitization_flags_json,
          source_url, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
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
      }
      this.db
        .prepare('INSERT OR REPLACE INTO kb_meta (key, value) VALUES (?, ?)')
        .run('kb_provenance', JSON.stringify(provenance));
      this.db.exec('COMMIT');
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore if no active tx */ }
      throw err;
    }
  }

  getProvenance(): KbProvenance {
    const row = this.db.prepare('SELECT value FROM kb_meta WHERE key = ?').get('kb_provenance') as
      | { value: string }
      | undefined;
    return row ? (JSON.parse(row.value) as KbProvenance) : SYNTHETIC_KB_PROVENANCE;
  }

  listChunks(): KbChunk[] {
    const rows = this.db.prepare('SELECT * FROM kb_chunks ORDER BY category, id').all() as Record<string, unknown>[];
    return rows.map((r) => ({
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
  }

  getChunkById(id: string): KbChunk | undefined {
    return this.listChunks().find((c) => c.id === id);
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      // Ignore already-closed handle
    }
  }

  answer(query: string, context: KbDialogueContext = {}): KbAnswerResult {
    return answerKbQuery(this.listChunks(), query, context);
  }
}
