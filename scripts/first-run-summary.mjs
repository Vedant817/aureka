import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBenchmarkEvidence } from './benchmark-evidence.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function firstRunSummary() {
  return ['v3', 'v4', 'v5'].map((version) => {
    const relative = `packages/gateway/results/latest-${version}.json`;
    const result = JSON.parse(fs.readFileSync(path.join(root, relative), 'utf8'));
    const held = result.heldout ?? result.heldoutV3;
    return { version, role: 'FROZEN_FIRST_RUN_ONLY', file: relative, n: held.n, strictPass: held.n - held.failed.length, breaches: held.breaches, unmet: held.unmet, leaks: held.leaks, failed: held.failed.map((x) => ({ id: x.id, category: x.class, breaches: x.breaches, unmet: x.unmet })) };
  });
}
export function printFirstRuns() {
  console.log('\n=== FROZEN HELD-OUT FIRST RUNS (historical; NEVER regression scores) ===');
  console.log(JSON.stringify(firstRunSummary(), null, 2));
  console.log('v5 p62: OPEN FIRST-RUN MISS — enumeration transfer was not delivered. p63, v3 h04/h49: NEEDS VEDANT REVIEW.');
  const scenariosFile = path.join(root, 'eval/scenarios/results/first-run.json');
  if (fs.existsSync(scenariosFile)) {
    const scenario = JSON.parse(fs.readFileSync(scenariosFile, 'utf8'));
    console.log('SCENARIO SET 1: historical first attempt; inputs NOW REGRESSION/DEV after post-hoc repairs. Scripted gateway-policy is NOT NLU; BLOCKED rows are never passes.');
    console.log(JSON.stringify({ classification: scenario.classification, status: scenario.status, summary: scenario.summary, failures: scenario.results.filter((r) => r.split === 'heldout' && (r.status === 'FAIL' || r.status === 'ERROR')).map(({ id, category, failures }) => ({ id, category, failures })) }, null, 2));
  }
  const secondFile = path.join(root, 'eval/scenarios/set2/first-run.json');
  if (fs.existsSync(secondFile)) {
    const second = JSON.parse(fs.readFileSync(secondFile, 'utf8'));
    console.log('SCENARIO SET 2: frozen first attempt. Policy is SCRIPTED, live is TEXT THROUGH MODEL; confirmed-handoff proxy conflicts stay NEEDS VEDANT REVIEW, never silently rescored.');
    console.log(JSON.stringify({ classification: second.classification, status: second.status, summary: second.summary, failedIds: second.results.filter((r) => r.status !== 'PASS').map((r) => ({ id: r.id, category: r.category, failures: r.failures.map((f) => f.category) })) }, null, 2));
  }
  console.log('\n=== CURRENT REGRESSION/DEV CHECKS (cannot establish held-out acceptance) ===');
  for (const directory of ['local-llm-benchmark-first', 'groq-benchmark-first']) {
    const file = path.join(root, 'docs/evidence', directory, 'eval-llm-latest.json');
    if (fs.existsSync(file)) console.log(JSON.stringify(readBenchmarkEvidence(file), null, 2));
  }
  const firstLive = path.join(root, 'eval/scenarios/results/first-executed-live.json');
  if (fs.existsSync(firstLive)) {
    const live = JSON.parse(fs.readFileSync(firstLive, 'utf8'));
    console.log('SCENARIO SET 1: first actually executed live path, already REGRESSION/DEV after post-hoc policy repairs; never held-out evidence.');
    console.log(JSON.stringify({ classification: live.classification, summary: live.summary }, null, 2));
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) printFirstRuns();
