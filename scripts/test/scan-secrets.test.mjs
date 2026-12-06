import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidates } from '../scan-secrets.mjs';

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
