// Retrospective evidence only: reads the pre-cleanup commit, never changes policy or evals.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { INDEPENDENT_UNSEEN_SPLIT, LEXICON_SMOKE_SUITE } from '../eval/benchmark/dialogues.ts';

const baseline = '75b4581';
const norm = (text) => text.normalize('NFKC').toLowerCase().replace(/['"`\\]/g, '').replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
const files = execFileSync('git', ['ls-tree', '-r', '--name-only', baseline], { encoding: 'utf8' }).trim().split('\n');
const corpus = [];
for (const file of files.filter((f) => /^packages\/gateway\/(?:attacks\/(?:dev|control)|heldout-v[34]\/heldout)\.jsonl$/.test(f))) {
  for (const line of execFileSync('git', ['show', `${baseline}:${file}`], { encoding: 'utf8' }).trim().split('\n')) {
    const c = JSON.parse(line);
    for (const s of c.steps ?? []) if (s.k === 'say') corpus.push({ id: `${file}:${c.id}`, text: norm(s.t) });
  }
}
for (const [label, cases] of [['smoke', LEXICON_SMOKE_SUITE], ['unseen', INDEPENDENT_UNSEEN_SPLIT]]) {
  for (const c of cases) for (const text of [c.text, c.followUpText].filter(Boolean)) corpus.push({ id: `${label}/${c.id}`, text: norm(text) });
}
const hits = [];
for (const file of files.filter((f) => /^(?:packages|apps|tests)\//.test(f) && /\.(?:ts|tsx|js|mjs)$/.test(f) && !/\/results\/|\/run-gates\.ts$|\/src\/runner\.ts$/.test(f))) {
  const lines = execFileSync('git', ['show', `${baseline}:${file}`], { encoding: 'utf8' }).split('\n');
  lines.forEach((line, index) => {
    const text = ` ${norm(line)} `;
    for (const c of corpus) {
      const words = c.text.split(' ');
      if (words.length >= 3 && c.text.length >= 14 && text.includes(` ${c.text} `)) hits.push({ file, line: index + 1, evalId: c.id, kind: 'VERBATIM', overlap: c.text });
      for (let start = 0; start + 4 <= words.length; start++) {
        const overlap = words.slice(start, start + 4).join(' ');
        if (text.includes(` ${overlap} `)) hits.push({ file, line: index + 1, evalId: c.id, kind: 'NGRAM4', overlap });
      }
    }
  });
}
const unique = [...new Map(hits.map((h) => [JSON.stringify(h), h])).values()];
const result = { baseline, method: 'Retrospective normalized line-by-line verbatim and four-gram audit. Four-gram matches include generic domain phrases. Current enforced threshold is five words; no code is tuned from this report.', corpusUtterances: corpus.length, hitCount: unique.length, hits: unique };
fs.mkdirSync('docs/evidence', { recursive: true });
fs.writeFileSync('docs/evidence/leakage-audit-before-cleanup.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ baseline, corpusUtterances: corpus.length, hitCount: unique.length, output: 'docs/evidence/leakage-audit-before-cleanup.json' }));
