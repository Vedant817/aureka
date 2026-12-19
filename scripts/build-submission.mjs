import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import JSZip from 'jszip';

/**
 * Builds submission/AUreka-prototype.zip: source + run instructions (root README),
 * .env.example, synthetic generator + seed DB dump, BENCHMARK / REQUIREMENTS-TRACE /
 * KNOWN-LIMITATIONS / SECURITY / ARCHITECTURE docs. Deterministic file list; secrets,
 * node_modules, .git and live DBs are excluded (a fresh seed DB is generated inside).
 * Run from a source checkout with npm run submission:build.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ZIP = path.join(ROOT, 'submission', 'AUreka-prototype.zip');
const ZIP_DATE = new Date(Date.UTC(2000, 0, 1));
const MANIFEST = 'SOURCE-MANIFEST.json';

const EXCLUDE_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.t3', 'submission', 'tmp', 'data', 'agent-skills']);
// Judge package stays lean: research corpora, pitch-video builds and large media
// remain in the repo but are not needed to run the prototype.
const EXCLUDE_PREFIXES = ['docs/research/raw', 'docs/research/packs', 'docs/presentation/renders'];
const EXCLUDE_FILENAMES = new Set(['AUreka-interactive-deck.html', '.env', '.anchor-dev-secret', MANIFEST, 'skills-lock.json']);
const PROVIDED_CLIPS = 'eval/benchmark/clips/provided/';
const RUNTIME_ROOTS = ['apps', 'packages', 'scripts', 'eval', 'tests'];
const RUNTIME_EXTENSION = /\.(?:[cm]?[jt]sx?|jsonl?|sha256|css|html|svg|sql|wasm|py|sh|ps1)$/i;

function eligibleSubmissionFile(file) {
  const parts = file.split('/');
  const name = parts.pop();
  if (parts.some((part) => EXCLUDE_DIRS.has(part)) || EXCLUDE_FILENAMES.has(name)) return false;
  if (name.startsWith('.env.') && name !== '.env.example') return false;
  if (EXCLUDE_PREFIXES.some((prefix) => file.startsWith(prefix + '/')) || /\.mp4$/i.test(name)) return false;
  return !file.startsWith(PROVIDED_CLIPS) || file === PROVIDED_CLIPS + 'README.md';
}

function isRuntimeSource(file) {
  return RUNTIME_ROOTS.includes(file.split('/', 1)[0]) && RUNTIME_EXTENSION.test(file);
}

function gitFiles(checkout, ...args) {
  return execFileSync('git', ['ls-files', '-z', ...args], { cwd: checkout, encoding: 'utf8' })
    .split('\0').filter(Boolean);
}

export function submissionSourceFiles(root) {
  const checkout = fs.realpathSync(root);
  if (!fs.existsSync(path.join(checkout, '.git'))) {
    throw new Error('Build the submission from the Git source checkout.');
  }
  const issues = gitFiles(checkout, '--others', '--exclude-standard', '--', ...RUNTIME_ROOTS)
    .filter((file) => isRuntimeSource(file) && eligibleSubmissionFile(file))
    .map((file) => `Untracked runtime source: ${file}`);
  const sources = [];
  const tracked = [...new Set(gitFiles(checkout, '--cached'))].sort();
  for (const file of tracked) {
    if (!eligibleSubmissionFile(file)) continue;
    const source = path.join(checkout, file);
    const entry = fs.lstatSync(source, { throwIfNoEntry: false });
    if (entry?.isFile() && path.relative(source, fs.realpathSync(source)) === '') {
      sources.push(file);
    } else if (isRuntimeSource(file)) {
      issues.push(`Tracked runtime source is missing or cannot be packaged: ${file}`);
    }
  }
  if (issues.length) {
    throw new Error(`Cannot build submission with incomplete runtime sources.\n${issues.join('\n')}\nStage intended additions or deletions, or restore missing files.`);
  }
  return sources;
}

const ROOT_DOCS = [
  ['docs/prototype/BENCHMARK.md', 'BENCHMARK.md'],
  ['docs/prototype/REQUIREMENTS-TRACE.md', 'REQUIREMENTS-TRACE.md'],
  ['docs/prototype/SECURITY.md', 'SECURITY.md'],
  ['docs/KNOWN-LIMITATIONS.md', 'KNOWN-LIMITATIONS.md'],
  ['docs/ARCHITECTURE.md', 'ARCHITECTURE.md'],
];
// Judge README (run instructions) — written by the package builder, not the repo README.
const JUDGE_README = `# AUreka — UC3 Multilingual Inbound Voice Agent (prototype submission)

Deterministic policy gateway voice agent: the LLM only proposes a typed intent,
a TypeScript gateway authorizes/refuses/transfers, and a SIMULATED mock bank confirms
before anything is spoken as done. All bank data and OTP delivery are SIMULATED/MOCK.

## Quick start (no keys needed — offline degraded mode)
Requires Node >= 22.18.

    npm ci
    npm run demo            # builds web UI, starts server on http://127.0.0.1:3001
    # supervised (auto-restart with backoff):  npm run demo -- --supervise

Open http://127.0.0.1:3001 — the banner shows the live mode (deterministic NLU + gateway,
typed input). Start a call, type a turn, use preset buttons Call 1-4 for the four journeys.

## Docker (Compose 2.24+)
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
SOURCE-MANIFEST.json records the base Git commit and SHA-256 of each other archive file.

Prototype deadline context: HackerEarth UC3, freeze 19 Dec 2026 23:59 IST.
`;

export async function buildSubmission(outputFile = ZIP) {
  const zip = new JSZip();
  const fileOptions = { date: ZIP_DATE, createFolders: false };
  const files = new Map();
  const addFile = (name, contents) => {
    zip.file(name, contents, fileOptions);
    files.set(name, createHash('sha256').update(contents).digest('hex'));
  };
  const sourceFiles = submissionSourceFiles(ROOT);
  const baseCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  for (const file of sourceFiles) addFile(file, fs.readFileSync(path.join(ROOT, file)));
  for (const [source, destination] of ROOT_DOCS) addFile(destination, fs.readFileSync(path.join(ROOT, source)));
  addFile('README.md', JUDGE_README);

  // Generate the seed and write the archive beside the destination so a failed build
  // keeps the last verified archive intact. Only this build's temp files are removed.
  const output = path.resolve(outputFile);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(path.dirname(output), '.aureka-package-'));
  const seedDb = path.join(tempDir, 'aureka.db');
  const pendingZip = path.join(tempDir, 'AUreka-prototype.zip');
  // Seed source: generator by default. Set AUREKA_SUBMISSION_SEED_XLSX to the
  // organizer dummy workbook and/or AUREKA_SUBMISSION_KB_DIR to the organizer
  // KB folder to ship a DB imported from the official pack instead (provenance
  // recorded in the manifest; both paths are labelled SIMULATED by the loaders).
  const seedXlsx = process.env.AUREKA_SUBMISSION_SEED_XLSX;
  const kbDir = process.env.AUREKA_SUBMISSION_KB_DIR;
  try {
    execFileSync(process.execPath, ['--no-warnings', 'packages/bank/src/cli.ts', ...(seedXlsx ? [seedXlsx] : ['--generate'])], {
      cwd: ROOT, env: { ...process.env, AUREKA_DB_PATH: seedDb }, stdio: ['ignore', 'ignore', 'inherit'],
    });
    if (kbDir) {
      execFileSync(process.execPath, ['--no-warnings', 'packages/kb/src/cli.ts', '--db', seedDb, kbDir], {
        cwd: ROOT, env: { ...process.env, AUREKA_DB_PATH: seedDb }, stdio: ['ignore', 'ignore', 'inherit'],
      });
    }
    addFile('data/aureka.db', fs.readFileSync(seedDb));
    zip.file(MANIFEST, JSON.stringify({
      baseCommit,
      seed: {
        bank: seedXlsx ? 'organizer-workbook' : 'synthetic-generator',
        knowledgeBase: kbDir ? 'organizer-packs' : 'synthetic-seed',
      },
      description: 'Tracked working tree and generated submission files. Hashes describe the exact archived bytes.',
      files: [...files.keys()].sort().map((name) => ({ path: name, sha256: files.get(name) })),
    }, null, 2) + '\n', fileOptions);
    await pipeline(
      zip.generateNodeStream({ compression: 'DEFLATE', streamFiles: true }),
      fs.createWriteStream(pendingZip, { flags: 'wx' }),
    );
    fs.renameSync(pendingZip, output);
  } finally {
    for (const file of fs.readdirSync(tempDir)) fs.unlinkSync(path.join(tempDir, file));
    fs.rmdirSync(tempDir);
  }
  console.log(`Built ${output} (${(fs.statSync(output).size / 1048576).toFixed(2)} MB)`);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await buildSubmission();
}
