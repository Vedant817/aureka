import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { applySqlitePragmas, resolveProjectRoot, safeEqualHex, writableDbPath, writableDirPath } from '../src/index.ts';

test('writableDbPath preserves :memory: and falls back to tmpdir when parent dir is unwritable', () => {
  assert.equal(writableDbPath(':memory:'), ':memory:');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-core-'));
  try {
    const filePath = path.join(tmp, 'sub', 'test.db');
    assert.equal(writableDbPath(filePath), path.resolve(filePath));
    const blocker = path.join(tmp, 'not-a-dir');
    fs.writeFileSync(blocker, 'x');
    const fb = writableDbPath(path.join(blocker, 'nested', 'fallback.db'));
    assert.equal(fb, path.join(os.tmpdir(), 'aureka', 'fallback.db'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('writableDirPath creates writable directories and falls back on non-directory collisions', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-core-dir-'));
  try {
    const okDir = path.join(tmp, 'cache');
    assert.equal(writableDirPath(okDir), path.resolve(okDir));
    const blocker = path.join(tmp, 'file-blocker');
    fs.writeFileSync(blocker, 'x');
    assert.equal(writableDirPath(path.join(blocker, 'tts-cache')), path.join(os.tmpdir(), 'aureka', 'tts-cache'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applySqlitePragmas configures WAL/synchronous/busy_timeout safely on file and :memory: DBs', () => {
  const mem = new DatabaseSync(':memory:');
  applySqlitePragmas(mem);
  mem.close();

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-core-db-'));
  try {
    const db = new DatabaseSync(path.join(tmp, 'p.db'));
    applySqlitePragmas(db, { synchronous: 'FULL', busyTimeoutMs: 4000 });
    const jm = db.prepare('PRAGMA journal_mode').get() as { journal_mode: string };
    const bt = db.prepare('PRAGMA busy_timeout').get() as { timeout: number };
    assert.equal(jm.journal_mode.toLowerCase(), 'wal');
    assert.equal(bt.timeout, 4000);
    db.close();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('safeEqualHex validates hex format, length, and equality in constant time', () => {
  const h = 'ab'.repeat(32);
  assert.equal(safeEqualHex(h, h), true);
  assert.equal(safeEqualHex(h, h.toUpperCase()), true);
  assert.equal(safeEqualHex(h, 'cd'.repeat(32)), false);
  assert.equal(safeEqualHex(h, h.slice(0, -2)), false);
  assert.equal(safeEqualHex('zz', 'zz'), false);
});

test('resolveProjectRoot honors AUREKA_PROJECT_ROOT override', () => {
  const prev = process.env.AUREKA_PROJECT_ROOT;
  try {
    process.env.AUREKA_PROJECT_ROOT = os.tmpdir();
    assert.equal(resolveProjectRoot(), path.resolve(os.tmpdir()));
  } finally {
    if (prev === undefined) delete process.env.AUREKA_PROJECT_ROOT;
    else process.env.AUREKA_PROJECT_ROOT = prev;
  }
});
