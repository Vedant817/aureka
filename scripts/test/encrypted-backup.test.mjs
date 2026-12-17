import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { decryptBuffer, decryptFile, encryptBuffer, encryptFile } from '../encrypted-backup.mjs';

// Obviously-fake test key material (test-only, never a real secret).
const ENV = { AUREKA_BACKUP_KEY: 'test-backup-passphrase-0000000000' };
const sha = (b) => createHash('sha256').update(b).digest('hex');

test('S02: AES-256-GCM backup round-trips a copy byte-for-byte', () => {
  const original = Buffer.concat([Buffer.from('SQLite format 3\0'), randomBytes(4096)]);
  const blob = encryptBuffer(original, 'AUREKA_BACKUP_KEY', { env: ENV });
  assert.equal(blob.includes(original.subarray(0, 32)), false, 'ciphertext must not contain plaintext');
  const restored = decryptBuffer(blob, 'AUREKA_BACKUP_KEY', { env: ENV });
  assert.equal(sha(restored), sha(original));
});

test('S02: file encrypt/decrypt round-trip via CLI helpers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-enc-'));
  try {
    const src = path.join(dir, 'copy.db');
    const enc = path.join(dir, 'copy.db.enc');
    const out = path.join(dir, 'restored.db');
    fs.writeFileSync(src, randomBytes(8192));
    encryptFile(src, enc, 'AUREKA_BACKUP_KEY', { env: ENV });
    decryptFile(enc, out, 'AUREKA_BACKUP_KEY', { env: ENV });
    assert.equal(sha(fs.readFileSync(out)), sha(fs.readFileSync(src)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('S02: wrong key and tampered ciphertext are rejected', () => {
  const original = Buffer.from('prototype sqlite bytes');
  const blob = encryptBuffer(original, 'AUREKA_BACKUP_KEY', { env: ENV });
  assert.throws(
    () => decryptBuffer(blob, 'AUREKA_BACKUP_KEY', { env: { AUREKA_BACKUP_KEY: 'test-backup-passphrase-9999999999' } }),
    /wrong key or tampered/,
  );
  const tampered = Buffer.from(blob);
  tampered[tampered.length - 1] ^= 0xff;
  assert.throws(() => decryptBuffer(tampered, 'AUREKA_BACKUP_KEY', { env: ENV }), /wrong key or tampered/);
  assert.throws(() => decryptBuffer(Buffer.from('not a backup'), 'AUREKA_BACKUP_KEY', { env: ENV }));
});

test('S02: missing/short keys are refused; failures never echo key material', () => {
  assert.throws(() => encryptBuffer(Buffer.from('x'), 'AUREKA_BACKUP_KEY', { env: {} }), /not set/);
  assert.throws(
    () => encryptBuffer(Buffer.from('x'), 'AUREKA_BACKUP_KEY', { env: { AUREKA_BACKUP_KEY: 'shorty-leakme' } }),
    (err) => {
      assert.equal(err.message.includes('leakme'), false);
      return true;
    },
  );
});

test('S02: direct 32-byte hex keys work', () => {
  const env = { AUREKA_BACKUP_KEY: 'ab'.repeat(32) };
  const original = randomBytes(1024);
  const blob = encryptBuffer(original, 'AUREKA_BACKUP_KEY', { env });
  assert.equal(sha(decryptBuffer(blob, 'AUREKA_BACKUP_KEY', { env })), sha(original));
});
