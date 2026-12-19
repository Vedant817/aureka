import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator, createSarvamPronunciationDictionary, normalizeNumericTokens, SarvamBatchSttProvider, SarvamRealtimeSttProvider, translateSarvamText, type StreamingSttProvider } from '../src/index.ts';

const FIXTURE_KEY = ['fixture', 'sarvam', 'key'].join('-');
const STREAM_OTP_VALUE = ['stream', 'test', '42'].join('-');
const savedEnv: Record<string, string | undefined> = {};
const dirs: string[] = [];

function setEnv(key: string, value: string) {
  if (!(key in savedEnv)) savedEnv[key] = process.env[key];
  process.env[key] = value;
}

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const key of Object.keys(savedEnv)) delete savedEnv[key];
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tempDb(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-stream-'));
  dirs.push(dir);
  return path.join(dir, name);
}

function ledgerEnv() {
  setEnv('AUREKA_USAGE_DB', tempDb('usage.db'));
  setEnv('SARVAM_CALL_BUDGET', '50');
  setEnv('SARVAM_UNIT_BUDGET', '100');
  setEnv('AUREKA_VERIFIED_FREE_SERVICES', 'sarvam');
}

describe('SarvamBatchSttProvider (offline fake SDK)', () => {
  it('creates job, uploads, waits, downloads transcripts', async () => {
    ledgerEnv();
    const fakeJob = {
      uploadFiles: async (paths: string[]) => {
        assert.equal(paths.length, 1);
        return true;
      },
      start: async () => ({}),
      waitUntilComplete: async () => ({}),
      getFileResults: async () => ({
        successful: [{ file_name: 'Rec1.m4a', status: 'Success', output_file: '0.json' }],
        failed: [],
      }),
      downloadOutputs: async (dir: string) => {
        fs.writeFileSync(path.join(dir, 'Rec1.m4a.json'), JSON.stringify({
          transcript: 'namaste, mera balance bata dijiye',
          language_code: 'hi-IN',
        }));
        return true;
      },
    };
    let createParams: Record<string, unknown> | null = null;
    const provider = new SarvamBatchSttProvider({
      apiKey: FIXTURE_KEY,
      clientFactory: () => ({
        speechToTextJob: {
          createJob: async (params: Record<string, unknown>) => {
            createParams = params;
            return fakeJob;
          },
        },
      }),
    });
    const result = await provider.transcribeFiles(['/tmp/Rec1.m4a'], {
      lang: 'hi-IN',
      durationSecTotal: 128,
      keyterms: ['BSBDA'],
    });
    assert.equal(result.transcript, 'namaste, mera balance bata dijiye');
    assert.equal(result.langDetected, 'hi-IN');
    assert.equal(result.files[0]?.status, 'Success');
    assert.equal((createParams as unknown as { model: string }).model, 'saaras:v4');
    assert.equal((createParams as unknown as { mode: string }).mode, 'codemix');
  });

  it('refuses without verified-services listing (billing gate before any SDK call)', async () => {
    ledgerEnv();
    setEnv('AUREKA_VERIFIED_FREE_SERVICES', 'elevenlabs');
    let called = false;
    const provider = new SarvamBatchSttProvider({
      apiKey: FIXTURE_KEY,
      clientFactory: () => {
        called = true;
        throw new Error('should not be called');
      },
    });
    await assert.rejects(() => provider.transcribeFiles(['/tmp/x.m4a'], {}), /BLOCKED_BILLING/);
    assert.equal(called, false);
  });
});

