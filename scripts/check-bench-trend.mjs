/**
 * Benchmark trend slope guard (25 Dec 2026): reads
 * docs/evidence/benchmark-trend.jsonl and fails (exit 1) if the latest
 * soak record's RSS growth-per-1k-calls regresses grossly vs history.
 * Cross-machine variance is large (CI runner vs local), so the bound is
 * deliberately loose: latest growth/1k must not exceed
 * max(1.5x previous max, previous median + 25MB/1k). Bench/load-multi
 * figures are printed for eyeballing but only RSS slope gates.
 *
 *   node scripts/check-bench-trend.mjs [--file path]
 */
import fs from 'node:fs';

const argv = process.argv.slice(2);
let file = 'docs/evidence/benchmark-trend.jsonl';
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i].startsWith('--file=')) file = argv[i].slice('--file='.length);
  else if (argv[i] === '--file' && argv[i + 1]) { file = argv[i + 1]; i += 1; }
}

const lines = fs.existsSync(file)
  ? fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim().length > 0)
  : [];
const records = [];
for (const line of lines) {
  try { records.push(JSON.parse(line)); } catch { /* skip torn lines */ }
}
const soakRecords = records.filter((r) => r.soak && typeof r.soak.growthMB === 'number' && typeof r.soak.calls === 'number' && r.soak.calls > 0);

console.log(`trend records=${records.length} soak records=${soakRecords.length}`);
for (const r of records) {
  console.log(JSON.stringify({
    ts: r.ts, source: r.source,
    bench: r.bench ? { healthRps: r.bench.healthRps, turnRps: r.bench.turnRps } : null,
    loadMultiRps: r.loadMulti?.requestsPerSec ?? null,
    soak: r.soak ? { calls: r.soak.calls, growthMB: r.soak.growthMB, per1k: Number((r.soak.growthMB / (r.soak.calls / 1000)).toFixed(1)) } : null,
  }));
}

function writeSummary(status, detail) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  const rows = records.slice(-5).map((r) => `| ${r.ts ?? ''} | ${r.source ?? ''} | ${r.bench?.healthRps ?? '—'} | ${r.loadMulti?.requestsPerSec ?? '—'} | ${r.soak ? `${r.soak.calls} calls · ${r.soak.growthMB}MB` : '—'} |`).join('\n');
  const md = `\n## Benchmark trend slope guard — ${status}\n\n${detail}\n\n| ts | source | health RPS | load-multi req/s | soak |\n|---|---|---|---|---|\n${rows}\n`;
  fs.appendFileSync(summaryPath, md);
}

if (soakRecords.length < 2) {
  console.log('SLOPE CHECK SKIP: fewer than 2 soak records (no baseline to regress against)');
  writeSummary('SKIP', 'Fewer than 2 soak records in trend file; baseline building.');
  process.exit(0);
}

const per1k = (r) => r.soak.growthMB / (r.soak.calls / 1000);
const latest = soakRecords[soakRecords.length - 1];
// Same-source history only: CI runner vs local workstation RSS baselines
// differ by ~50% (observed 60 vs 92.5 MB/1k), so cross-machine slope
// comparison false-positives. A source with no history skips, not fails.
const history = soakRecords.slice(0, -1).filter((r) => r.source === latest.source);
if (history.length === 0) {
  console.log(`SLOPE CHECK SKIP: no previous ${latest.source} soak records (baseline building)`);
  writeSummary('SKIP', `No previous ${latest.source} soak records; baseline building. Latest growth/1k=${per1k(latest).toFixed(1)}MB.`);
  process.exit(0);
}
const histPer1k = history.map(per1k).sort((a, b) => a - b);
const median = histPer1k[Math.floor(histPer1k.length / 2)];
const maxPrev = histPer1k[histPer1k.length - 1];
const bound = Math.max(1.5 * maxPrev, median + 25);
const latestPer1k = per1k(latest);

console.log(`latest growth/1k=${latestPer1k.toFixed(1)}MB prevMax=${maxPrev.toFixed(1)} prevMedian=${median.toFixed(1)} bound=${bound.toFixed(1)}`);
if (latestPer1k > bound) {
  console.error(`SLOPE REGRESSION: latest ${latestPer1k.toFixed(1)}MB/1k exceeds bound ${bound.toFixed(1)}MB/1k`);
  writeSummary('REGRESSION', `Latest soak growth ${latestPer1k.toFixed(1)}MB/1k exceeds bound ${bound.toFixed(1)}MB/1k (prev max ${maxPrev.toFixed(1)}, median ${median.toFixed(1)}).`);
  process.exit(1);
}
writeSummary('PASS', `Latest soak growth ${latestPer1k.toFixed(1)}MB/1k within bound ${bound.toFixed(1)}MB/1k (prev max ${maxPrev.toFixed(1)}, median ${median.toFixed(1)}).`);
console.log('SLOPE CHECK PASS');
