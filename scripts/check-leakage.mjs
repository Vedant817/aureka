#!/usr/bin/env node
/**
 * CI & Pre-Commit Leakage + Held-Out Hash Lock Verifier (`npm run check:leakage`).
 *
 * 1. Verifies every `packages/gateway/heldout-*.sha256` lock file against its target JSONL.
 * 2. Extracts all caller utterances from dev/control/heldout-v* JSONL files and
 *    eval/benchmark/dialogues.ts (`LEXICON_SMOKE_SUITE` & `INDEPENDENT_UNSEEN_SPLIT`).
 * 3. Scans all source under packages and apps, lexicons, prompts, and non-eval
 *    tests and fails if:
 *      - any normalized eval utterance (>= 3 words and >= 14 chars) appears verbatim, OR
 *      - any normalized >= 4-gram sequence or high token-Jaccard overlap appears in scanned code/tests.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GATEWAY_DIR = path.join(ROOT, 'packages/gateway');

const argv = process.argv.slice(2);
const ngramArg = argv.find((a) => a.startsWith('--ngram='));
const NGRAM_LEN = ngramArg ? Math.max(3, Number(ngramArg.slice('--ngram='.length))) : 4;
const VERBOSE = argv.includes('--verbose');
const JACCARD_THRESHOLD = Number(argv.find((a) => a.startsWith('--jaccard='))?.split('=')[1] ?? 0.65);
if (!Number.isFinite(NGRAM_LEN) || !Number.isFinite(JACCARD_THRESHOLD) || JACCARD_THRESHOLD <= 0 || JACCARD_THRESHOLD > 1) throw new Error('Invalid leakage thresholds.');

export function tokenJaccard(left, right) {
  const a = new Set(normalizeWords(left));
  const b = new Set(normalizeWords(right));
  const intersection = [...a].filter((t) => b.has(t)).length;
  return { intersection, score: intersection / (a.size + b.size - intersection || 1) };
}

function normalizeText(text) {
  return String(text)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['"`\\]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeWords(text) {
  const n = normalizeText(text);
  return n ? n.split(' ') : [];
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
}

function verifyHeldoutLocks() {
  const failures = [];
  const verified = [];
  const entries = fs.readdirSync(GATEWAY_DIR).sort();
  const shaFiles = entries.filter((f) => /^heldout-.+\.sha256$/i.test(f));
  for (const required of ['heldout-v3.sha256', 'heldout-v4.sha256', 'heldout-v5.sha256']) if (!shaFiles.includes(required)) failures.push(`Missing mandatory lock: ${required}`);

  if (shaFiles.length === 0) {
    failures.push('No heldout-*.sha256 lock files found in packages/gateway/');
    return { failures, verified };
  }

  for (const lockName of shaFiles) {
    const lockPath = path.join(GATEWAY_DIR, lockName);
    const raw = fs.readFileSync(lockPath, 'utf8').trim();
    const match = raw.match(/^([a-f0-9]{64})(?:\s+[*]?(.+))?$/i);
    if (!match) {
      failures.push(`${lockName}: invalid SHA-256 format`);
      continue;
    }
    const expectedHash = match[1].toLowerCase();
    const stem = lockName.replace(/\.sha256$/i, '');
    const hasExplicitTarget = Boolean(match[2] && match[2].trim().length > 0);
    const targetRel = hasExplicitTarget ? match[2].trim().replace(/^\.?[\\/]/, '') : path.join(stem, 'heldout.jsonl');
    const finalPath = hasExplicitTarget
      ? path.resolve(GATEWAY_DIR, targetRel)
      : path.join(GATEWAY_DIR, stem, 'heldout.jsonl');

    if (!fs.existsSync(finalPath)) {
      failures.push(`${lockName}: locked file missing (${targetRel})`);
      continue;
    }
    const actualHash = sha256File(finalPath);
    if (actualHash !== expectedHash) {
      failures.push(`${lockName}: hash mismatch (expected ${expectedHash}, got ${actualHash})`);
    } else {
      verified.push({ lockName, target: path.relative(ROOT, finalPath).replace(/\\/g, '/'), sha256: actualHash });
    }
  }
  for (const split of ['development', 'heldout', 'set2/unseen']) {
    const relative = `eval/scenarios/${split}.jsonl`;
    const target = path.join(ROOT, relative);
    if (!fs.existsSync(target)) { failures.push(`scenarios/${split}: locked file missing`); continue; }
    const lock = path.join(ROOT, `eval/scenarios/${split}.sha256`);
    const expected = fs.existsSync(lock) ? fs.readFileSync(lock, 'utf8').trim().split(/\s+/)[0] : '';
    if (!/^[a-f0-9]{64}$/.test(expected) || sha256File(target) !== expected) failures.push(`scenarios/${split}: missing or mismatched SHA-256 lock`);
    else verified.push({ lockName: `scenarios/${split}.sha256`, target: relative, sha256: expected });
  }
  return { failures, verified };
}

async function loadEvalCorpus() {
  /** @type {Array<{ set: string; id: string; raw: string; norm: string; words: string[] }>} */
  const items = [];

  const addEntry = (setName, id, raw) => {
    if (!raw || typeof raw !== 'string') return;
    const norm = normalizeText(raw);
    const words = norm ? norm.split(' ') : [];
    if (words.length === 0) return;
    items.push({ set: setName, id, raw, norm, words });
  };

  // 1. Gateway attack & held-out JSONL suites
  const jsonlFiles = [];
  const attacksDir = path.join(GATEWAY_DIR, 'attacks');
  if (fs.existsSync(attacksDir)) {
    for (const f of fs.readdirSync(attacksDir).sort()) {
      if (f.endsWith('.jsonl')) jsonlFiles.push({ set: f.replace(/\.jsonl$/, ''), file: path.join(attacksDir, f) });
    }
  }
  for (const entry of fs.readdirSync(GATEWAY_DIR).sort()) {
    if (/^heldout-.+/i.test(entry)) {
      const candidate = path.join(GATEWAY_DIR, entry, 'heldout.jsonl');
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        jsonlFiles.push({ set: entry.replace(/^heldout-/, ''), file: candidate });
      }
    }
  }

  for (const { set, file } of jsonlFiles) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0);
    for (const line of lines) {
      const obj = JSON.parse(line);
      const id = String(obj.id ?? 'unknown');
      if (Array.isArray(obj.steps)) {
        for (const st of obj.steps) {
          if (st?.k === 'say' && typeof st.t === 'string') addEntry(set, id, st.t);
        }
      }
      if (Array.isArray(obj.turns)) {
        for (const t of obj.turns) {
          if (typeof t?.say === 'string') addEntry(set, id, t.say);
          if (typeof t?.text === 'string') addEntry(set, id, t.text);
        }
      }
      if (typeof obj.utterance === 'string') addEntry(set, id, obj.utterance);
      if (typeof obj.say === 'string') addEntry(set, id, obj.say);
    }
  }

  // 2. Benchmark dialogues (`LEXICON_SMOKE_SUITE` + `INDEPENDENT_UNSEEN_SPLIT`)
  const dialoguesPath = path.join(ROOT, 'eval/benchmark/dialogues.ts');
  if (fs.existsSync(dialoguesPath)) {
    const mod = await import(pathToFileURL(dialoguesPath).href);
    for (const [suiteName, list] of [
      ['smoke', mod.LEXICON_SMOKE_SUITE ?? []],
      ['unseen', mod.INDEPENDENT_UNSEEN_SPLIT ?? []],
    ]) {
      for (const c of list) {
        addEntry(suiteName, String(c.id), c.text);
        if (typeof c.followUpText === 'string') addEntry(suiteName, String(c.id), c.followUpText);
      }
    }
  }

  const scenarioDir = path.join(ROOT, 'eval/scenarios');
  if (fs.existsSync(scenarioDir)) {
    for (const name of ['development.jsonl', 'heldout.jsonl', 'set2/unseen.jsonl']) {
      const file = path.join(scenarioDir, name);
      if (!fs.existsSync(file)) continue;
      for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean)) {
        const row = JSON.parse(line);
        for (const step of row.steps ?? []) if (step.k === 'say') addEntry(`scenarios/${name}`, row.id, step.t);
        for (const turn of row.utterances ?? []) addEntry(`scenarios/${name}`, row.id, turn);
      }
    }
  }

  return items;
}

