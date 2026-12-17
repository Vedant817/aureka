/**
 * Deterministic, offline SBOM generator from package-lock.json (Node stdlib only, no network).
 *
 * Writes docs/evidence/sbom.json. No timestamps are emitted, keys and the package
 * list are stably sorted, and duplicates are merged, so repeated runs on the
 * same lockfile produce byte-identical output.
 *
 * Inclusion: versioned `node_modules/...` entries only. The root/workspace
 * entries and `link: true` workspace links are excluded. Duplicate
 * name+version entries merge as: dev only when every occurrence is dev,
 * resolved when any occurrence is resolved, and the lexicographically
 * smallest non-null license. License is the lockfile `license` string or null.
 *
 * Usage:
 *   node scripts/sbom.mjs            write docs/evidence/sbom.json + summary
 *   node scripts/sbom.mjs --stdout   print the SBOM JSON, write nothing
 *   node scripts/sbom.mjs --check    exit 1 if the committed SBOM has drifted
 *   node scripts/sbom.mjs --root <dir>  use <dir> instead of the repo root
 * Exit codes: 0 ok, 1 drift/missing SBOM in --check mode, 2 usage/input error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SBOM_PATH = 'docs/evidence/sbom.json';
export const LOCKFILE_PATH = 'package-lock.json';

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function packageName(key, entry) {
  if (typeof entry.name === 'string' && entry.name.length > 0) return entry.name;
  const marker = 'node_modules/';
  const rest = key.slice(key.lastIndexOf(marker) + marker.length);
  const segments = rest.split('/').filter((segment) => segment.length > 0);
  if (segments.length === 0) return null;
  if (segments[0].startsWith('@')) {
    return segments.length >= 2 ? `${segments[0]}/${segments[1]}` : null;
  }
  return segments[0];
}

function isNodeModulesKey(key) {
  return key === 'node_modules' || key.startsWith('node_modules/') || key.includes('/node_modules/');
}

function licenseOf(entry) {
  return typeof entry.license === 'string' && entry.license.length > 0 ? entry.license : null;
}

export function buildSbom({ rootDir } = {}) {
  const root = rootDir ? path.resolve(rootDir) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const lockPath = path.join(root, ...LOCKFILE_PATH.split('/'));
  let lock;
  try {
    lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  } catch (err) {
    throw new Error(`cannot read lockfile ${LOCKFILE_PATH}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!lock || typeof lock !== 'object' || typeof lock.packages !== 'object' || lock.packages === null) {
    throw new Error(`${LOCKFILE_PATH} has no "packages" map (expected a lockfileVersion 2/3 lockfile)`);
  }

  const byNameVersion = new Map();
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (!entry || typeof entry !== 'object') continue;
    if (!isNodeModulesKey(key)) continue;
    if (entry.link === true) continue;
    if (typeof entry.version !== 'string' || entry.version.length === 0) continue;
    const name = packageName(key, entry);
    if (!name) continue;

    const license = licenseOf(entry);
    const dev = entry.dev === true;
    const resolved = Boolean(entry.resolved);
    const mapKey = `${name}\u0000${entry.version}`;
    const existing = byNameVersion.get(mapKey);
    if (!existing) {
      byNameVersion.set(mapKey, { name, version: entry.version, dev, license, resolved });
    } else {
      existing.dev = existing.dev && dev;
      existing.resolved = existing.resolved || resolved;
      if (license !== null && (existing.license === null || license < existing.license)) {
        existing.license = license;
      }
    }
  }

  const packages = [...byNameVersion.values()].sort(
    (a, b) => compareStrings(a.name, b.name) || compareStrings(a.version, b.version),
  );
  const dev = packages.filter((pkg) => pkg.dev).length;
  return {
    generatedFrom: 'package-lock.json',
    lockfileVersion: typeof lock.lockfileVersion === 'number' ? lock.lockfileVersion : null,
    counts: { total: packages.length, prod: packages.length - dev, dev },
    packages,
  };
}

export function serializeSbom(sbom) {
  return `${JSON.stringify(sbom, null, 2)}\n`;
}

export function licenseCounts(sbom) {
  const known = sbom.packages.filter((pkg) => pkg.license !== null).length;
  return { known, unknown: sbom.packages.length - known };
}

function parseArgs(argv) {
  const out = { stdout: false, check: false, rootDir: undefined };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--stdout') {
      out.stdout = true;
    } else if (argv[i] === '--check') {
      out.check = true;
    } else if (argv[i] === '--root') {
      out.rootDir = argv[++i];
      if (!out.rootDir) throw new Error('--root requires a directory.');
    } else {
      throw new Error(`Unknown argument: ${argv[i]}`);
    }
  }
  if (out.stdout && out.check) throw new Error('--stdout and --check are mutually exclusive.');
  return out;
}

function main() {
  try {
    const { stdout, check, rootDir } = parseArgs(process.argv.slice(2));
    const root = rootDir ? path.resolve(rootDir) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const sbom = buildSbom({ rootDir: root });
    const serialized = serializeSbom(sbom);

    if (stdout) {
      process.stdout.write(serialized);
      return;
    }

    const sbomAbs = path.join(root, ...SBOM_PATH.split('/'));
    if (check) {
      let committed = null;
      try {
        committed = fs.readFileSync(sbomAbs, 'utf8');
      } catch {
        committed = null;
      }
      if (committed !== serialized) {
        console.error(`drift: ${SBOM_PATH} does not match regenerated SBOM from ${LOCKFILE_PATH}; run: node scripts/sbom.mjs`);
        process.exitCode = 1;
        return;
      }
      console.log(`ok: ${SBOM_PATH} matches ${LOCKFILE_PATH} (${sbom.counts.total} packages)`);
      return;
    }

    fs.mkdirSync(path.dirname(sbomAbs), { recursive: true });
    fs.writeFileSync(sbomAbs, serialized);
    const licenses = licenseCounts(sbom);
    console.log(`SBOM written to ${SBOM_PATH}`);
    console.log(`Packages: ${sbom.counts.total} (prod ${sbom.counts.prod}, dev ${sbom.counts.dev})`);
    console.log(`Licenses: known ${licenses.known}, unknown ${licenses.unknown}`);
  } catch (err) {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 2;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) main();
