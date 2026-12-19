import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readTtsCacheStats, SarvamTtsProvider, writeTtsCache } from '../src/index.ts';

const FIXTURE_KEY = ['fixture', 'sarvam', 'key'].join('-');
const savedEnv: Record<string, string | undefined> = {};
const dirs: string[] = [];
const servers: http.Server[] = [];

function setEnv(key: string, value: string) {
  if (!(key in savedEnv)) savedEnv[key] = process.env[key];
  process.env[key] = value;
}

function unsetEnv(key: string) {
  if (!(key in savedEnv)) savedEnv[key] = process.env[key];
  delete process.env[key];
}

afterEach(async () => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const key of Object.keys(savedEnv)) delete savedEnv[key];
  while (servers.length) {
    const srv = servers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tinyWavB64(): string {
  const samples = 1600;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  return buf.toString('base64');
}

async function startFixture(opts: { delayMs?: number } = {}) {
  const counts = { rest: 0, stream: 0 };
  const wavB64 = tinyWavB64();
  const mp3 = Buffer.from([0xff, 0xfb, 0x90, 0x00, 1, 2, 3, 4, 5, 6, 7, 8]);
  const server = http.createServer(async (req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => { body += c.toString('utf8'); });
    req.on('end', async () => {
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      if (req.url?.includes('/text-to-speech/stream')) {
        counts.stream++;
        res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
        res.write(mp3.subarray(0, 6));
        res.end(mp3.subarray(6));
      } else {
        counts.rest++;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ audios: [wavB64] }));
      }
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  return { baseUrl: `http://127.0.0.1:${port}`, counts, mp3, wavB64 };
}

function cacheEnv(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-ttscache-'));
  dirs.push(dir);
  setEnv('AUREKA_TTS_CACHE_DIR', dir);
  unsetEnv('AUREKA_TTS_CACHE');
  return dir;
}

describe('Sarvam TTS cache (stress round 2)', () => {
  it('second identical synthesis is served from disk cache (one provider call)', async () => {
    const dir = cacheEnv();
    const { baseUrl, counts, wavB64 } = await startFixture();
    const tts = new SarvamTtsProvider({ apiKey: FIXTURE_KEY, baseUrl, model: 'bulbul:v4-flash' });
    const r1 = await tts.synthesize('Namaste, balance bata dijiye', { lang: 'hi-IN' });
    const r2 = await tts.synthesize('Namaste, balance bata dijiye', { lang: 'hi-IN' });
    assert.equal(counts.rest, 1);
    assert.equal(r1.audioBase64, wavB64);
    assert.equal(r2.audioBase64, wavB64);
    const stats = readTtsCacheStats();
    assert.ok(stats.hits >= 1 && stats.misses >= 1, JSON.stringify(stats));
    assert.ok(fs.readdirSync(dir).some((f) => f.endsWith('.wav')));
  });

  it('cache key separates rate and language (no wrong-clip service)', async () => {
    cacheEnv();
    const { baseUrl, counts } = await startFixture();
    const tts = new SarvamTtsProvider({ apiKey: FIXTURE_KEY, baseUrl, model: 'bulbul:v4-flash' });
    await tts.synthesize('Hello there', { lang: 'en-IN', rate: 0.8 });
    await tts.synthesize('Hello there', { lang: 'en-IN', rate: 1.2 });
    await tts.synthesize('Hello there', { lang: 'hi-IN', rate: 0.8 });
    assert.equal(counts.rest, 3);
    await tts.synthesize('Hello there', { lang: 'en-IN', rate: 0.8 });
    assert.equal(counts.rest, 3, 'repeat of first variant must hit cache');
  });

  it('stampede: concurrent identical syntheses coalesce to one provider call', async () => {
    cacheEnv();
    const { baseUrl, counts } = await startFixture({ delayMs: 120 });
    const tts = new SarvamTtsProvider({ apiKey: FIXTURE_KEY, baseUrl, model: 'bulbul:v4-flash' });
    const results = await Promise.all([
      tts.synthesize('Same line three times', { lang: 'en-IN' }),
      tts.synthesize('Same line three times', { lang: 'en-IN' }),
      tts.synthesize('Same line three times', { lang: 'en-IN' }),
    ]);
    assert.equal(counts.rest, 1);
    assert.ok(results.every((r) => r.audioBase64 === results[0].audioBase64));
  });

  it('corrupt cache entry is evicted and refetched', async () => {
    const dir = cacheEnv();
    const { baseUrl, counts } = await startFixture();
    const tts = new SarvamTtsProvider({ apiKey: FIXTURE_KEY, baseUrl, model: 'bulbul:v4-flash' });
    await tts.synthesize('Cache me kharab file', { lang: 'hi-IN' });
    assert.equal(counts.rest, 1);
    const wavFile = fs.readdirSync(dir).find((f) => f.endsWith('.wav'));
    assert.ok(wavFile, 'expected cached wav file');
    fs.writeFileSync(path.join(dir, wavFile), 'GARBAGE-NOT-AUDIO');
    await tts.synthesize('Cache me kharab file', { lang: 'hi-IN' });
    assert.equal(counts.rest, 2);
    assert.ok(readTtsCacheStats().corrupt >= 1);
  });

  it('AUREKA_TTS_CACHE=0 disables caching entirely', async () => {
    cacheEnv();
    setEnv('AUREKA_TTS_CACHE', '0');
    const { baseUrl, counts } = await startFixture();
    const tts = new SarvamTtsProvider({ apiKey: FIXTURE_KEY, baseUrl, model: 'bulbul:v4-flash' });
    await tts.synthesize('No cache please', { lang: 'en-IN' });
    await tts.synthesize('No cache please', { lang: 'en-IN' });
    assert.equal(counts.rest, 2);
  });

  it('stream synthesis replays cached mp3 with onChunk callbacks', async () => {
    cacheEnv();
    const { baseUrl, counts, mp3 } = await startFixture();
    const tts = new SarvamTtsProvider({ apiKey: FIXTURE_KEY, baseUrl, model: 'bulbul:v4-flash' });
    await tts.synthesizeStream('Stream this line', { lang: 'hi-IN' });
    const replayed: string[] = [];
    const second = await tts.synthesizeStream('Stream this line', {
      lang: 'hi-IN',
      onChunk: (c) => replayed.push(c),
    });
    assert.equal(counts.stream, 1);
    assert.ok(replayed.length >= 1);
    const joined = Buffer.concat(second.chunksBase64.map((c) => Buffer.from(c, 'base64')));
    assert.deepEqual(joined, mp3);
  });

  it('prune bound: cache never exceeds AUREKA_TTS_CACHE_MAX audio files', async () => {
    const dir = cacheEnv();
    setEnv('AUREKA_TTS_CACHE_MAX', '10');
    const wav = Buffer.from(tinyWavB64(), 'base64');
    for (let i = 0; i < 15; i++) {
      writeTtsCache(`key-${i}`, 'wav', wav);
      // stagger mtimes so oldest-first eviction is deterministic
      const f = path.join(dir, `key-${i}.wav`);
      const t = new Date(Date.now() - (15 - i) * 1000);
      fs.utimesSync(f, t, t);
    }
    const audioFiles = fs.readdirSync(dir).filter((f) => f.endsWith('.wav') || f.endsWith('.mp3'));
    assert.ok(audioFiles.length <= 10, `expected <=10 files, got ${audioFiles.length}`);
  });
});
