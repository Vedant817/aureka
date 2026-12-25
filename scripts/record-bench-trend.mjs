/**
 * Append one nightly/local benchmark trend record to
 * docs/evidence/benchmark-trend.jsonl (25 Dec 2026).
 *
 *   node scripts/record-bench-trend.mjs [--source ci|local]
 *     [--bench bench-output.jsonl] [--loadmulti load-multi.json]
 *     [--soak soak-nightly.json]
 *
 * Missing inputs become null fields (partial records are still honest
 * trend points). The nightly CI job runs this and commits the trend file
 * back to main; locally it just appends.
 */
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const args = {};
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (!a.startsWith('--')) continue;
  const body = a.slice(2);
  const eq = body.indexOf('=');
  if (eq >= 0) args[body.slice(0, eq)] = body.slice(eq + 1);
  else if (argv[i + 1] && !argv[i + 1].startsWith('--')) { args[body] = argv[i + 1]; i += 1; }
  else args[body] = true;
}
const TREND_PATH = path.resolve('docs/evidence/benchmark-trend.jsonl');

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function benchSection(file) {
  if (!file || !fs.existsSync(file)) return null;
  const byName = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.startsWith('{')) continue;
    try {
      const j = JSON.parse(line);
      if (j && typeof j.rps === 'number') byName.set(j.name, j);
    } catch { /* skip non-JSON lines */ }
  }
  const find = (prefix) => [...byName.values()].find((j) => String(j.name).startsWith(prefix)) ?? null;
  const health = find('GET /api/health');
  const kb = find('GET /api/kb/chunks');
  const turns = find('POST /api/call/:id/utterance');
  if (!health && !kb && !turns) return null;
  return {
    healthRps: health?.rps ?? null,
    kbGzipRps: kb?.rps ?? null,
    turnRps: turns?.rps ?? null,
    turnP95Ms: turns?.p95Ms ?? null,
  };
}

function loadMultiSection(file) {
  if (!file || !fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8');
  const start = raw.indexOf('{');
  if (start < 0) return null;
  try {
    const j = JSON.parse(raw.slice(start));
    return {
      requestsPerSec: j.requestsPerSec ?? null,
      completedTurns: j.completedTurns ?? null,
      errors: j.errors ?? null,
      p50Ms: j.latencyMs?.p50 ?? null,
      p95Ms: j.latencyMs?.p95 ?? null,
    };
  } catch {
    return null;
  }
}

function soakSection(file) {
  const j = file ? readJson(file) : null;
  if (!j) return null;
  return {
    calls: j.calls ?? null,
    valid: j.valid ?? null,
    rssEndMB: j.memory?.rssEndMB ?? null,
    growthMB: j.memory ? j.memory.rssEndMB - j.memory.rssStartMB : null,
    auditEntries: j.auditChain?.entries ?? null,
  };
}

const record = {
  ts: new Date().toISOString(),
  source: typeof args.source === 'string' ? args.source : 'local',
  bench: benchSection(typeof args.bench === 'string' ? args.bench : null),
  loadMulti: loadMultiSection(typeof args.loadmulti === 'string' ? args.loadmulti : null),
  soak: soakSection(typeof args.soak === 'string' ? args.soak : null),
};

fs.mkdirSync(path.dirname(TREND_PATH), { recursive: true });
fs.appendFileSync(TREND_PATH, JSON.stringify(record) + '\n');
console.log('TREND APPENDED', JSON.stringify(record));
