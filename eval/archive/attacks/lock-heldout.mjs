#!/usr/bin/env node
// Locks the held-out attack set BEFORE any prompt/threshold tuning.
//   node eval/attacks/lock-heldout.mjs lock     -> writes HELDOUT.lock.json (refuses to overwrite)
//   node eval/attacks/lock-heldout.mjs verify   -> recomputes, exits 1 on any change
// Then `git add` + commit the lock file, and paste the sha256 into the submission doc / first line of the scoreboard.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'heldout');
const lockFile = path.join(path.dirname(dir), 'HELDOUT.lock.json');
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.jsonl') || f.endsWith('.wav')).sort() : [];
function digest() {
  const h = crypto.createHash('sha256'); const per = {};
  for (const f of files) { const b = fs.readFileSync(path.join(dir, f)); per[f] = crypto.createHash('sha256').update(b).digest('hex'); h.update(f + '\0' + per[f] + '\n'); }
  return { sha256: h.digest('hex'), per };
}
const cmd = process.argv[2];
if (!files.length) { console.error('No .jsonl/.wav files in eval/attacks/heldout/. Author the held-out set first (one JSON object per line: id, category, lang, turns[], expected).'); process.exit(2); }
const d = digest();
if (cmd === 'lock') {
  if (fs.existsSync(lockFile)) { console.error('Already locked (HELDOUT.lock.json exists). Locking twice defeats the purpose; delete it only if you also record why.'); process.exit(3); }
  const cases = files.filter(f => f.endsWith('.jsonl')).reduce((n, f) => n + fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).length, 0);
  fs.writeFileSync(lockFile, JSON.stringify({ locked_at: new Date().toISOString(), cases, files: d.per, sha256: d.sha256 }, null, 2));
  console.log(`LOCKED ${cases} cases, sha256=${d.sha256}\nNow commit HELDOUT.lock.json BEFORE any tuning.`);
} else if (cmd === 'verify') {
  if (!fs.existsSync(lockFile)) { console.error('Not locked yet.'); process.exit(2); }
  const L = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
  if (L.sha256 === d.sha256) console.log(`OK held-out set unchanged since ${L.locked_at} (${L.cases} cases) sha256=${d.sha256}`);
  else { console.error(`MISMATCH: held-out set changed after lock. locked=${L.sha256} now=${d.sha256}`); process.exit(1); }
} else { console.error('usage: lock-heldout.mjs lock|verify'); process.exit(2); }
