import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UsageLedger } from '../src/quotaClient.ts';
import { elevenProofPath } from '../src/elevenAccount.ts';
import { quotaFetch, serviceLimits, writableDbPath, writableDirPath } from '../src/quotaClient.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

test('Persistent reservations enforce cap, concurrency and a terminal quota circuit without retry', () => {
  const ledger = new UsageLedger(':memory:');
  try {
    ledger.reserve('fixture', 10, 20, 2);
    assert.throws(() => ledger.reserve('fixture', 10, 20, 2), /BLOCKED_CONCURRENCY/);
    ledger.finish('fixture');
    ledger.reserve('fixture', 10, 20, 2);
    ledger.finish('fixture', true, 120);
    assert.throws(() => ledger.reserve('fixture', 0, 20, 3), /BLOCKED_QUOTA/);
    const row = ledger.summary()[0];
    assert.equal(row.calls, 2);
    assert.equal(row.blocked, 1);
    assert.ok(Number(row.retry_after) > Date.now());
    ledger.reserve('cap', 5, 5, 1); ledger.finish('cap');
    assert.throws(() => ledger.reserve('cap', 1, 5, 2), /BLOCKED_CAP/);
  } finally { ledger.close(); }
});

test('Service ceilings reject paid-only adapters and invalid budgets; rate guard never sleeps or retries', () => {
  assert.throws(() => serviceLimits('anthropic'), /BLOCKED_BILLING/);
  assert.throws(() => serviceLimits('openai_compatible'), /BLOCKED_BILLING/);
  const previous = process.env.ELEVENLABS_CREDIT_BUDGET;
  const previousCalls = process.env.ELEVENLABS_CALL_BUDGET;
  try {
    delete process.env.ELEVENLABS_CREDIT_BUDGET;
    assert.equal(serviceLimits('elevenlabs').cap, 2000);
    process.env.ELEVENLABS_CREDIT_BUDGET = '8500';
    assert.equal(serviceLimits('elevenlabs').cap, 8500);
    process.env.ELEVENLABS_CREDIT_BUDGET = '40001';
    assert.throws(() => serviceLimits('elevenlabs'), /BLOCKED_CONFIG/);
    delete process.env.ELEVENLABS_CREDIT_BUDGET;
    process.env.ELEVENLABS_CALL_BUDGET = '600';
    assert.equal(serviceLimits('elevenlabs').calls, 600);
    process.env.ELEVENLABS_CALL_BUDGET = '601';
    assert.throws(() => serviceLimits('elevenlabs'), /BLOCKED_CONFIG/);
  } finally {
    if (previous === undefined) delete process.env.ELEVENLABS_CREDIT_BUDGET; else process.env.ELEVENLABS_CREDIT_BUDGET = previous;
    if (previousCalls === undefined) delete process.env.ELEVENLABS_CALL_BUDGET; else process.env.ELEVENLABS_CALL_BUDGET = previousCalls;
  }
  const ledger = new UsageLedger(':memory:');
  try { ledger.reserve('rate', 1, 3, 3); ledger.finish('rate'); assert.throws(() => ledger.reserve('rate', 1, 3, 3, 0, 1000), /BLOCKED_RATE/); } finally { ledger.close(); }
});

test('AUREKA_NO_BUDGET lifts call/unit caps while keeping pacing and ledger recording', () => {
  const prevNoBudget = process.env.AUREKA_NO_BUDGET;
  const prevCredit = process.env.ELEVENLABS_CREDIT_BUDGET;
  try {
    delete process.env.ELEVENLABS_CREDIT_BUDGET;
    process.env.AUREKA_NO_BUDGET = 'true';
    const limits = serviceLimits('elevenlabs');
    assert.equal(limits.cap, Number.MAX_SAFE_INTEGER);
    assert.equal(limits.calls, Number.MAX_SAFE_INTEGER);
    assert.equal(limits.interval, 1000);
    const ledger = new UsageLedger(':memory:');
    try {
      for (let i = 0; i < 12; i++) {
        ledger.reserve('elevenlabs', 100, limits.cap, limits.calls);
        ledger.finish('elevenlabs');
      }
      assert.equal(ledger.summary()[0].calls, 12);
    } finally { ledger.close(); }
    process.env.AUREKA_NO_BUDGET = 'false';
    delete process.env.ELEVENLABS_CREDIT_BUDGET;
    assert.equal(serviceLimits('elevenlabs').cap, 2000);
  } finally {
    if (prevNoBudget === undefined) delete process.env.AUREKA_NO_BUDGET; else process.env.AUREKA_NO_BUDGET = prevNoBudget;
    if (prevCredit === undefined) delete process.env.ELEVENLABS_CREDIT_BUDGET; else process.env.ELEVENLABS_CREDIT_BUDGET = prevCredit;
  }
});

