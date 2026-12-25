import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { COMPRESSED_AUDIO_BYTES_CAP, ElevenLabsScribeProvider, pcmWavDuration, sniffAudioContainer } from '../src/elevenScribe.ts';

function wav(seconds = 1, rate = 16000) {
  const b = Buffer.alloc(44 + seconds * rate * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(b.length - 44, 40);
  return b;
}

test('Scribe HTTP FIXTURE submits bounded audio only, auto-language, no paid add-ons or caller metadata', async () => {
  const apiKey = randomUUID(); // TEST_ONLY temporary fixture credential.
  let calls = 0;
  const server = http.createServer(async (req, res) => {
    calls++;
    try {
      assert.equal(req.url, '/v1/speech-to-text'); assert.equal(req.method, 'POST'); assert.equal(req.headers['xi-api-key'], apiKey);
      const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk);
      const form = await new Response(Buffer.concat(chunks), { headers: { 'Content-Type': req.headers['content-type']! } }).formData();
      assert.deepEqual([...form.keys()].sort(), ['diarize', 'file', 'model_id', 'tag_audio_events', 'timestamps_granularity']);
      assert.equal(form.get('model_id'), 'scribe_v2'); assert.equal(form.get('diarize'), 'false');
      assert.equal(form.get('tag_audio_events'), 'false'); assert.equal(form.get('timestamps_granularity'), 'none');
      assert.deepEqual(Buffer.from(await (form.get('file') as File).arrayBuffer()), wav());
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ text: 'FIXTURE_TRANSCRIPT', language_code: 'pan', language_probability: 0.91 }));
    } catch { res.writeHead(500).end(); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const adapter = new ElevenLabsScribeProvider({ apiKey, baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}` });
    const result = await adapter.transcribe(wav());
    assert.equal(result.modeLabel, 'FIXTURE'); assert.equal(result.langDetected, 'pan'); assert.equal(result.transcript, 'FIXTURE_TRANSCRIPT');
    const malformed = wav(); malformed.writeUInt32LE(2, 40);
    await assert.rejects(adapter.transcribe(malformed), /BLOCKED_AUDIO/);
    await assert.rejects(adapter.transcribe(wav(16)), /BLOCKED_AUDIO/);
    assert.equal(calls, 1);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
});

test('Scribe forced language_code is sent only when explicitly requested (Cycle 21 follow-up)', async () => {
  const apiKey = randomUUID();
  const seen: (string | null)[] = [];
  const server = http.createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk);
      const form = await new Response(Buffer.concat(chunks), { headers: { 'Content-Type': req.headers['content-type']! } }).formData();
      seen.push(form.get('language_code') as string | null);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ text: 'FIXTURE_TRANSCRIPT', language_code: 'guj', language_probability: 0.9 }));
    } catch { res.writeHead(500).end(); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const adapter = new ElevenLabsScribeProvider({ apiKey, baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}` });
    await adapter.transcribe(wav(), { languageCode: 'GU' });
    assert.deepEqual(seen, ['gu']);
    await assert.rejects(adapter.transcribe(wav(), { languageCode: 'gu-IN!' }), /BLOCKED_CONFIG/);
    assert.deepEqual(seen, ['gu']);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
});

test('Scribe accepts phone/browser compressed containers under a byte cap; unknown bytes stay blocked', async () => {
  const apiKey = randomUUID(); // TEST_ONLY temporary fixture credential.
  const seen: { name: string; type: string }[] = [];
  let calls = 0;
  const server = http.createServer(async (req, res) => {
    calls++;
    try {
      const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk);
      const form = await new Response(Buffer.concat(chunks), { headers: { 'Content-Type': req.headers['content-type']! } }).formData();
      const file = form.get('file') as File;
      seen.push({ name: file.name, type: file.type });
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ text: 'FIXTURE_TRANSCRIPT' }));
    } catch { res.writeHead(500).end(); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const adapter = new ElevenLabsScribeProvider({ apiKey, baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}` });
    const m4a = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypM4A '), Buffer.alloc(4096)]);
    assert.equal(sniffAudioContainer(m4a), 'mp4');
    assert.equal((await adapter.transcribe(m4a)).transcript, 'FIXTURE_TRANSCRIPT');
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(1024)]);
    assert.equal(sniffAudioContainer(webm), 'webm');
    await adapter.transcribe(webm);
    const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(1024)]);
    assert.equal(sniffAudioContainer(mp3), 'mp3');
    await adapter.transcribe(mp3);
    assert.deepEqual(seen, [
      { name: 'utterance.m4a', type: 'audio/mp4' },
      { name: 'utterance.webm', type: 'audio/webm' },
      { name: 'utterance.mp3', type: 'audio/mpeg' },
    ]);
    const oversized = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypM4A '), Buffer.alloc(COMPRESSED_AUDIO_BYTES_CAP)]);
    await assert.rejects(adapter.transcribe(oversized), /BLOCKED_AUDIO_CAP/);
    await assert.rejects(adapter.transcribe(Buffer.from('not audio at all, promise')), /BLOCKED_AUDIO_FORMAT/);
    assert.equal(calls, 3); // rejections happen before any provider request
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
});

test('Scribe duration validation rejects generated malformed headers before a provider request', () => {
  let checked = 0;
  // Generated field corruptions, independent of evaluation text; seed 0x73ab21d9.
  let seed = 0x73ab21d9;
  for (let i = 0; i < 96; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const b = wav();
    const offset = [4, 16, 20, 22, 24, 28, 32, 34, 40][i % 9];
    b.writeUInt16LE(100 + (seed % 60000), offset);
    assert.throws(() => pcmWavDuration(b), /BLOCKED_AUDIO/); checked++;
  }
  assert.equal(checked, 96); assert.equal(pcmWavDuration(wav(2, 8000)), 2);
});
