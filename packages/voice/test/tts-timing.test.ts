import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { ElevenLabsTtsProvider } from '../src/elevenLabs.ts';
import { quotaFetch, UsageLedger } from '../src/quotaClient.ts';

test('Scripted-clock HTTP FIXTURE includes quota reservation work before the first chunk', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-quota-clock-'));
  const original = globalThis.fetch, env = { db: process.env.AUREKA_USAGE_DB, free: process.env.AUREKA_VERIFIED_FREE_SERVICES };
  let time = 0;
  process.env.AUREKA_USAGE_DB = path.join(dir, 'usage.db'); process.env.AUREKA_VERIFIED_FREE_SERVICES = 'elevenlabs';
  const clock = mock.method(performance, 'now', () => time);
  const reserve = mock.method(UsageLedger.prototype, 'reserve', () => { time += 100; });
  globalThis.fetch = async () => { time += 20; return new Response('HTTP_FIXTURE_AUDIO'); };
  try {
    const result = await quotaFetch('elevenlabs', 'https://api.elevenlabs.io/v1/fixture', {}, 1);
    assert.equal(Number(result.headers.get('x-aureka-first-byte-ms')), 120);
    assert.equal(await result.text(), 'HTTP_FIXTURE_AUDIO');
  } finally {
    clock.mock.restore(); reserve.mock.restore(); globalThis.fetch = original;
    for (const [name, value] of [['AUREKA_USAGE_DB', env.db], ['AUREKA_VERIFIED_FREE_SERVICES', env.free]]) {
      if (value === undefined) delete process.env[name!]; else process.env[name!] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('FIXTURE transport preserves all null-body statuses without constructing an invalid response', async () => {
  const original = globalThis.fetch;
  try {
    for (const status of [204, 205, 304]) {
      globalThis.fetch = async () => new Response(null, { status });
      const response = await quotaFetch('fixture', 'http://127.0.0.1:1', {});
      assert.equal(response.status, status); assert.equal(response.body, null);
    }
  } finally { globalThis.fetch = original; }
});

test('TTS timing FIXTURE distinguishes the observed first response chunk, completion and a disk-cache hit', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-first-byte-'));
  const original = globalThis.fetch;
  let finish!: () => void, firstConsumed!: () => void, requests = 0;
  const consumed = new Promise<void>((resolve) => { firstConsumed = resolve; });
  globalThis.fetch = async () => {
    requests++;
    return new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode('FIRST_FIXTURE_BYTES')); finish = () => { controller.enqueue(new TextEncoder().encode('LAST_FIXTURE_BYTES')); controller.close(); }; },
      pull() { firstConsumed(); },
    }), { headers: { 'Content-Type': 'audio/mpeg' } });
  };
  try {
    const provider = new ElevenLabsTtsProvider({ apiKey: randomUUID(), voiceId: 'fixture', baseUrl: 'http://127.0.0.1:1', cacheDir: dir });
    const response = provider.synthesize('Synthetic timing notice.', { lang: 'en-IN' });
    await consumed; await new Promise((resolve) => setTimeout(resolve, 35)); finish();
    const first = await response;
    assert.equal(first.modeLabel, 'FIXTURE'); assert.equal(first.byteSource, 'HTTP_BODY');
    assert.ok(first.firstByteMs! >= 0); assert.ok(first.latencyMs - first.firstByteMs! >= 20);
    const cached = await provider.synthesize('Synthetic timing notice.', { lang: 'en-IN' });
    assert.equal(cached.byteSource, 'DISK_CACHE'); assert.ok(cached.firstByteMs! >= 0); assert.equal(requests, 1);
  } finally { globalThis.fetch = original; fs.rmSync(dir, { recursive: true, force: true }); }
});
