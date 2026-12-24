import pg from 'pg';
import { SYNTHETIC_KB_CHUNKS, SYNTHETIC_KB_PROVENANCE } from './syntheticSeed.ts';
import { getKbSearchIndex } from './indexEngine.ts';
import { answerKbQuery } from './retriever.ts';
import type { KbAnswerResult, KbChunk, KbDialogueContext, KbProvenance } from './types.ts';

/**
 * Postgres-backed KB store (21 Dec 2026 scale-out): same synchronous
 * surface as SqliteKbStore (listChunks/getChunkById/answer/getProvenance)
 * served from an in-memory cache loaded at init; loadChunks persists in a
 * transaction and refreshes the cache. KB is read-mostly, so cache-first
 * sync reads are correct; writes are explicit.
 */
export class PgKbStore {
  private pool: pg.Pool;
  private chunks: KbChunk[] = [];
  private byId = new Map<string, KbChunk>();
  private provenance: KbProvenance = SYNTHETIC_KB_PROVENANCE;
  private ready = false;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, max: 2, connectionTimeoutMillis: 30000 });
    this.pool.on('error', (err: unknown) => {
      console.error('[pg-kb] pool error (kept serving):', err instanceof Error ? err.message : String(err));
    });
  }

  async init(): Promise<this> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS kb_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS kb_chunks (
        id TEXT PRIMARY KEY, category TEXT NOT NULL, doc_title TEXT NOT NULL,
        source_file TEXT NOT NULL, as_of TEXT NOT NULL, is_official INTEGER NOT NULL,
        text TEXT NOT NULL, keywords_json TEXT NOT NULL, profile_dependent INTEGER NOT NULL,
        sanitization_flags_json TEXT NOT NULL, source_url TEXT, fetched_at TEXT
      );
    `);
    const count = await this.pool.query('SELECT COUNT(*) AS cnt FROM kb_chunks');
    if (Number(count.rows[0].cnt) === 0) {
      await this.loadChunks(SYNTHETIC_KB_CHUNKS, SYNTHETIC_KB_PROVENANCE);
    } else {
      await this.reloadAll();
      if (this.provenance.sourceKind === 'SYNTHETIC_KB_SEED') {
        const existingIds = this.chunks.map((c) => c.id).sort().join(',');
        const seedIds = SYNTHETIC_KB_CHUNKS.map((c) => c.id).sort().join(',');
        if (existingIds !== seedIds) await this.loadChunks(SYNTHETIC_KB_CHUNKS, SYNTHETIC_KB_PROVENANCE);
      }
    }
    this.ready = true;
    return this;
  }

  private assertReady(): void {
    if (!this.ready) throw new Error('PgKbStore not initialized (await init() first)');
  }

  private async reloadAll(): Promise<void> {
    const [chunkRes, metaRes] = await Promise.all([
      this.pool.query('SELECT * FROM kb_chunks ORDER BY category, id'),
      this.pool.query("SELECT value FROM kb_meta WHERE key = 'kb_provenance'"),
    ]);
    this.chunks = chunkRes.rows.map((r: Record<string, unknown>) => ({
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
    this.byId = new Map(this.chunks.map((c) => [c.id, c]));
    getKbSearchIndex(this.chunks);
    this.provenance = metaRes.rows[0] ? (JSON.parse(String(metaRes.rows[0].value)) as KbProvenance) : SYNTHETIC_KB_PROVENANCE;
  }

  async loadChunks(chunks: KbChunk[], provenance: KbProvenance): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(424243)');
      await client.query('DELETE FROM kb_chunks');
      for (const c of chunks) {
        await client.query(
          'INSERT INTO kb_chunks (id, category, doc_title, source_file, as_of, is_official, text, keywords_json, profile_dependent, sanitization_flags_json, source_url, fetched_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
          [c.id, c.category, c.docTitle, c.sourceFile, c.asOf, c.isOfficial ? 1 : 0, c.text, JSON.stringify(c.keywords), c.profileDependent ? 1 : 0, JSON.stringify(c.sanitizationFlags), c.sourceUrl ?? null, c.fetchedAt ?? null],
        );
      }
      await client.query('INSERT INTO kb_meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', ['kb_provenance', JSON.stringify(provenance)]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    this.chunks = structuredClone(chunks);
    this.byId = new Map(this.chunks.map((c) => [c.id, c]));
    getKbSearchIndex(this.chunks);
    this.provenance = provenance;
    this.ready = true;
  }

  getProvenance(): KbProvenance {
    this.assertReady();
    return this.provenance;
  }

  listChunks(): KbChunk[] {
    this.assertReady();
    return structuredClone(this.chunks);
  }

  getChunkById(id: string): KbChunk | undefined {
    this.assertReady();
    return this.byId.get(id);
  }

  answer(query: string, context: KbDialogueContext = {}): KbAnswerResult {
    this.assertReady();
    return answerKbQuery(this.chunks, query, context);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
