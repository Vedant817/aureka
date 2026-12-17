import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CONTROLS, KEY_ARTIFACTS, PACK_PATH, STATUSES, verifyCompliancePack } from '../compliance-pack.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EXTERNAL_GAP_IDS = ['live-db-encryption', 'india-region-log-pinning', 'external-worm-rfc3161', 'vendor-dpas'];

test('I09: every control lists existing artifacts and a valid status', () => {
  const result = verifyCompliancePack({ rootDir: ROOT, generatedAt: '2026-12-17T00:00:00.000Z' });
  assert.equal(result.kind, 'aureka-compliance-evidence-pack-verification');
  assert.equal(result.readOnly, true);
  assert.equal(result.controls.length, CONTROLS.length);
  assert.equal(result.summary.controlCount, CONTROLS.length);
  assert.equal(result.summary.allArtifactsPresent, true, `missing: ${result.summary.missingArtifacts.join(', ')}`);
  for (const control of result.controls) {
    assert.equal(STATUSES.includes(control.status), true, `${control.id} status ${control.status}`);
    assert.equal(control.artifacts.length > 0, true, `${control.id} has no artifacts`);
    for (const artifact of control.artifacts) {
      assert.equal(artifact.exists, true, `${control.id} artifact missing: ${artifact.path}`);
      assert.equal(typeof artifact.bytes, 'number', `${control.id} artifact bytes: ${artifact.path}`);
    }
  }
});

test('I09: key artifacts carry recomputed SHA-256 digests', () => {
  const result = verifyCompliancePack({ rootDir: ROOT, generatedAt: '2026-12-17T00:00:00.000Z' });
  assert.deepEqual(result.keyArtifacts.map((a) => a.path).sort(), [...KEY_ARTIFACTS].sort());
  for (const artifact of result.keyArtifacts) {
    assert.equal(artifact.exists, true, `key artifact missing: ${artifact.path}`);
    assert.match(artifact.sha256, /^[0-9a-f]{64}$/, `bad sha256 for ${artifact.path}`);
  }
});

test('I09: pack doc lists every control and names the external gaps honestly', () => {
  const packText = fs.readFileSync(path.join(ROOT, PACK_PATH), 'utf8');
  for (const control of CONTROLS) {
    assert.equal(packText.includes(control.id), true, `pack missing control id: ${control.id}`);
  }
  const result = verifyCompliancePack({ rootDir: ROOT });
  assert.equal(result.summary.packListsAllControls, true);
  assert.deepEqual(result.summary.packMissingControlIds, []);
  for (const id of EXTERNAL_GAP_IDS) {
    const control = CONTROLS.find((c) => c.id === id);
    assert.equal(control?.status, 'external-gap', `${id} must be an external gap`);
  }
});

test('I09: CLI runs and prints a JSON summary listing all controls', () => {
  const run = spawnSync(process.execPath, ['--no-warnings', 'scripts/compliance-pack.mjs'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const parsed = JSON.parse(run.stdout);
  assert.deepEqual(parsed.controls.map((c) => c.id), CONTROLS.map((c) => c.id));
  assert.equal(parsed.summary.allArtifactsPresent, true);
  assert.equal(parsed.summary.packListsAllControls, true);
  assert.equal(parsed.summary.byStatus['external-gap'], EXTERNAL_GAP_IDS.length);
});
