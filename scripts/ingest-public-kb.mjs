#!/usr/bin/env node
/**
 * Policy-compliant offline ingestion tool for publicly downloaded AU Small
 * Finance Bank documents (PDF, DOCX, HTML, TXT, or JSON chunk bundles).
 *
 * NOTE: This script intentionally reads local files ONLY — it never bypasses
 * anti-bot/CAPTCHA challenges. Save official public pages or PDFs locally first,
 * then pass the directory path to build a validated, sanitized, FTS5-indexed
 * KB SQLite database ready for high-capacity serving.
 *
 * Usage:
 *   node --no-warnings scripts/ingest-public-kb.mjs <input-dir> [db-path]
 */
import fs from 'node:fs';
import path from 'node:path';
import { SqliteKbStore, loadKbFromPath, PUBLIC_KB_CHUNKS } from '../packages/kb/src/index.ts';

const inputDir = process.argv[2];
const dbPath = process.argv[3] ?? path.resolve('data/aureka.db');

if (!inputDir || !fs.existsSync(inputDir)) {
  console.error('Usage: node --no-warnings scripts/ingest-public-kb.mjs <existing-input-dir> [db-path]');
  process.exit(1);
}

const { chunks, provenance } = await loadKbFromPath(inputDir);
const seen = new Set(chunks.map((c) => c.id));
const merged = [...chunks, ...PUBLIC_KB_CHUNKS.filter((c) => !seen.has(c.id))];
const store = new SqliteKbStore(dbPath);
try {
  store.loadChunks(merged, {
    ...provenance,
    chunkCount: merged.length,
  });
  console.log(
    JSON.stringify(
      {
        ok: true,
        dbPath,
        ingestedOfficial: chunks.length,
        totalChunks: merged.length,
        index: store.getIndexStats(),
      },
      null,
      2,
    ),
  );
} finally {
  store.close();
}
