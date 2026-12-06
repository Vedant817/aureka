import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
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
    ['PROVIDER_TOKEN', /\b(?:nvapi-[A-Za-z0-9_-]{20,}|gsk_[A-Za-z0-9_-]{20,}|sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|AIza[\w-]{30,}|gh[pousr]_[\w]{20,}|github_pat_[\w]{30,}|AKIA[A-Z0-9]{16}|xox[baprs]-[\w-]{15,})\b/g],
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

export function scanTracked() {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root }).toString().split('\0').filter(Boolean);
  const inventoryPath = path.join(root, 'scripts/test-only-secrets.json');
  const inventory = fs.existsSync(inventoryPath) ? JSON.parse(fs.readFileSync(inventoryPath, 'utf8')) : [];
  const findings = [];
  let testOnlyMatches = 0;
  let publicArtifactMatches = 0;
  for (const file of files) {
    const bytes = fs.readFileSync(path.join(root, file));
    if (bytes.includes(0)) continue; // Binary assets are not decoded as text.
    for (const hit of candidates(bytes.toString('utf8'), file)) {
      // Explicit fingerprint+file exceptions apply ONLY to generic test literals, never provider tokens/private keys.
      const fixture = !['PRIVATE_KEY', 'PROVIDER_TOKEN'].includes(hit.kind) && inventory.find((x) => x.file === file && x.fingerprint === hit.fingerprint && x.kind === hit.kind && ['TEST_ONLY', 'PUBLIC_ARTIFACT'].includes(x.label));
      if (fixture?.label === 'TEST_ONLY') testOnlyMatches++;
      else if (fixture?.label === 'PUBLIC_ARTIFACT') publicArtifactMatches++;
      else findings.push({ file, ...hit });
    }
  }
  const keyFiles = files.filter((f) => /(?:^|\/)\.anchor-dev-secret$/.test(f));
  const ignored = execFileSync('git', ['check-ignore', '--no-index', 'data/.anchor-dev-secret', '.anchor-dev-secret', 'tmp/.anchor-dev-secret'], { cwd: root }).toString().trim().split(/\r?\n/);
  const result = { check: 'scan:secrets', trackedFiles: files.length, testOnlyMatches, publicArtifactMatches, findings, anchorKeyTracked: keyFiles, anchorKeyIgnored: ignored.length === 3, note: 'Heuristic tracked-text scan; values are never printed. Digest evidence is permitted; TEST_ONLY literals use exact file+fingerprint exceptions.' };
  console.log(JSON.stringify(result, null, 2));
  if (findings.length || keyFiles.length || !result.anchorKeyIgnored) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) scanTracked();
