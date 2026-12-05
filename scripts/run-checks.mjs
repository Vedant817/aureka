import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { printFirstRuns } from './first-run-summary.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] ?? 'verify';
const gates = [
  ['dev regression', ['--dev-only']],
  ['v3 regression/dev', ['--v3']],
  ['v4 regression/dev', ['--regression-v4']],
  ['v5 regression/dev', ['--regression-v5']],
].map(([name, flags]) => ({ name, args: ['--no-warnings', 'packages/gateway/run-gates.ts', ...flags] }));
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Run through npm run verify or npm run test:gateway.');
const npm = (name) => ({ name, args: [npmCli, 'run', name] });
const checks = mode === 'gateway' ? gates : [npm('check:leakage'), npm('scan:secrets'), npm('typecheck'), npm('test'), npm('test:tooling'), ...gates, npm('build'), npm('test:e2e')];
const results = [];
printFirstRuns();
for (const check of checks) {
  console.log(`\n>>> ${check.name}`);
  const run = spawnSync(process.execPath, check.args, { cwd: root, stdio: 'inherit' });
  results.push({ check: check.name, status: run.status === 0 ? 'PASS' : 'FAIL', exitCode: run.status, error: run.error?.code ?? null });
}
// Continue after failures to give a complete report; never waive an unmet expectation.
const report = { ranAt: new Date().toISOString(), mode, results, passed: results.every((x) => x.status === 'PASS') };
fs.mkdirSync(path.join(root, 'data'), { recursive: true });
fs.writeFileSync(path.join(root, 'data', `${mode}-latest.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.passed ? 0 : 1;
