import 'dotenv/config';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { PROJECT_ROOT, readTtsCacheStats, serviceLimits, ttsCacheDir } from '@aureka/voice';

/**
 * Provider efficiency telemetry (20 Dec 2026): per-service ledger spend
 * vs caps, TTS cache effectiveness, and concrete next levers. Reads the
 * local usage ledger + tts-cache stats; spends nothing.
 * Run: npm run usage:efficiency
 */
const dbPath = path.resolve(PROJECT_ROOT, process.env.AUREKA_USAGE_DB ?? 'data/provider-usage.db');
const services = [];
try {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const rows = db.prepare('SELECT service, calls, units, blocked FROM usage_state ORDER BY service').all();
  for (const row of rows) {
    let limits = null;
    try { limits = serviceLimits(row.service); } catch { limits = null; }
    const callsCap = limits?.calls ?? null;
    const hardCalls = limits?.hardCalls ?? null;
    const unitsCap = limits?.cap ?? null;
    const hardUnits = limits?.hardUnits ?? null;
    services.push({
      service: row.service,
      calls: row.calls,
      units: Math.round(row.units * 100) / 100,
      blocked: row.blocked,
      callsCap,
      hardCalls,
      unitsCap,
      hardUnits,
      callsPctOfHard: hardCalls ? Math.round((row.calls / hardCalls) * 1000) / 10 : null,
      unitsPctOfHard: hardUnits ? Math.round((row.units / hardUnits) * 1000) / 10 : null,
    });
  }
  db.close();
} catch (err) {
  services.push({ error: String(err?.message ?? err) });
}

const cacheStats = readTtsCacheStats();
const cacheDir = ttsCacheDir();
let cacheFiles = 0;
let cacheBytes = 0;
try {
  for (const f of fs.readdirSync(cacheDir)) {
    if (f.endsWith('.wav') || f.endsWith('.mp3')) {
      cacheFiles++;
      cacheBytes += fs.statSync(path.join(cacheDir, f)).size;
    }
  }
} catch { /* cache dir may not exist yet */ }
const cacheTotal = cacheStats.hits + cacheStats.misses;
const ttsCache = {
  ...cacheStats,
  hitRate: cacheTotal > 0 ? Math.round((cacheStats.hits / cacheTotal) * 1000) / 10 : null,
  files: cacheFiles,
  bytes: cacheBytes,
  dir: cacheDir,
};

const recommendations = [];
for (const s of services) {
  if (s.callsPctOfHard !== null && s.callsPctOfHard >= 90) {
    recommendations.push(`${s.service} calls at ${s.callsPctOfHard}% of hard cap (${s.calls}/${s.hardCalls}): raise the local call budget explicitly (owner decision) or lean on cache + dual fallback.`);
  }
  if (s.unitsPctOfHard !== null && s.unitsPctOfHard >= 90) {
    recommendations.push(`${s.service} units at ${s.unitsPctOfHard}% of hard cap (${s.units}/${s.hardUnits}): raise the local unit budget explicitly (owner decision) or lean on cache + dual fallback.`);
  }
}
if (cacheTotal >= 20 && ttsCache.hitRate !== null && ttsCache.hitRate < 20) {
  recommendations.push(`TTS cache hit rate ${ttsCache.hitRate}% over ${cacheTotal} events: repeated lines are not recurring — check whether bot phrases vary (amount/date interpolation defeats text cache; consider template-level caching).`);
}
if (cacheStats.corrupt > 0) {
  recommendations.push(`TTS cache corrupt entries evicted: ${cacheStats.corrupt} (disk-full or interrupted writes; safe to ignore unless growing).`);
}

console.log(JSON.stringify({
  generatedFrom: dbPath,
  services,
  ttsCache,
  recommendations,
}, null, 2));