describe('SarvamRealtimeSttProvider (offline fake socket)', () => {
  it('streams chunks, surfaces partials, returns final transcript', async () => {
    ledgerEnv();
    const handlers = new Map<string, (arg: never) => void>();
    const sent: Array<{ event: string }> = [];
    const fakeSocket = {
      on: (event: string, cb: (arg: never) => void) => {
        handlers.set(event, cb);
        if (event === 'open') queueMicrotask(() => cb(undefined as never));
      },
      sendRealtimeAudioInput: (msg: { event: string }) => sent.push(msg),
      sendRealtimeEnd: (msg: { event: string }) => {
        sent.push(msg);
        const message = handlers.get('message');
        message?.({ event: 'transcript.partial', text: 'namaste, mera balance' } as never);
        message?.({ event: 'transcript.final', text: 'namaste, mera balance bata dijiye', language: 'hi-IN' } as never);
        message?.({ event: 'session.end' } as never);
      },
      close: () => undefined,
    };
    const provider = new SarvamRealtimeSttProvider({
      apiKey: FIXTURE_KEY,
      clientFactory: () => ({
        speechToTextRealtimeStreaming: {
          connect: async () => fakeSocket,
        },
      }),
    });
    const partialsSeen: string[] = [];
    async function* chunks(): AsyncGenerator<Buffer> {
      yield Buffer.alloc(3200);
      yield Buffer.alloc(3200);
    }
    const result = await provider.transcribeStream(chunks(), {
      lang: 'hi-IN',
      onPartial: (t) => partialsSeen.push(t),
    });
    assert.equal(result.transcript, 'namaste, mera balance bata dijiye');
    assert.deepEqual(partialsSeen, ['namaste, mera balance']);
    assert.equal(result.partialCount, 1);
    assert.equal(sent.filter((m) => m.event === 'audio_input').length, 2);
  });
});

