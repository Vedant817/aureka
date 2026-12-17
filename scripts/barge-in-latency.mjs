#!/usr/bin/env node
/**
 * Barge-in stop-latency harness (I01).
 * Does not call speech providers, does not read API keys, and does not spend quota.
 *
 *   node scripts/barge-in-latency.mjs --self-test
 *   node scripts/barge-in-latency.mjs --fixture=path/to/timings.json
 *
 * Fixture shape: { "samples": [120, 180, 240] } or a bare number array.
 * Samples are stop-latency milliseconds already measured by a client. This
 * script only summarises them. 300 ms is a target, not a result of this file.
 */
import fs from 'node:fs';

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function summarise(samples) {
  const clean = samples.filter((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0);
  const sorted = [...clean].sort((a, b) => a - b);
  return {
    n: sorted.length,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    min: sorted[0] ?? null,
    max: sorted[sorted.length - 1] ?? null,
  };
}

const args = process.argv.slice(2);
if (args.includes('--self-test')) {
  const stats = summarise([120, 180, 240, 300, 900]);
  if (stats.n !== 5 || stats.p50 !== 240 || stats.min !== 120 || stats.max !== 900) {
    console.error(JSON.stringify({ status: 'SELF_TEST_FAILED', stats }));
    process.exit(1);
  }
  console.log(JSON.stringify({
    status: 'SELF_TEST_OK',
    note: 'Synthetic timestamps only. Not a speech measurement. No provider call.',
    liveCalls: 0,
    stats,
  }));
  process.exit(0);
}

const fixtureArg = args.find((arg) => arg.startsWith('--fixture='));
if (!fixtureArg) {
  console.log(JSON.stringify({
    status: 'BLOCKED',
    reason: 'No local timing fixture. Live 8 kHz barge-in measurement needs a device recording and is not run here.',
    needs: ['--fixture=<json of stopLatencyMs samples>', 'or --self-test for the percentile math'],
    liveCalls: 0,
    providerCalls: 0,
    targetNotMeasurementMs: 300,
  }));
  process.exit(args.includes('--require-live') ? 2 : 0);
}

const file = fixtureArg.slice('--fixture='.length);
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const samples = Array.isArray(raw) ? raw : raw.samples;
if (!Array.isArray(samples)) {
  console.error(JSON.stringify({ status: 'INVALID_FIXTURE', file }));
  process.exit(1);
}
console.log(JSON.stringify({
  status: 'FIXTURE_SUMMARY',
  file,
  note: 'Summarised local stop-latency samples. Not a new provider measurement.',
  liveCalls: 0,
  stats: summarise(samples),
}));
