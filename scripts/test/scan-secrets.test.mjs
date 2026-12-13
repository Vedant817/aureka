import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { candidates, scanSource } from '../scan-secrets.mjs';

test('Secret scanner detects generated credentials and hex seeds without exposing their values', () => {
  let state = 0x4712ab9d;
  const randomHex = () => Array.from({ length: 64 }, () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return (state >>> 28).toString(16); }).join('');
  for (let i = 0; i < 32; i++) {
    const value = randomHex();
    const hits = candidates(`const otpSeed = '${value}';`);
    assert.ok(hits.some((h) => h.kind === 'SECRET_LITERAL'));
    assert.equal(JSON.stringify(hits).includes(value), false);
    assert.ok(candidates(`const apiKey = '${'sk-' + value}';`).some((h) => h.kind === 'PROVIDER_TOKEN'));
    for (const prefix of ['gsk_', 'nvapi-']) {
      const providerHits = candidates(JSON.stringify({ arbitraryField: prefix + value }));
      assert.ok(providerHits.some((h) => h.kind === 'PROVIDER_TOKEN'));
      assert.equal(JSON.stringify(providerHits).includes(value), false);
    }
    for (const name of ['OTP_SEED', 'OPERATOR_TOKEN', 'AUREKA_OTP_SEED', 'AUREKA_OPERATOR_TOKEN', 'ANCHOR_SECRET']) {
      const split = candidates(`const ${name} =\n  '${value}';`);
      assert.ok(split.some((h) => h.kind === 'SECRET_LITERAL' && h.line === 1));
    }
  }
  assert.equal(candidates(`SHA-256 ${randomHex()}`).length, 0);
  assert.equal(candidates(`  "fingerprint": "${randomHex()}",`).length, 0);
  assert.ok(candidates(`  "fingerprint": "${'sk-' + randomHex()}",`).some((h) => h.kind === 'PROVIDER_TOKEN'));
});

test('Extracted source scans actual files without requiring a Git checkout', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-archive-scan-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const value = ['gsk', 'Z'.repeat(32)].join('_');
  fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(path.join(dir, 'source.mjs'), value);
  fs.writeFileSync(path.join(dir, '.env.local'), value);
  fs.writeFileSync(path.join(dir, 'dist', 'generated.js'), value);

  const result = scanSource(dir);
  assert.equal(result.scope, 'extracted-source');
  assert.equal(result.archiveFiles, 2);
  assert.deepEqual(result.credentialFiles, ['.env.local']);
  assert.deepEqual(result.findings.map(({ file, kind }) => ({ file, kind })), [
    { file: 'source.mjs', kind: 'PROVIDER_TOKEN' },
  ]);
  assert.equal(JSON.stringify(result).includes(value), false);
});

test('Manifest file paths are not mistaken for literals and still catch provider credentials', () => {
  const filename = ['subject', 'secret', 'scan.json'].join('-');
  const manifestName = 'SOURCE-MANIFEST.json';
  assert.deepEqual(candidates(`  "path": "docs/evidence/${filename}",`, manifestName), []);
  const providerValue = ['gsk', 'Z'.repeat(32)].join('_');
  assert.ok(candidates(`  "path": "docs/evidence/${providerValue}",`, manifestName).some((hit) => hit.kind === 'PROVIDER_TOKEN'));
});