describe('createSarvamPronunciationDictionary (offline fake fetch)', () => {
  it('uploads application/json multipart and returns dictionary_id', async () => {
    let seenUrl = '';
    let seenInit: RequestInit | null = null;
    const fakeFetch = async (url: string, init: RequestInit) => {
      seenUrl = url;
      seenInit = init;
      return new Response(JSON.stringify({ dictionary_id: 'p_5cb7faa6' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const result = await createSarvamPronunciationDictionary(
      { 'hi-IN': { EMI: 'ई एम आई' }, 'en-IN': { EMI: 'E M I' } },
      { apiKey: FIXTURE_KEY, baseUrl: 'https://fixture.invalid', fetchImpl: fakeFetch },
    );
    assert.equal(result.dictionaryId, 'p_5cb7faa6');
    assert.match(seenUrl, /\/text-to-speech\/pronunciation-dictionary$/);
    const form = (seenInit as unknown as RequestInit).body as FormData;
    const file = form.get('file') as Blob;
    assert.equal(file.type, 'application/json');
    const parsed = JSON.parse(await file.text()) as { pronunciations: Record<string, Record<string, string>> };
    assert.equal(parsed.pronunciations['hi-IN'].EMI, 'ई एम आई');
    assert.equal(parsed.pronunciations['en-IN'].EMI, 'E M I');
  });
});

describe('translateSarvamText (offline fake fetch)', () => {
  it('posts EN->HI formal and returns translated_text; numeric tokens normalize', async () => {
    let seenBody: Record<string, unknown> | null = null;
    const fakeFetch = async (_url: string, init: RequestInit) => {
      seenBody = JSON.parse(String(init.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ translated_text: 'दर ७.६०% है', source_language_code: 'en-IN' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const out = await translateSarvamText('The rate is 7.60%', {
      source: 'en-IN',
      target: 'hi-IN',
      mode: 'formal',
      apiKey: FIXTURE_KEY,
      baseUrl: 'https://fixture.invalid',
      fetchImpl: fakeFetch,
    });
    assert.equal(out.translatedText, 'दर ७.६०% है');
    assert.equal((seenBody as unknown as { target_language_code: string }).target_language_code, 'hi-IN');
    assert.deepEqual(normalizeNumericTokens(out.translatedText), ['7.60']);
  });
});

describe('dialogueManager.streamSynthesizeForSession', () => {
  function makeOrch() {
    const dbPath = tempDb('aureka.db');
    const bank = new SqliteMockBank(dbPath);
    const kb = new SqliteKbStore(dbPath);
    const anchorDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-anchor-'));
    dirs.push(anchorDir);
    const auditStore = new SqliteAuditAndFrictionStore(dbPath, path.join(anchorDir, 'anchor.ndjson'), 'stream-tts-anchor-0123456789abcdef');
    const orch = new CallOrchestrator({
      bank,
      kb,
      auditStore,
      speechProviderId: 'browser_local',
      llmProviderId: 'offline_deterministic',
      otpSeed: STREAM_OTP_VALUE,
    });
    return { orch, cleanup: () => { auditStore.close(); bank.db.close(); kb.db.close(); } };
  }

  it('refuses unapproved text and unsupported providers; forwards chunks for approved bot speech', async () => {
    const { orch, cleanup } = makeOrch();
    try {
      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const unapproved = await orch.streamSynthesizeForSession(snapshot.sessionId, 'never said by the bot', () => undefined);
      assert.equal(unapproved.ttsError?.code, 'TTS_UNAPPROVED_TEXT');

      const turn = await orch.handleTextTurn(snapshot.sessionId, 'Please check the balance in savings today', { synthesizeTts: false });
      const greeting = turn.botSpeak ?? '';
      assert.ok(greeting.length > 0, 'expected an approved bot line to replay');
      const unsupported = await orch.streamSynthesizeForSession(snapshot.sessionId, greeting, () => undefined);
      assert.equal(unsupported.ttsError?.code, 'STREAMING_TTS_UNSUPPORTED');

      const fakeStreamTts = {
        id: 'sarvam' as const,
        modeLabel: 'CLOUD_SARVAM' as const,
        isAvailable: () => ({ ok: true }),
        synthesize: async () => { throw new Error('whole-clip path unused'); },
        synthesizeStream: async (_text: string, opts?: { onChunk?: (c: string) => void }) => {
          opts?.onChunk?.('AAE=');
          opts?.onChunk?.('AQID');
          return { chunksBase64: ['AAE=', 'AQID'], mimeType: 'audio/mpeg', firstByteMs: 12, latencyMs: 40 };
        },
      };
      (orch as unknown as { tts: unknown }).tts = fakeStreamTts;
      const seen: string[] = [];
      const streamed = await orch.streamSynthesizeForSession(snapshot.sessionId, greeting, (c) => seen.push(c));
      assert.equal(streamed.ttsError, undefined);
      assert.deepEqual(seen, ['AAE=', 'AQID']);
      assert.equal(streamed.mimeType, 'audio/mpeg');
      assert.equal(streamed.firstByteMs, 12);
    } finally {
      cleanup();
    }
  });
});

describe('dialogueManager.handleAudioStream', () => {
  it('drives the locked turn path from streaming final transcript', async () => {
    const dbPath = tempDb('aureka.db');
    const bank = new SqliteMockBank(dbPath);
    const kb = new SqliteKbStore(dbPath);
    const anchorDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-anchor-'));
    dirs.push(anchorDir);
    const auditStore = new SqliteAuditAndFrictionStore(dbPath, path.join(anchorDir, 'anchor.ndjson'), 'stream-test-anchor-0123456789abcdef');
    try {
      const orch = new CallOrchestrator({
        bank,
        kb,
        auditStore,
        speechProviderId: 'browser_local',
        llmProviderId: 'offline_deterministic',
        otpSeed: STREAM_OTP_VALUE,
      });
      const partialsSeen: string[] = [];
      const fakeStreamer: StreamingSttProvider = {
        id: 'sarvam',
        modeLabel: 'CLOUD_SARVAM',
        isAvailable: () => ({ ok: true }),
        transcribe: async () => { throw new Error('batch path unused in stream test'); },
        transcribeStream: async (_chunks, opts) => {
          opts?.onPartial?.('Please check the balance in savings');
          opts?.onPartial?.('Please check the balance in savings today');
          return {
            transcript: 'Please check the balance in savings today',
            langDetected: 'hi-IN',
            latencyMs: 42,
            partialCount: 2,
            partials: ['Please check the balance in savings', 'Please check the balance in savings today'],
          };
        },
      };
      (orch as unknown as { stt: unknown }).stt = fakeStreamer;
      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'hi', synthesizeGreeting: false });
      async function* chunks(): AsyncGenerator<Buffer> {
        yield Buffer.alloc(3200, 7);
      }
      const turn = await orch.handleAudioStream(snapshot.sessionId, chunks(), {
        synthesizeTts: false,
        onPartial: (t) => partialsSeen.push(t),
      });
      assert.deepEqual(partialsSeen, ['Please check the balance in savings', 'Please check the balance in savings today']);
      assert.equal(turn.asr?.transcript, 'Please check the balance in savings today');
      assert.equal(turn.pendingStage, 'otp');
    } finally {
      auditStore.close();
      bank.db.close();
      kb.db.close();
    }
  });
});