test('A completed response retains its concurrency reservation until body completion (FIXTURE)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-body-'));
  const old = { db: process.env.AUREKA_USAGE_DB, verified: process.env.AUREKA_VERIFIED_FREE_SERVICES, fetch: globalThis.fetch };
  process.env.AUREKA_USAGE_DB = path.join(dir, 'usage.db'); process.env.AUREKA_VERIFIED_FREE_SERVICES = 'fixture';
  let finish!: () => void;
  globalThis.fetch = async () => new Response(new ReadableStream({ start(controller) { finish = () => { controller.enqueue(new Uint8Array([1])); controller.close(); }; } }));
  try {
    const first = quotaFetch('fixture', 'https://fixture.invalid', {});
    await new Promise((resolve) => setImmediate(resolve));
    await assert.rejects(quotaFetch('fixture', 'https://fixture.invalid', {}), /BLOCKED_CONCURRENCY/);
    finish(); await first;
    const ledger = new UsageLedger(process.env.AUREKA_USAGE_DB);
    try { assert.equal(ledger.summary()[0].active, 0); } finally { ledger.close(); }
  } finally {
    globalThis.fetch = old.fetch;
    for (const [name, value] of [['AUREKA_USAGE_DB', old.db], ['AUREKA_VERIFIED_FREE_SERVICES', old.verified]]) { if (value === undefined) delete process.env[name!]; else process.env[name!] = value; }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Dead-owner recovery releases only concurrency and preserves consumed calls and units', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-owner-'));
  const file = path.join(dir, 'usage.db');
  try {
    const moduleUrl = new URL('../src/quotaClient.ts', import.meta.url).href;
    const child = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', `import { UsageLedger } from ${JSON.stringify(moduleUrl)}; const ledger = new UsageLedger(${JSON.stringify(file)}); ledger.reserve('crash', 2, 6, 3); ledger.close();`]);
    assert.equal(child.status, 0, child.stderr.toString());
    const ledger = new UsageLedger(file);
    try { ledger.reserve('crash', 2, 6, 3); assert.equal(ledger.summary()[0].calls, 2); assert.equal(ledger.summary()[0].units, 4); ledger.finish('crash'); } finally { ledger.close(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('HTTP 429 trips once, persists BLOCKED_QUOTA across calls and records backoff without a retry loop (FIXTURE)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-quota-'));
  const previous = { db: process.env.AUREKA_USAGE_DB, verified: process.env.AUREKA_VERIFIED_FREE_SERVICES, fetch: globalThis.fetch };
  process.env.AUREKA_USAGE_DB = path.join(dir, 'usage.db');
  process.env.AUREKA_VERIFIED_FREE_SERVICES = 'fixture';
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('{}', { status: 429, headers: { 'retry-after': '120' } }); };
  try {
    for (let i = 0; i < 3; i++) await assert.rejects(quotaFetch('fixture', 'https://fixture.invalid', {}), /BLOCKED_QUOTA/);
    assert.equal(calls, 1);
    const ledger = new UsageLedger(process.env.AUREKA_USAGE_DB);
    try { assert.equal(ledger.summary()[0].blocked, 1); } finally { ledger.close(); }
  } finally {
    globalThis.fetch = previous.fetch;
    if (previous.db === undefined) delete process.env.AUREKA_USAGE_DB; else process.env.AUREKA_USAGE_DB = previous.db;
    if (previous.verified === undefined) delete process.env.AUREKA_VERIFIED_FREE_SERVICES; else process.env.AUREKA_VERIFIED_FREE_SERVICES = previous.verified;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writableDbPath, writableDirPath and elevenProofPath fall back to tmpdir on EROFS', () => {
  const originalMkdir = fs.mkdirSync;
  const targetFile = path.resolve(os.tmpdir(), 'ro-root-sentinel', 'elevenlabs-account.json');
  const targetDir = path.resolve(os.tmpdir(), 'ro-root-sentinel', 'tts-cache');
  const tmpFallback = path.join(os.tmpdir(), 'aureka');
  fs.mkdirSync = ((p: fs.PathLike, opts?: fs.MakeDirectoryOptions) => {
    if (String(p).includes('ro-root-sentinel')) {
      const err = new Error('EROFS: read-only file system') as NodeJS.ErrnoException;
      err.code = 'EROFS';
      throw err;
    }
    return originalMkdir(p, opts);
  }) as typeof fs.mkdirSync;
  try {
    assert.equal(writableDbPath(targetFile), path.join(tmpFallback, 'elevenlabs-account.json'));
    assert.equal(writableDirPath(targetDir), path.join(tmpFallback, 'tts-cache'));
    assert.equal(path.basename(elevenProofPath()), 'elevenlabs-account.json');
  } finally {
    fs.mkdirSync = originalMkdir;
  }
});