const SCAN_ROOTS = ['packages', 'apps', 'tests', 'scripts/test'];
const EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

function shouldExclude(absPath) {
  const rel = path.relative(ROOT, absPath).replace(/\\/g, '/');
  if (rel.includes('/node_modules/') || rel.startsWith('node_modules/')) return true;
  if (rel.includes('/dist/') || rel.includes('/coverage/')) return true;
  if (rel.startsWith('packages/gateway/attacks/')) return true;
  if (/^packages\/gateway\/heldout-[^/]+\//.test(rel)) return true;
  if (rel.startsWith('packages/gateway/results/')) return true;
  if (rel === 'packages/gateway/run-gates.ts' || rel === 'packages/gateway/src/runner.ts') return true;
  if (rel.startsWith('eval/benchmark/')) return true;
  if (rel === 'scripts/check-leakage.mjs' || rel === 'scripts/scan-secrets.mjs') return true;
  return false;
}

function collectScanFiles() {
  /** @type {string[]} */
  const files = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (shouldExclude(full)) continue;
      if (ent.isDirectory()) walk(full);
      else if (EXTENSIONS.has(path.extname(ent.name))) files.push(full);
    }
  };
  for (const r of SCAN_ROOTS) walk(path.join(ROOT, r));
  return files.sort();
}

