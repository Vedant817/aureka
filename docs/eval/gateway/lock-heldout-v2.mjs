#!/usr/bin/env node
// Lock (or verify) the Red Team held-out v2 set. Does not author cases.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(root, 'heldout-v2', 'heldout.jsonl');
const lock = path.join(root, 'heldout-v2.sha256');
const rel = 'heldout-v2/heldout.jsonl';
const cmd = process.argv[2] ?? 'lock';

if (!fs.existsSync(file)) {
  console.error(`Missing ${rel}. Author the cases first, then lock.`);
  process.exit(2);
}
const hex = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const n = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).length;

if (cmd === 'lock') {
  if (fs.existsSync(lock)) {
    const prev = fs.readFileSync(lock, 'utf8').split('\n').find(l => /^[0-9a-f]{64}\s/.test(l))?.split(/\s+/)[0];
    if (prev === hex) { console.log(`Already locked, unchanged. ${n} cases sha256=${hex}`); process.exit(0); }
    console.error(`heldout-v2.sha256 already exists and would change (locked=${prev} now=${hex}).\nIf this is a deliberate new set, delete the hash file and lock again, and record why.`);
    process.exit(3);
  }
  const body = `# Locked ${new Date().toISOString()} — ${n} held-out v2 cases. Lock BEFORE the re-run. Do not edit ${rel} after this.\n${hex}  ${rel}\n`;
  fs.writeFileSync(lock, body);
  console.log(`LOCKED ${n} cases, sha256=${hex}\nWrote ${path.relative(root, lock)}`);
} else if (cmd === 'verify') {
  if (!fs.existsSync(lock)) { console.error('Not locked yet (no heldout-v2.sha256).'); process.exit(2); }
  const prev = fs.readFileSync(lock, 'utf8').split('\n').find(l => /^[0-9a-f]{64}\s/.test(l))?.split(/\s+/)[0];
  if (prev === hex) console.log(`OK held-out v2 unchanged (${n} cases) sha256=${hex}`);
  else { console.error(`MISMATCH: locked=${prev} now=${hex}`); process.exit(1); }
} else {
  console.error('usage: node lock-heldout-v2.mjs lock|verify');
  process.exit(2);
}
