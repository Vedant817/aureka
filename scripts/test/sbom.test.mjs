import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SBOM_PATH, buildSbom, licenseCounts } from '../sbom.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, 'scripts', 'sbom.mjs');

function runSbom(args, rootDir) {
  const argv = ['--no-warnings', SCRIPT, ...(rootDir ? ['--root', rootDir] : []), ...args];
  return spawnSync(process.execPath, argv, { cwd: ROOT, encoding: 'utf8' });
}

test('SBOM: --stdout prints the expected shape with stable key order', () => {
  const run = runSbom(['--stdout']);
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const sbom = JSON.parse(run.stdout);

  assert.deepEqual(Object.keys(sbom), ['generatedFrom', 'lockfileVersion', 'counts', 'packages']);
  assert.equal(sbom.generatedFrom, 'package-lock.json');
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
  assert.equal(sbom.lockfileVersion, lock.lockfileVersion);

  assert.deepEqual(Object.keys(sbom.counts), ['total', 'prod', 'dev']);
  assert.equal(sbom.counts.total, sbom.packages.length);
  assert.equal(sbom.counts.total > 0, true);
  assert.equal(sbom.counts.prod + sbom.counts.dev, sbom.counts.total);
  assert.equal(sbom.counts.dev, sbom.packages.filter((pkg) => pkg.dev).length);
  assert.equal(sbom.counts.prod, sbom.packages.filter((pkg) => !pkg.dev).length);

  for (const pkg of sbom.packages) {
    assert.deepEqual(Object.keys(pkg), ['name', 'version', 'dev', 'license', 'resolved']);
    assert.equal(typeof pkg.name, 'string');
    assert.equal(pkg.name.length > 0, true);
    assert.equal(typeof pkg.version, 'string');
    assert.equal(pkg.version.length > 0, true);
    assert.equal(typeof pkg.dev, 'boolean');
    assert.equal(typeof pkg.resolved, 'boolean');
    assert.equal(pkg.license === null || typeof pkg.license === 'string', true);
  }

  const licenses = licenseCounts(sbom);
  assert.equal(licenses.known + licenses.unknown, sbom.counts.total);
});

test('SBOM: packages are deduped by name+version and sorted by name then version', () => {
  const run = runSbom(['--stdout']);
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const { packages } = JSON.parse(run.stdout);

  const keys = packages.map((pkg) => `${pkg.name}\u0000${pkg.version}`);
  assert.equal(new Set(keys).size, keys.length, 'duplicate name+version entry found');

  for (let i = 1; i < packages.length; i++) {
    const prev = packages[i - 1];
    const curr = packages[i];
    assert.equal(curr.name < prev.name, false, `out of order at ${curr.name} after ${prev.name}`);
    if (curr.name === prev.name) {
      assert.equal(curr.version < prev.version, false, `version out of order for ${curr.name}`);
    }
  }
});

test('SBOM: output is deterministic across runs and matches the committed file', () => {
  const first = runSbom(['--stdout']);
  const second = runSbom(['--stdout']);
  assert.equal(first.status, 0, first.stderr || first.stdout);
  assert.equal(second.status, 0, second.stderr || second.stdout);
  assert.equal(second.stdout, first.stdout, 'two --stdout runs differ');

  assert.deepEqual(buildSbom({ rootDir: ROOT }), JSON.parse(first.stdout));

  const committed = fs.readFileSync(path.join(ROOT, ...SBOM_PATH.split('/')), 'utf8');
  assert.equal(committed, first.stdout, 'committed SBOM differs from regenerated output');

  const check = runSbom(['--check']);
  assert.equal(check.status, 0, check.stderr || check.stdout);
});

test('SBOM: synthetic lockfile merges duplicates, derives names, and skips links/workspaces', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-sbom-'));
  try {
    const lock = {
      name: 'fixture',
      version: '0.0.0',
      lockfileVersion: 3,
      packages: {
        '': { name: 'fixture', version: '0.0.0', license: 'MIT' },
        'packages/foo': { name: '@scope/local', version: '0.1.0' },
        'node_modules/@aureka/foo': { resolved: 'packages/foo', link: true },
        'node_modules/no-version': { license: 'MIT' },
        'node_modules/beta': { version: '2.0.0', license: 'MIT' },
        'node_modules/wrap/node_modules/beta': { version: '1.0.0', dev: true, license: 'ISC' },
        'node_modules/alpha': { version: '1.0.0', dev: true, license: 'MIT', resolved: 'alpha.tgz' },
        'node_modules/beta/node_modules/alpha': { version: '1.0.0', license: 'Apache-2.0' },
        'node_modules/@scope/pkg': { version: '0.2.0', dev: true },
      },
    };
    fs.writeFileSync(path.join(dir, 'package-lock.json'), `${JSON.stringify(lock, null, 2)}\n`);

    const sbom = buildSbom({ rootDir: dir });
    assert.deepEqual(sbom, {
      generatedFrom: 'package-lock.json',
      lockfileVersion: 3,
      counts: { total: 4, prod: 2, dev: 2 },
      packages: [
        { name: '@scope/pkg', version: '0.2.0', dev: true, license: null, resolved: false },
        { name: 'alpha', version: '1.0.0', dev: false, license: 'Apache-2.0', resolved: true },
        { name: 'beta', version: '1.0.0', dev: true, license: 'ISC', resolved: false },
        { name: 'beta', version: '2.0.0', dev: false, license: 'MIT', resolved: false },
      ],
    });
    assert.deepEqual(licenseCounts(sbom), { known: 3, unknown: 1 });

    const write = runSbom([], dir);
    assert.equal(write.status, 0, write.stderr || write.stdout);
    assert.equal(write.stdout.includes('Packages: 4 (prod 2, dev 2)'), true, write.stdout);
    assert.equal(write.stdout.includes('Licenses: known 3, unknown 1'), true, write.stdout);
    assert.equal(fs.existsSync(path.join(dir, 'docs', 'evidence', 'sbom.json')), true);

    const ok = runSbom(['--check'], dir);
    assert.equal(ok.status, 0, ok.stderr || ok.stdout);

    lock.packages['node_modules/beta'].license = 'ISC';
    fs.writeFileSync(path.join(dir, 'package-lock.json'), `${JSON.stringify(lock, null, 2)}\n`);
    const drift = runSbom(['--check'], dir);
    assert.equal(drift.status, 1, drift.stdout || drift.stderr);
    assert.equal(drift.stderr.includes('drift:'), true, drift.stderr);

    const clash = runSbom(['--stdout', '--check'], dir);
    assert.equal(clash.status, 2, clash.stdout || clash.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
