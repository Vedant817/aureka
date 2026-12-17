/**
 * S02: encrypted backup/export for the plain-SQLite prototype stores.
 *
 * Envelope: AES-256-GCM over the raw file bytes. A JSON header line carries
 * {magic, version, alg, kdf, salt, iv, createdAt, sourceSha256, sourceBytes};
 * ciphertext+auth-tag follow as binary. Keys come from an env var only
 * (default AUREKA_BACKUP_KEY, override with --key-env NAME):
 *   - 64-char hex or canonical base64 decoding to 32 bytes -> used directly
 *   - otherwise a passphrase (>= 16 chars) stretched with scrypt (random salt)
 * The key is never accepted on the command line and never logged.
 *
 * Restore flow: stop the server, decrypt to the restore path, run
 * `npm run verify-chain`, then restart. See docs/prototype/SECURITY.md.
 *
 * Usage:
 *   AUREKA_BACKUP_KEY=... node scripts/encrypted-backup.mjs encrypt <in> <out.enc>
 *   AUREKA_BACKUP_KEY=... node scripts/encrypted-backup.mjs decrypt <in.enc> <out>
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const BACKUP_MAGIC = 'AUREKA-ENC-BACKUP';
const DEFAULT_KEY_ENV = 'AUREKA_BACKUP_KEY';

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function resolveKeyMaterial(envName = DEFAULT_KEY_ENV, env = process.env) {
  const raw = env[envName]?.trim();
  if (!raw) throw new Error(`${envName} is not set. Refusing to encrypt/decrypt without a key.`);
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return { mode: 'direct', key: Buffer.from(raw, 'hex') };
  // Canonical base64 of exactly 32 bytes.
  if (/^[A-Za-z0-9+/]{43}=$/.test(raw)) {
    const decoded = Buffer.from(raw, 'base64');
    if (decoded.length === 32 && decoded.toString('base64') === raw) return { mode: 'direct', key: decoded };
  }
  if (raw.length < 16) throw new Error(`${envName} passphrase must be at least 16 characters (or a 32-byte hex/base64 key).`);
  return { mode: 'scrypt', passphrase: raw };
}

function deriveKey(material, salt) {
  if (material.mode === 'direct') return material.key;
  return scryptSync(material.passphrase, salt, 32);
}

export function encryptBuffer(plaintext, keyEnvName = DEFAULT_KEY_ENV, opts = {}) {
  const material = resolveKeyMaterial(keyEnvName, opts.env);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = deriveKey(material, salt);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const header = {
    magic: BACKUP_MAGIC,
    version: 1,
    alg: 'AES-256-GCM',
    kdf: material.mode,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    createdAt: opts.nowIso ?? new Date().toISOString(),
    sourceSha256: sha256Hex(plaintext),
    sourceBytes: plaintext.length,
  };
  return Buffer.concat([Buffer.from(JSON.stringify(header) + '\n', 'utf8'), ciphertext, tag]);
}

export function decryptBuffer(blob, keyEnvName = DEFAULT_KEY_ENV, opts = {}) {
  const nl = blob.indexOf(0x0a);
  if (nl < 0) throw new Error('Not an AUreka encrypted backup (no header line).');
  let header;
  try {
    header = JSON.parse(blob.subarray(0, nl).toString('utf8'));
  } catch {
    throw new Error('Not an AUreka encrypted backup (unparseable header).');
  }
  if (header.magic !== BACKUP_MAGIC || header.version !== 1 || header.alg !== 'AES-256-GCM') {
    throw new Error('Unsupported encrypted-backup header.');
  }
  const material = resolveKeyMaterial(keyEnvName, opts.env);
  if (header.kdf !== material.mode) {
    throw new Error('Backup key type does not match the backup header (direct vs passphrase).');
  }
  const salt = Buffer.from(header.salt ?? '', 'base64');
  const iv = Buffer.from(header.iv ?? '', 'base64');
  const key = deriveKey(material, salt);
  const body = blob.subarray(nl + 1);
  if (body.length < 16) throw new Error('Encrypted backup is truncated.');
  const ciphertext = body.subarray(0, body.length - 16);
  const tag = body.subarray(body.length - 16);
  let plaintext;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error('Decryption failed: wrong key or tampered backup.');
  }
  if (plaintext.length !== header.sourceBytes || sha256Hex(plaintext) !== header.sourceSha256) {
    throw new Error('Decrypted bytes do not match the backup header checksum.');
  }
  return plaintext;
}

export function encryptFile(inPath, outPath, keyEnvName = DEFAULT_KEY_ENV, opts = {}) {
  const plaintext = fs.readFileSync(inPath);
  const blob = encryptBuffer(plaintext, keyEnvName, opts);
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, blob);
  return { inPath, outPath, bytes: plaintext.length, sha256: sha256Hex(plaintext), createdAt: opts.nowIso };
}

export function decryptFile(inPath, outPath, keyEnvName = DEFAULT_KEY_ENV, opts = {}) {
  const blob = fs.readFileSync(inPath);
  const plaintext = decryptBuffer(blob, keyEnvName, opts);
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, plaintext);
  return { inPath, outPath, bytes: plaintext.length, sha256: sha256Hex(plaintext) };
}

function parseArgs(argv) {
  const [command, inPath, outPath, ...rest] = argv;
  let keyEnvName = DEFAULT_KEY_ENV;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--key-env') {
      keyEnvName = rest[++i];
      if (!keyEnvName) throw new Error('--key-env requires an env var name.');
    } else {
      throw new Error(`Unknown argument: ${rest[i]}`);
    }
  }
  if (!['encrypt', 'decrypt'].includes(command) || !inPath || !outPath) {
    throw new Error('Usage: node scripts/encrypted-backup.mjs <encrypt|decrypt> <in> <out> [--key-env NAME]');
  }
  return { command, inPath, outPath, keyEnvName };
}

function main() {
  try {
    const { command, inPath, outPath, keyEnvName } = parseArgs(process.argv.slice(2));
    const result = command === 'encrypt'
      ? encryptFile(inPath, outPath, keyEnvName)
      : decryptFile(inPath, outPath, keyEnvName);
    console.log(JSON.stringify({ ok: true, command, ...result }));
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    process.exit(2);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) main();