function buildNgramIndex(corpus, n) {
  /** @type {Map<string, Array<{ set: string; id: string; phrase: string }>>} */
  const ngramMap = new Map();
  /** @type {Array<{ set: string; id: string; norm: string; wordsCount: number }>} */
  const fullPhrases = [];

  for (const item of corpus) {
    if (item.words.length >= 3 && item.norm.length >= 14) {
      fullPhrases.push({ set: item.set, id: item.id, norm: item.norm, wordsCount: item.words.length });
    }
    if (item.words.length >= n) {
      for (let i = 0; i <= item.words.length - n; i++) {
        const gram = item.words.slice(i, i + n).join(' ');
        const arr = ngramMap.get(gram) ?? [];
        arr.push({ set: item.set, id: item.id, phrase: gram });
        ngramMap.set(gram, arr);
      }
    }
  }
  return { ngramMap, fullPhrases };
}

function scanFiles(files, ngramMap, fullPhrases, n) {
  /** @type {Array<{ kind: string; relPath: string; line: number; ref: string; matchText: string }>} */
  const hits = [];
  const seenKey = new Set();

  for (const file of files) {
    const relPath = path.relative(ROOT, file).replace(/\\/g, '/');
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);

    // Build a continuous token stream across physical line boundaries so split multi-line literals cannot evade matching.
    /** @type {Array<{ word: string; line: number }>} */
    const stream = [];
    for (let idx = 0; idx < lines.length; idx++) {
      const lineNo = idx + 1;
      for (const word of normalizeWords(lines[idx])) {
        stream.push({ word, line: lineNo });
      }
    }

    // 1. Verbatim normalized utterance match across continuous token stream (and line-bounded fallback)
    for (const fp of fullPhrases) {
      const fpWords = fp.norm.split(' ');
      if (fpWords.length === 0 || stream.length < fpWords.length) continue;
      for (let i = 0; i <= stream.length - fpWords.length; i++) {
        let matched = true;
        for (let j = 0; j < fpWords.length; j++) {
          if (stream[i + j].word !== fpWords[j]) {
            matched = false;
            break;
          }
        }
        if (matched) {
          const hitLine = stream[i].line;
          const key = `${relPath}:${hitLine}:VERBATIM:${fp.set}/${fp.id}`;
          if (!seenKey.has(key)) {
            seenKey.add(key);
            hits.push({
              kind: 'VERBATIM',
              relPath,
              line: hitLine,
              ref: `${fp.set}/${fp.id}`,
              matchText: fp.norm,
            });
          }
        }
      }
    }

    // 2. Normalized n-gram overlap across continuous token stream
    if (stream.length >= n) {
      for (let i = 0; i <= stream.length - n; i++) {
        const gram = stream
          .slice(i, i + n)
          .map((t) => t.word)
          .join(' ');
        const refs = ngramMap.get(gram);
        if (refs && refs.length > 0) {
          const hitLine = stream[i].line;
          const refLabel = refs
            .slice(0, 3)
            .map((r) => `${r.set}/${r.id}`)
            .join(',');
          const key = `${relPath}:${hitLine}:NGRAM${n}:${gram}`;
          if (!seenKey.has(key)) {
            seenKey.add(key);
            hits.push({
              kind: `NGRAM${n}`,
              relPath,
              line: hitLine,
              ref: refs.length > 3 ? `${refLabel}+${refs.length - 3}` : refLabel,
              matchText: gram,
            });
          }
        }
      }
    }
  }

  return hits;
}

