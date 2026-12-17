#!/usr/bin/env node
/**
 * Wilson 95% intervals from existing benchmark JSON. No provider calls.
 * Writes docs/prototype/PER-LANGUAGE-ACCURACY.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function wilson(k, n, z = 1.96) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || n <= 0 || k < 0 || k > n) return null;
  const p = k / n;
  const z2 = z * z;
  const den = 1 + z2 / n;
  const centre = p + z2 / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n);
  const round = (x) => Math.round(x * 10) / 10;
  return {
    k,
    n,
    pct: round(100 * p),
    lowPct: round(100 * Math.max(0, (centre - margin) / den)),
    highPct: round(100 * Math.min(1, (centre + margin) / den)),
  };
}

function readJson(rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

function fromSentences(rel, binaryName) {
  const doc = readJson(rel);
  if (!doc) return [];
  const rows = [];
  const results = Array.isArray(doc.results) ? doc.results : [];
  const byLang = new Map();
  for (const row of results) {
    if (typeof row.lang !== 'string' || typeof row.tokenF1 !== 'number') continue;
    const bucket = byLang.get(row.lang) ?? { n: 0, exact: 0, f1Sum: 0 };
    bucket.n += 1;
    bucket.f1Sum += row.tokenF1;
    if (row.tokenF1 === 1) bucket.exact += 1;
    byLang.set(row.lang, bucket);
  }
  for (const [lang, bucket] of byLang) {
    rows.push({
      source: rel,
      lang,
      kind: binaryName,
      wilson: wilson(bucket.exact, bucket.n),
      meanF1: Math.round((bucket.f1Sum / bucket.n) * 1000) / 1000,
      note: doc.note ?? '',
    });
  }
  return rows;
}

function fromGroups(rel, section) {
  const doc = readJson(rel);
  const groups = doc?.[section]?.byGroup;
  if (!Array.isArray(groups)) return [];
  return groups.map((group) => ({
    source: rel,
    lang: String(group.group),
    kind: `${section} intentCorrect/n`,
    wilson: wilson(group.intentCorrect, group.n),
    meanF1: null,
    note: doc[section]?.suiteClassification ?? doc.honestyNote ?? '',
  }));
}

function fromDegradedSample(rel) {
  const doc = readJson(rel);
  if (!doc) return [];
  const rows = [];
  for (const [key, lang] of [['enDegraded', 'en'], ['hiDegraded', 'hi']]) {
    const row = doc[key];
    if (!row || typeof row.f1 !== 'number') continue;
    const exact = row.f1 === 1 ? 1 : 0;
    rows.push({
      source: rel,
      lang,
      kind: 'f1===1 on degraded 8 kHz sample',
      wilson: wilson(exact, 1),
      meanF1: row.f1,
      note: 'n=1 smoke; not a language accuracy claim',
    });
  }
  return rows;
}

const EXPECTED = ['en', 'hi', 'hinglish', 'ta', 'mr', 'bn', 'gu', 'pa', 'te', 'kn', 'ml', 'or', 'as', 'ur'];
const rows = [
  ...fromGroups('eval/benchmark/results/eval-latest.json', 'lexiconSmokeSuite'),
  ...fromGroups('eval/benchmark/results/eval-latest.json', 'independentUnseenSplit'),
  ...fromSentences('docs/evidence/prototype/live-voice-benchmark-2026-12-14.json', 'tokenF1===1 on TTS→ASR sentences'),
  ...fromSentences('docs/evidence/prototype/live-voice-benchmark-bngupa-2026-12-14.json', 'tokenF1===1 on TTS→ASR sentences'),
  ...fromSentences('docs/evidence/prototype/live-voice-benchmark-gu-forced-2026-12-14.json', 'tokenF1===1 on TTS→ASR sentences'),
  ...fromSentences('docs/evidence/prototype/live-voice-benchmark-pa-forced-2026-12-14.json', 'tokenF1===1 on TTS→ASR sentences'),
  ...fromSentences('docs/evidence/prototype/audio-benchmark-2026-12-11.json', 'tokenF1===1 on n=1 smoke sentences'),
  ...fromDegradedSample('docs/evidence/prototype/asr-degraded-sample-2026-12-12.json'),
];

const seen = new Set(rows.map((row) => row.lang));
const missing = EXPECTED.filter((lang) => !seen.has(lang));

function cell(row) {
  const w = row.wilson;
  const kind = row.kind.replace(' intentCorrect/n', '');
  if (!w) return `| ${row.lang} | ${kind} | n/a | | | | \`${row.source}\` |`;
  const mean = row.meanF1 === null ? '—' : String(row.meanF1);
  return `| ${row.lang} | ${kind} | ${w.k}/${w.n} | ${w.pct} | ${w.lowPct}–${w.highPct} | ${mean} | \`${row.source}\` |`;
}

const lines = [
  '# Per-language accuracy (Wilson 95%)',
  '',
  'Computed 17 Dec 2026 by `scripts/per-language-wilson.mjs` from files already in the repo. **No new live calls.**',
  '',
  '## Labels — read before the table',
  '',
  '- These are **not human-speaker** results and **not** official-recording WER.',
  '- TTS→ASR rows are synthetic template audio scored as token F1. The Wilson interval is on a **derived binary**: a sentence counts as a success only when `tokenF1 === 1`. Mean F1 is reported beside it and is **not** a Wilson interval.',
  '- `eval-latest.json` rows are offline lexicon / unseen-split intent smoke. The file itself says accuracy claims are not allowed (`SMOKE_TEST_ONLY` / `INDEPENDENT_UNSEEN_SPLIT`).',
  '- Native-speaker review is still required before any language is called accepted.',
  '- A 300 ms barge-in target and any vendor latency sheet are not in this table.',
  '',
  '## Intervals',
  '',
  'The first `eval-latest.json` block is the lexicon smoke suite (in-sample, accuracy claim not allowed). The `independentUnseenSplit` rows are a separate, lower result from the same file. Do not average them together.',
  '',
  '| Language or group | What was counted | Successes / n | Point % | Wilson 95% | Mean token F1 (not a CI) | Source |',
  '|---|---|---:|---:|---:|---:|---|',
  ...rows.filter((row) => row.wilson).map(cell),
  '',
  '## Missing from these files',
  '',
  missing.length ? missing.map((lang) => `- \`${lang}\`: no scored rows in the files this script reads.`).join('\n') : '- None of the expected codes were absent.',
  '',
  'Languages with only a smoke n (especially n=1 or n=2) have intervals too wide to support a product claim. Do not quote a point estimate without n and the interval.',
  '',
];

const out = path.join(root, 'docs/prototype/PER-LANGUAGE-ACCURACY.md');
fs.writeFileSync(out, lines.join('\n'));
console.log(JSON.stringify({ wrote: out, rows: rows.length, missing }, null, 2));
