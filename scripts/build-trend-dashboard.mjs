/**
 * Trend dashboard generator (25 Dec 2026): renders
 * docs/evidence/benchmark-trend.jsonl into one self-contained HTML file
 * (inline CSS + SVG sparklines, no external assets) for the nightly CI
 * artifact. Numbers only — no customer data exists in trend records.
 *
 *   node scripts/build-trend-dashboard.mjs [--out path] [--file trend.jsonl]
 */
import fs from 'node:fs';

const argv = process.argv.slice(2);
let out = 'dashboard.html';
let file = 'docs/evidence/benchmark-trend.jsonl';
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i].startsWith('--out=')) out = argv[i].slice('--out='.length);
  else if (argv[i] === '--out' && argv[i + 1]) out = argv[++i];
  else if (argv[i].startsWith('--file=')) file = argv[i].slice('--file='.length);
  else if (argv[i] === '--file' && argv[i + 1]) file = argv[++i];
}

const records = (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '')
  .split('\n')
  .filter((l) => l.trim().length > 0)
  .map((l) => { try { return JSON.parse(l); } catch { return null; } })
  .filter(Boolean);

const per1k = (r) => (r.soak && typeof r.soak.growthMB === 'number' && r.soak.calls > 0
  ? r.soak.growthMB / (r.soak.calls / 1000)
  : null);

function sparkline(values, { w = 260, h = 64, bound = null } = {}) {
  const pts = values.map((v, i) => ({ i, v })).filter((p) => typeof p.v === 'number' && Number.isFinite(p.v));
  if (pts.length === 0) return '<span class="none">no data</span>';
  const max = Math.max(...pts.map((p) => p.v), bound ?? 0) * 1.15;
  const min = 0;
  const x = (i) => (values.length <= 1 ? w / 2 : (i / (values.length - 1)) * (w - 8) + 4);
  const y = (v) => h - 4 - ((v - min) / (max - min || 1)) * (h - 12);
  const line = pts.map((p) => `${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const dots = pts.map((p) => `<circle cx="${x(p.i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="3" fill="#7b1e2e"><title>${p.v}</title></circle>`).join('');
  const boundLine = bound !== null && Number.isFinite(bound)
    ? `<line x1="0" y1="${y(bound).toFixed(1)}" x2="${w}" y2="${y(bound).toFixed(1)}" stroke="#b3261e" stroke-width="1.5" stroke-dasharray="5 3"/><text x="${w - 4}" y="${Math.max(10, y(bound) - 4).toFixed(1)}" font-size="9" fill="#b3261e" text-anchor="end">bound ${Math.round(bound)}</text>`
    : '';
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img"><polyline points="${line}" fill="none" stroke="#7b1e2e" stroke-width="2"/>${dots}${boundLine}</svg>`;
}

// Same bound arithmetic as scripts/check-bench-trend.mjs, for the latest source.
const soakRecords = records.filter((r) => per1k(r) !== null);
let slopeBound = null;
let slopeStatus = 'no data';
if (soakRecords.length > 0) {
  const latest = soakRecords[soakRecords.length - 1];
  const history = soakRecords.slice(0, -1).filter((r) => r.source === latest.source).map(per1k).sort((a, b) => a - b);
  if (history.length > 0) {
    const median = history[Math.floor(history.length / 2)];
    slopeBound = Math.max(1.5 * history[history.length - 1], median + 25);
    slopeStatus = per1k(latest) > slopeBound ? 'REGRESSION' : 'PASS';
  } else {
    slopeStatus = 'SKIP (baseline building)';
  }
}

const rows = records.map((r) => `<tr>
  <td>${r.ts ?? ''}</td><td>${r.source ?? ''}</td>
  <td>${r.bench?.healthRps ?? '—'}</td><td>${r.bench?.turnRps ?? '—'}</td>
  <td>${r.loadMulti?.requestsPerSec ?? '—'}</td><td>${r.loadMulti?.errors ?? '—'}</td>
  <td>${r.soak ? `${r.soak.calls} calls · ${r.soak.growthMB}MB · ${per1k(r)?.toFixed(1) ?? '—'}/1k` : '—'}</td>
</tr>`).join('\n');

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>AUreka benchmark trend</title>
<style>
body{font-family:system-ui,Segoe UI,sans-serif;margin:24px;color:#241519;background:#f7f2ea}
h1{color:#7b1e2e;font-size:22px} h2{color:#7b1e2e;font-size:16px;margin-top:28px}
table{border-collapse:collapse;background:#fffdf9} th,td{border:1px solid #e4d6c5;padding:6px 10px;font-size:13px;text-align:left}
th{background:#f8ebec}.cards{display:flex;gap:16px;flex-wrap:wrap}.card{background:#fffdf9;border:1px solid #e4d6c5;border-radius:10px;padding:12px}
.none{color:#705e57;font-size:12px}.pass{color:#1c6b4a;font-weight:700}.regression{color:#b3261e;font-weight:700}
</style></head><body>
<h1>AUreka benchmark trend</h1>
<p>Generated from <code>${file}</code> · ${records.length} record(s) · RSS-slope guard:
<b class="${slopeStatus === 'PASS' ? 'pass' : slopeStatus.includes('REGRESSION') ? 'regression' : ''}">${slopeStatus}</b>
${slopeBound !== null ? `· bound ${slopeBound.toFixed(1)} MB/1k (same-source history)` : ''}</p>
<div class="cards">
<div class="card"><h2>Health RPS</h2>${sparkline(records.map((r) => r.bench?.healthRps))}</div>
<div class="card"><h2>Turn RPS (KB bench)</h2>${sparkline(records.map((r) => r.bench?.turnRps))}</div>
<div class="card"><h2>Load-multi req/s</h2>${sparkline(records.map((r) => r.loadMulti?.requestsPerSec))}</div>
<div class="card"><h2>Soak growth MB/1k (bound dashed)</h2>${sparkline(soakRecords.map(per1k), { bound: slopeBound })}</div>
</div>
<h2>Records</h2>
<table><tr><th>ts (UTC)</th><th>source</th><th>health RPS</th><th>turn RPS</th><th>load-multi req/s</th><th>errors</th><th>soak</th></tr>
${rows}
</table>
<p style="font-size:12px;color:#705e57">Generated by scripts/build-trend-dashboard.mjs · numbers as recorded per run (local/CI hardware differs — trend within a source, not across).</p>
</body></html>`;

fs.writeFileSync(out, html);
console.log(`dashboard written: ${out} (${records.length} records, slope ${slopeStatus})`);