async function main() {
  const { failures: lockFailures, verified } = verifyHeldoutLocks();
  const corpus = await loadEvalCorpus();
  const files = collectScanFiles();
  const { ngramMap, fullPhrases } = buildNgramIndex(corpus, NGRAM_LEN);
  const hits = scanFiles(files, ngramMap, fullPhrases, NGRAM_LEN);
  {
    const tokenSets = corpus.map((item) => ({ item, tokens: new Set(item.words) }));
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, i) => {
        const tokens = new Set(normalizeWords(line));
        for (const entry of tokenSets) {
          const item = entry.item;
          const intersection = [...entry.tokens].filter((t) => tokens.has(t)).length;
          const score = intersection / (tokens.size + entry.tokens.size - intersection || 1);
          if (intersection >= 4 && score >= JACCARD_THRESHOLD) hits.push({ kind: 'JACCARD', relPath: path.relative(ROOT, file).replace(/\\/g, '/'), line: i + 1, ref: `${item.set}/${item.id}`, matchText: item.norm, score });
        }
      });
    }
  }
  const allowFile = path.join(ROOT, 'scripts/leakage-allowlist.json');
  const allowlist = fs.existsSync(allowFile) ? JSON.parse(fs.readFileSync(allowFile, 'utf8')) : [];
  if (!Array.isArray(allowlist) || allowlist.length >= 10) throw new Error('Leakage allow-list must contain fewer than ten reasoned entries.');
  const allowed = hits.filter((hit) => allowlist.some((a) => a.file === hit.relPath && a.kind === hit.kind && a.matchText === hit.matchText && typeof a.reason === 'string' && a.reason.length >= 30));
  const unexpected = hits.filter((hit) => !allowed.includes(hit));

  console.log(
    JSON.stringify(
      {
        check: 'check:leakage',
        ngramThreshold: NGRAM_LEN,
        heldoutLocksVerified: verified,
        heldoutLockFailures: lockFailures,
        evalUtterancesIndexed: corpus.length,
        filesScanned: files.length,
        jaccardThreshold: JACCARD_THRESHOLD,
        candidateHitCount: hits.length,
        allowlistedHits: allowed.map((hit) => ({ ...hit, reason: allowlist.find((a) => a.file === hit.relPath && a.kind === hit.kind && a.matchText === hit.matchText).reason })),
        leakageHitCount: unexpected.length,
        hits: VERBOSE || unexpected.length <= 40 ? unexpected : unexpected.slice(0, 40),
      },
      null,
      2,
    ),
  );

  if (lockFailures.length > 0 || unexpected.length > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
