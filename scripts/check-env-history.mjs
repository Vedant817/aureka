import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
// Never use the secret as a command argument, search term, exception message or output.
if (execFileSync('git', ['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim() !== 'false') {
  console.log(JSON.stringify({ envAbsentEveryCommit: null, status: 'BLOCKED_INCOMPLETE_HISTORY' }));
  process.exit(2);
}
const commits = execFileSync('git', ['rev-list', '--all'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
let envTrackedEver = false;
for (const commit of commits) {
  const files = execFileSync('git', ['ls-tree', '-r', '--name-only', '-z', commit], { encoding: 'utf8' }).split('\0');
  if (files.some((f) => /(?:^|\/)\.env$/.test(f))) envTrackedEver = true;
}
const trackedNow = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').some((f) => /(?:^|\/)\.env$/.test(f));
const result = { envExistsLocally: fs.existsSync('.env'), envUntrackedNow: !trackedNow, envAbsentEveryCommit: !envTrackedEver, secretValuesPrinted: false, method: 'Enumerated file names in every reachable commit; no secret value searched or passed to git.' };
fs.mkdirSync('docs/evidence', { recursive: true }); fs.writeFileSync('docs/evidence/followup3-env-history.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
if (trackedNow || envTrackedEver) process.exitCode = 1;
