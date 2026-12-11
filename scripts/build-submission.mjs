import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Builds submission/AUreka-prototype.zip: source + run instructions (root README),
 * .env.example, synthetic generator + seed DB dump, BENCHMARK / REQUIREMENTS-TRACE /
 * KNOWN-LIMITATIONS / SECURITY / ARCHITECTURE docs. Deterministic file list; secrets,
 * node_modules, .git and live DBs are excluded (a fresh seed DB is generated inside).
 * Usage: node scripts/build-submission.mjs
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STAGE_PARENT = path.join(ROOT, 'submission', 'build');
const STAGE = path.join(STAGE_PARENT, 'AUreka-prototype');
const ZIP = path.join(ROOT, 'submission', 'AUreka-prototype.zip');

fs.rmSync(STAGE, { recursive: true, force: true });
fs.mkdirSync(STAGE, { recursive: true });

const EXCLUDE_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.t3', 'submission', 'tmp']);
const EXCLUDE_FILES = new Set(['.env']);
// Judge package stays lean: research corpora, pitch-video builds and large media
// remain in the repo but are not needed to run the prototype.
const EXCLUDE_PREFIXES = ['docs/research/raw', 'docs/pdf-work', 'docs/extra', 'docs/presentation/video', 'docs/presentation/build', 'docs/presentation/renders'];
const EXCLUDE_FILENAMES = new Set(['AUreka-interactive-deck.html']);
function excluded(rel) {
  const posix = rel.split(path.sep).join('/');
  return EXCLUDE_PREFIXES.some((p) => posix.startsWith(p)) || posix.endsWith('.mp4');
}
function copyTree(src, dst, relBase = '') {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (EXCLUDE_DIRS.has(entry.name) || EXCLUDE_FILES.has(entry.name) || EXCLUDE_FILENAMES.has(entry.name)) continue;
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (excluded(rel)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyTree(s, d, rel);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

// Source (whole repo minus exclusions)
copyTree(ROOT, STAGE);
// Drop live data dir contents (audit txt dumps, DBs, caches); a fresh seed DB replaces them below.
const stageData = path.join(STAGE, 'data');
if (fs.existsSync(stageData)) {
  for (const name of fs.readdirSync(stageData)) fs.rmSync(path.join(stageData, name), { recursive: true, force: true });
}
// Prototype package docs at the package root (judge-facing names unchanged)
for (const [src, dst] of [
  ['docs/prototype/BENCHMARK.md', 'BENCHMARK.md'],
  ['docs/prototype/REQUIREMENTS-TRACE.md', 'REQUIREMENTS-TRACE.md'],
  ['docs/prototype/SECURITY.md', 'SECURITY.md'],
  ['docs/KNOWN-LIMITATIONS.md', 'KNOWN-LIMITATIONS.md'],
  ['docs/ARCHITECTURE.md', 'ARCHITECTURE.md'],
]) {
  fs.copyFileSync(path.join(ROOT, src), path.join(STAGE, dst));
}
// Judge README (run instructions) — written by the package builder, not the repo README.
fs.writeFileSync(path.join(STAGE, 'README.md'), `# AUreka — UC3 Multilingual Inbound Voice Agent (prototype submission)

Deterministic policy gateway voice agent: the LLM only proposes a typed intent,
a TypeScript gateway authorizes/refuses/transfers, and a SIMULATED mock bank confirms
before anything is spoken as done. All bank data and OTP delivery are SIMULATED/MOCK.

## Quick start (no keys needed — offline degraded mode)
Requires Node >= 22.18.

    npm install
    npm run demo            # builds web UI, starts server on http://127.0.0.1:3001
    # supervised (auto-restart with backoff):  npm run demo -- --supervise

Open http://127.0.0.1:3001 — the banner shows the live mode (deterministic NLU + gateway,
typed input). Start a call, type a turn, use preset buttons Call 1-4 for the four journeys.

## Docker (one command)
    docker compose up --build
Then open http://127.0.0.1:3001 (same offline-first defaults).

## Configuration
Copy \`.env.example\` to \`.env\` only if you want live providers. Defaults need no keys.
Optional live modes: SPEECH_PROVIDER=elevenlabs (Scribe/TTS, needs ELEVENLABS_API_KEY and
AUREKA_VERIFIED_FREE_SERVICES=elevenlabs), LLM_PROVIDER=nvidia|groq|ollama|offline_deterministic.
Sarvam/Gemini adapters exist in code but are off by default and unused in the demo.

## Data
- Synthetic generator (seeded, deterministic): \`npm run bank:load -- --generate\`
  produces 100 customers / 1,742 transactions (SIMULATED) matching the UC3 schema,
  with edge cases. A seed DB dump is in \`data/aureka.db\` in this package.
- Official pack (if AU provides it): place the Excel in \`data/official/\` and run
  \`npm run bank:load -- <path.xlsx>\` — zero code changes (validated loader).
- KB: public-AU grounded chunks (source URL + fetch date in \`packages/kb/src/publicSeed.ts\`);
  official KBs load via \`npm run kb:load -- <path>\`.

## Verify
    npm run typecheck && npm test && npm run check:leakage && npm run scan:secrets
    npm run soak -- --calls=200     # degraded-mode journey soak
    curl http://127.0.0.1:3001/health   # and /ready

## Docs in this package
BENCHMARK.md (measurements, first-run vs post-hoc kept apart) · REQUIREMENTS-TRACE.md
(UC3 requirement -> code/test/evidence) · SECURITY.md (RBI/DPDP mapping) ·
KNOWN-LIMITATIONS.md · ARCHITECTURE.md · docs/prototype/STATUS.md (live checklist).

Prototype deadline context: HackerEarth UC3, freeze 19 Dec 2026 23:59 IST.
`);

// Fresh seed DB dump inside the package (generated, SIMULATED)
const seedDb = path.join(STAGE, 'data', 'aureka.db');
fs.mkdirSync(path.dirname(seedDb), { recursive: true });
const bankCli = spawnSync(process.execPath, ['--no-warnings', 'packages/bank/src/cli.ts', '--generate'], {
  cwd: STAGE, env: { ...process.env, AUREKA_DB_PATH: seedDb }, encoding: 'utf8',
});
if (bankCli.status !== 0) throw new Error(`seed DB generation failed:\n${bankCli.stderr ?? bankCli.stdout}`);
console.log(bankCli.stdout.trim().split('\n').slice(0, 3).join('\n'));

// Zip with forward-slash paths on every platform (bsdtar ships with Windows 10+ and
// all macOS/Linux). Contents sit at the archive root next to README.md.
fs.rmSync(ZIP, { force: true });
const tarBin = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
const zipResult = spawnSync(tarBin, ['-a', '-cf', '../AUreka-prototype.zip', '-C', 'AUreka-prototype', '.'], { cwd: STAGE_PARENT, encoding: 'utf8' });
if (zipResult.status !== 0) throw new Error(`zip failed: ${zipResult.stderr ?? zipResult.stdout}`);
const sizeMB = (fs.statSync(ZIP).size / 1048576).toFixed(2);
console.log(`Built ${ZIP} (${sizeMB} MB) from ${STAGE}`);
