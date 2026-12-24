import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';

/**
 * Resolves the repo root consistently both from source modules (`packages/*\/src/*`)
 * and from the bundled Vercel serverless function (`api/index.js`).
 */
export function resolveProjectRoot(metaUrl: string = import.meta.url): string {
  const override = process.env.AUREKA_PROJECT_ROOT?.trim();
  if (override) return path.resolve(override);
  const selfPath = fileURLToPath(metaUrl);
  if (selfPath.replace(/\\/g, '/').endsWith('/api/index.js')) {
    return path.resolve(path.dirname(selfPath), '..');
  }
  return fileURLToPath(new URL('../../../', metaUrl));
}

/**
 * Read-only-filesystem fallback for serverless deployments (e.g. Vercel):
 * verifies the directory can be created and written to, else falls back to `os.tmpdir()/aureka/<name>`.
 */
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

/**
 * Read-only-filesystem fallback for SQLite/file paths; preserves `:memory:` verbatim.
 */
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

/**
 * Applies standard durability and concurrency PRAGMAs to a Node `DatabaseSync` handle.
 * Errors on `:memory:` or constrained virtual filesystems are ignored cleanly.
 */
export function applySqlitePragmas(
  db: DatabaseSync,
  opts: { synchronous?: 'FULL' | 'NORMAL'; busyTimeoutMs?: number } = {},
): void {
  const sync = opts.synchronous ?? 'FULL';
  const busyMs = opts.busyTimeoutMs ?? 5000;
  try {
    db.exec('PRAGMA journal_mode=WAL');
    db.exec(`PRAGMA synchronous=${sync}`);
  } catch {
    /* in-memory/temp DBs */
  }
  try {
    db.exec(`PRAGMA busy_timeout=${busyMs}`);
  } catch {
    /* in-memory DB */
  }
}
