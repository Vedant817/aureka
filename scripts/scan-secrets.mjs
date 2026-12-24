import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function candidates(text, file = '') {
  const hits = [];
  const lines = text.split('\n');
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  const lineAt = (offset) => {
    let lo = 0, hi = starts.length;
    while (lo + 1 < hi) { const mid = (lo + hi) >>> 1; if (starts[mid] <= offset) lo = mid; else hi = mid; }
    return lo;
  };
  const patterns = [
    ['PRIVATE_KEY', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g],
    ['PROVIDER_TOKEN', /\b(?:nvapi-[A-Za-z0-9_-]{20,}|gsk_[A-Za-z0-9_-]{20,}|sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|sk_[A-Za-z0-9]{20,}|AIza[\w-]{30,}|gh[pousr]_[\w]{20,}|github_pat_[\w]{30,}|AKIA[A-Z0-9]{16}|xox[baprs]-[\w-]{15,})\b/g],
    ['SECRET_LITERAL', /\b[\w]*(?:secret|token|seed|api_?key)["']?\s*[:=]\s*(['"])([^'"\r\n]+)\1/gi],
    ['SECRET_LITERAL', /(['"])([^'"\r\n]*(?:-secret-|-token-|-seed(?:-|(?=['"])))[^'"\r\n]*)\1/g],
    ['HEX_MATERIAL', /\b[a-fA-F0-9]{32,128}\b/g],
  ];
    for (const [kind, pattern] of patterns) {
      pattern.lastIndex = 0;
      for (const match of text.matchAll(pattern)) {
        const index = lineAt(match.index);
        const line = lines[index];
        const value = kind === 'SECRET_LITERAL' ? match[2] : match[0];
        // Archive manifest path entries are filenames. Specific provider/key patterns still apply.
        if (kind === 'SECRET_LITERAL' && file === 'SOURCE-MANIFEST.json' && /^\s*"path": "[^"\\]+",?\s*$/.test(line)) continue;
        if (kind === 'SECRET_LITERAL' && /^\$\{[\w.]+\}$/.test(value)) continue; // A template expression is not a fixed credential.
        if (kind === 'SECRET_LITERAL' && (value.length < 8 || /^[A-Z_]+(?:KEY|TOKEN|SECRET|SEED)$/.test(value))) continue;
        if (kind === 'SECRET_LITERAL' && /^(?:utf8|hex|sha256|base64|Bearer |KEY|UNKNOWN|normal|[./]|\s*$)$/.test(value)) continue;
        // Checksum evidence is public. Secret assignments are checked independently above.
        const context = lines.slice(Math.max(0, index - 2), index + 2).join(' ');
        if (kind === 'HEX_MATERIAL' && /^\s*"fingerprint"\s*:\s*"[a-f0-9]{64}"\s*,?\s*$/i.test(line)) continue;
        if (kind === 'HEX_MATERIAL' && (/sha-?256|checksum|digest|hash|integrity/i.test(context) || /hash|\.sha256$/i.test(file) && /^[a-f0-9]{64}\s+\S+/i.test(line))) continue;
        hits.push({ line: index + 1, kind, fingerprint: crypto.createHash('sha256').update(value).digest('hex') });
      }
    }
  return hits;
}

const GENERATED_DIRS = new Set(['node_modules', 'dist', 'build', 'data', 'coverage', 'test-results', 'playwright-report']);

function* archiveFiles(base, relative = '') {
  for (const entry of fs.readdirSync(path.join(base, relative), { withFileTypes: true })) {
    const file = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory() && !GENERATED_DIRS.has(entry.name)) yield* archiveFiles(base, file);
    if (entry.isFile()) yield file;
  }
}

export function scanSource(base = root) {
  base = fs.realpathSync(base);
  const checkout = fs.existsSync(path.join(base, '.git'));
  const files = checkout
    ? [...new Set(execFileSync('git', ['ls-files', '-z'], { cwd: base, encoding: 'utf8' }).split('\0').filter(Boolean))]
    : [...archiveFiles(base)];
  const inventoryPath = path.join(base, 'scripts/test-only-secrets.json');
  const inventory = fs.existsSync(inventoryPath) ? JSON.parse(fs.readFileSync(inventoryPath, 'utf8')) : [];
  const findings = [];
  const credentialFiles = [];
  let testOnlyMatches = 0;
  let publicArtifactMatches = 0;
  for (const file of files) {
    const source = path.join(base, file);
    if (!fs.lstatSync(source, { throwIfNoEntry: false })?.isFile() || path.relative(source, fs.realpathSync(source)) !== '') continue;
    const name = path.posix.basename(file);
    if (name === '.anchor-dev-secret' || name === '.env' || (name.startsWith('.env.') && name !== '.env.example')) {
      credentialFiles.push(file);
      continue;
    }
    const bytes = fs.readFileSync(source);
    if (bytes.includes(0)) continue; // Binary assets are not decoded as text.
    for (const hit of candidates(bytes.toString('utf8'), file)) {
      // Explicit fingerprint+file exceptions apply ONLY to generic test literals, never provider tokens/private keys.
      const fixture = !['PRIVATE_KEY', 'PROVIDER_TOKEN'].includes(hit.kind) && inventory.find((x) => x.file === file && x.fingerprint === hit.fingerprint && x.kind === hit.kind && ['TEST_ONLY', 'PUBLIC_ARTIFACT'].includes(x.label));
      if (fixture?.label === 'TEST_ONLY') testOnlyMatches++;
      else if (fixture?.label === 'PUBLIC_ARTIFACT') publicArtifactMatches++;
      else findings.push({ file, ...hit });
    }
  }
  const anchorPaths = ['data/.anchor-dev-secret', '.anchor-dev-secret', 'tmp/.anchor-dev-secret'];
  const ignored = checkout
    ? spawnSync('git', ['check-ignore', '--no-index', ...anchorPaths], { cwd: base, encoding: 'utf8' })
    : null;
  return {
    check: 'scan:secrets',
    scope: checkout ? 'tracked-checkout' : 'extracted-source',
    trackedFiles: checkout ? files.length : null,
    archiveFiles: checkout ? null : files.length,
    testOnlyMatches,
    publicArtifactMatches,
    findings,
    credentialFiles,
    anchorKeyTracked: checkout ? credentialFiles.filter((file) => path.posix.basename(file) === '.anchor-dev-secret') : [],
    anchorKeyIgnored: ignored === null ? null : ignored.status === 0 && ignored.stdout.trim().split(/\r?\n/).length === anchorPaths.length,
    note: 'Heuristic text scan. Credential values are never printed. TEST_ONLY literals use exact file and fingerprint exceptions.',
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = scanSource();
  console.log(JSON.stringify(result, null, 2));
  if (result.findings.length || result.credentialFiles.length || result.anchorKeyIgnored === false) process.exitCode = 1;
}
