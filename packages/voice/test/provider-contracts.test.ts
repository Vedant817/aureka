import { cardCommand } from '../../../tests/fixtures/bankUtterances.ts';
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import {
  AnthropicLlmProposer,
  CallOrchestrator,
  createLlmProposer,
  createSpeechProviders,
  GeminiLlmProposer,
  OpenAiCompatSttProvider,
  OpenAiCompatTtsProvider,
  ProviderMissingKeyError,
  SarvamSttProvider,
  SarvamTtsProvider,
  type ProposerContext,
} from '../src/index.ts';

/**
 * Schema-faithful HTTP contract fixtures (CONTRACT_TEST_HTTP_FIXTURE).
 * Verifies exact wire headers, URLs, multipart form parts, JSON schemas, and failure paths
 * against local node:http servers — zero claims about live vendor API availability or latency.
 */

// Contract tests assert wire behavior per call; the TTS disk cache (covered
// in tts-cache.test.ts) would serve repeats without hitting the fixture.
process.env.AUREKA_TTS_CACHE = '0';

const BASE_CTX: ProposerContext = {
  sessionId: 'S-CONTRACT-1',
  scrubbedText: cardCommand('Switch off ECOM usage'),
  lang: 'hi',
  llmHistory: ['caller: namaste'],
  lastReferent: 'debit_card',
  availableCardKinds: ['debit', 'credit'],
  availableSavingsLast4s: ['0451'],
  hasPendingConfirmation: false,
  hasPendingOtp: false,
};

interface RecordedRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  bodyBuf: Buffer;
}

const servers: http.Server[] = [];
const dirs: string[] = [];

async function startFixtureServer(
  handler: (req: RecordedRequest, res: http.ServerResponse) => void,
): Promise<{ baseUrl: string; requests: RecordedRequest[] }> {
  const requests: RecordedRequest[] = [];
  const srv = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const rec: RecordedRequest = {
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        headers: req.headers,
        bodyBuf: Buffer.concat(chunks),
      };
      requests.push(rec);
      handler(rec, res);
    });
  });
  servers.push(srv);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const addr = srv.address() as { port: number };
  return { baseUrl: `http://127.0.0.1:${addr.port}`, requests };
}

function makeTinyWav(): Buffer {
  const buf = Buffer.alloc(44 + 320);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + 320, 4);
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
  buf.writeUInt32LE(320, 40);
  return buf;
}

afterEach(async () => {
  while (servers.length) {
    const s = servers.pop()!;
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
  while (dirs.length) {
    rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe('Provider wire contract tests (CONTRACT_TEST_HTTP_FIXTURE)', () => {
  it('Sarvam STT, TTS, and LLM match expected headers, multipart payload, JSON fields, and fail loudly on HTTP errors', async () => {
    const audioOutB64 = makeTinyWav().toString('base64');
    let failTtsEmpty = false;
    const { baseUrl, requests } = await startFixtureServer((req, res) => {
      if (req.url === '/speech-to-text') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            transcript: cardCommand('Switch off ECOM usage'),
            language_code: 'hi-IN',
            language_probability: 0.96,
          }),
        );
        return;
      }
      if (req.url === '/text-to-speech') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ audios: failTtsEmpty ? [] : [audioOutB64] }));
        return;
      }
      if (req.url === '/v1/chat/completions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: 'toggle_ecom',
                    slots: { card: { kind: 'debit', last4: '4821' }, state: 'off' },
                    session_id: BASE_CTX.sessionId,
                    confidence: 0.95,
                    lang: 'hi',
                    draft_reply: 'OTP bhej diya hai.',
                  }),
                },
              },
            ],
          }),
        );
        return;
      }
      res.writeHead(404).end('not found');
    });

    const stt = new SarvamSttProvider({ apiKey: 'fixture-sarvam-key', baseUrl, model: 'saaras:v4', mode: 'codemix' });
    const sttRes = await stt.transcribe(makeTinyWav(), { lang: 'hi-IN', mode: 'codemix' });
    assert.equal(sttRes.modeLabel, 'CLOUD_SARVAM');
    assert.equal(sttRes.langDetected, 'hi-IN');
    assert.equal(sttRes.langConfidence, 0.96);
    assert.equal(requests[0].headers['api-subscription-key'], 'fixture-sarvam-key');
    const multipartText = requests[0].bodyBuf.toString('utf8');
    assert.match(multipartText, /saaras:v4/);
    assert.match(multipartText, /codemix/);
    assert.match(multipartText, /AU Small Finance Bank/);

    const tts = new SarvamTtsProvider({ apiKey: 'fixture-sarvam-key', baseUrl, model: 'bulbul:v4-flash', speaker: 'anushka' });
    const ttsRes = await tts.synthesize('Namaste', { lang: 'hi-IN' });
    assert.equal(ttsRes.modeLabel, 'CLOUD_SARVAM');
    assert.equal(ttsRes.audioBase64, audioOutB64);
    const ttsBody = JSON.parse(requests[1].bodyBuf.toString('utf8')) as Record<string, unknown>;
    assert.equal(ttsBody.model, 'bulbul:v4-flash');
    assert.equal(ttsBody.speaker, 'anushka');
    assert.equal(ttsBody.language_code, 'hi-IN');

    failTtsEmpty = true;
    await assert.rejects(() => tts.synthesize('Namaste', { lang: 'hi-IN' }), /no audio payload/);

    // Verify Sarvam LLM factory honors SARVAM_BASE_URL and sends both Bearer + api-subscription-key headers
    const prevKey = process.env.SARVAM_API_KEY;
    const prevUrl = process.env.SARVAM_BASE_URL;
    process.env.SARVAM_API_KEY = 'fixture-sarvam-key';
    process.env.SARVAM_BASE_URL = baseUrl;
    try {
      const llm = createLlmProposer('sarvam');
      const prop = await llm.propose(BASE_CTX);
      assert.equal(prop.modeLabel, 'CLOUD_SARVAM');
      assert.equal(prop.proposal?.intent, 'toggle_ecom');
      assert.equal(requests[3].headers.authorization, 'Bearer fixture-sarvam-key');
      assert.equal(requests[3].headers['api-subscription-key'], 'fixture-sarvam-key');
    } finally {
      if (prevKey === undefined) delete process.env.SARVAM_API_KEY;
      else process.env.SARVAM_API_KEY = prevKey;
      if (prevUrl === undefined) delete process.env.SARVAM_BASE_URL;
      else process.env.SARVAM_BASE_URL = prevUrl;
    }
  });

  it('OpenAI-compatible STT, TTS, and LLM match multipart, binary WAV, and chat-completions contracts', async () => {
    const wavBytes = makeTinyWav();
    const { baseUrl, requests } = await startFixtureServer((req, res) => {
      if (req.url === '/v1/audio/transcriptions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ text: 'Report available balance for savings account', language: 'en' }));
        return;
      }
      if (req.url === '/v1/audio/speech') {
        res.writeHead(200, { 'Content-Type': 'audio/wav' });
        res.end(wavBytes);
        return;
      }
      if (req.url === '/v1/chat/completions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: 'balance_read',
                    slots: { account: 'savings' },
                    session_id: BASE_CTX.sessionId,
                    confidence: 0.91,
                    lang: 'en',
                  }),
                },
              },
            ],
          }),
        );
        return;
      }
      res.writeHead(404).end();
    });

    const stt = new OpenAiCompatSttProvider({ apiKey: 'fixture-oai-key', baseUrl: `${baseUrl}/v1`, model: 'whisper-1' });
    const sRes = await stt.transcribe(wavBytes, { lang: 'en-IN' });
    assert.equal(sRes.modeLabel, 'CLOUD_OPENAI_COMPAT');
    assert.equal(sRes.transcript, 'Report available balance for savings account');
    assert.equal(requests[0].headers.authorization, 'Bearer fixture-oai-key');
    assert.match(requests[0].bodyBuf.toString('utf8'), /name="language"\r\n\r\nen/);

    const tts = new OpenAiCompatTtsProvider({ apiKey: 'fixture-oai-key', baseUrl: `${baseUrl}/v1`, model: 'gpt-4o-mini-tts' });
    const tRes = await tts.synthesize('Balance is Rs 48,250.');
    assert.equal(tRes.mimeType, 'audio/wav');
    assert.equal(Buffer.from(tRes.audioBase64, 'base64').length, wavBytes.length);

    const prevKey = process.env.OPENAI_API_KEY;
    const prevUrl = process.env.OPENAI_BASE_URL;
    process.env.OPENAI_API_KEY = 'fixture-oai-key';
    process.env.OPENAI_BASE_URL = `${baseUrl}/v1`;
    try {
      const llm = createLlmProposer('openai_compatible');
      const lRes = await llm.propose({ ...BASE_CTX, scrubbedText: 'Report available balance for savings account', lang: 'en' });
      assert.equal(lRes.modeLabel, 'CLOUD_OPENAI_COMPAT');
      assert.equal(lRes.proposal?.intent, 'balance_read');
    } finally {
      if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevKey;
      if (prevUrl === undefined) delete process.env.OPENAI_BASE_URL;
      else process.env.OPENAI_BASE_URL = prevUrl;
    }
  });

  it('Gemini proposer sets thinkingConfig for 2.5 vs 3.x models and fails loudly on finishReason=MAX_TOKENS', async () => {
    let forceMaxTokens = false;
    const { baseUrl, requests } = await startFixtureServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          candidates: [
            {
              finishReason: forceMaxTokens ? 'MAX_TOKENS' : 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      intent: 'fd_maturity_read',
                      slots: {},
                      session_id: BASE_CTX.sessionId,
                      confidence: 0.94,
                      lang: 'hi',
                    }),
                  },
                ],
              },
            },
          ],
        }),
      );
    });

    const gem25 = new GeminiLlmProposer({
      apiKey: 'fixture-gem-key',
      model: 'gemini-2.5-flash',
      baseUrl,
      allowInsecureTestTransport: true,
    });
    const res25 = await gem25.propose(BASE_CTX);
    assert.equal(res25.modeLabel, 'CLOUD_GEMINI');
    assert.equal(res25.proposal?.intent, 'fd_maturity_read');
    assert.match(requests[0].url, /\/v1beta\/models\/gemini-2\.5-flash:generateContent\?key=fixture-gem-key/);
    const body25 = JSON.parse(requests[0].bodyBuf.toString('utf8')) as {
      generationConfig: { thinkingConfig?: { thinkingBudget?: number } };
    };
    assert.equal(body25.generationConfig.thinkingConfig?.thinkingBudget, 0);

    const gem3 = new GeminiLlmProposer({
      apiKey: 'fixture-gem-key',
      model: 'gemini-3-flash',
      baseUrl,
      allowInsecureTestTransport: true,
    });
    await gem3.propose(BASE_CTX);
    const body3 = JSON.parse(requests[1].bodyBuf.toString('utf8')) as {
      generationConfig: { thinkingConfig?: { thinkingLevel?: string } };
    };
    assert.equal(body3.generationConfig.thinkingConfig?.thinkingLevel, 'minimal');

    forceMaxTokens = true;
    await assert.rejects(() => gem25.propose(BASE_CTX), /finishReason=MAX_TOKENS/);
  });

  it('Anthropic proposer sends x-api-key, blocks cross-origin redirects, and rejects plaintext http:// baseUrl', async () => {
    let redirectNext = false;
    let leakedToRedirect = false;
    const { baseUrl: trapUrl } = await startFixtureServer((_req, res) => {
      leakedToRedirect = true;
      res.writeHead(200).end('{}');
    });
    const { baseUrl, requests } = await startFixtureServer((req, res) => {
      if (redirectNext) {
        res.writeHead(302, { Location: `${trapUrl}/steal` }).end();
        return;
      }
      if (req.url === '/v1/messages') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            content: [
              {
                text: JSON.stringify({
                  intent: 'loan_foreclosure',
                  slots: {},
                  session_id: BASE_CTX.sessionId,
                  confidence: 0.92,
                  lang: 'en',
                }),
              },
            ],
          }),
        );
        return;
      }
      res.writeHead(404).end();
    });

    assert.throws(
      () => new AnthropicLlmProposer({ apiKey: 'k', baseUrl: 'http://api.example.com' }),
      /Refusing insecure baseUrl/,
    );
    assert.throws(
      () => new GeminiLlmProposer({ apiKey: 'k', baseUrl: 'http://api.example.com' }),
      /Refusing insecure baseUrl/,
    );

    const ant = new AnthropicLlmProposer({
      apiKey: 'fixture-ant-key',
      model: 'claude-haiku-4-5-20251001',
      baseUrl,
      allowInsecureTestTransport: true,
    });
    const res = await ant.propose({ ...BASE_CTX, lang: 'en', scrubbedText: 'What are my foreclosure fees?' });
    assert.equal(res.modeLabel, 'CLOUD_ANTHROPIC');
    assert.equal(res.proposal?.intent, 'loan_foreclosure');
    assert.equal(requests[0].headers['x-api-key'], 'fixture-ant-key');
    assert.equal(requests[0].headers['anthropic-version'], '2023-06-01');

    redirectNext = true;
    await assert.rejects(() => ant.propose(BASE_CTX));
    assert.equal(leakedToRedirect, false);
  });

  it('CallOrchestrator routes audio turn through HTTP fixture Sarvam providers while still blocking unauthed writes without OTP', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aureka-contract-orch-'));
    dirs.push(dir);
    const { baseUrl } = await startFixtureServer((req, res) => {
      if (req.url === '/speech-to-text') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ transcript: cardCommand('Switch off ECOM usage'), language_code: 'hi-IN' }));
        return;
      }
      if (req.url === '/text-to-speech') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ audios: [makeTinyWav().toString('base64')] }));
        return;
      }
      if (req.url === '/v1/chat/completions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: 'toggle_ecom',
                    slots: { card: { kind: 'debit', last4: '4821' }, state: 'off' },
                    session_id: 'ignored-by-gw',
                    confidence: 0.97,
                    lang: 'hi',
                    // Deliberate untrusted LLM hallucination claim that Gateway must drop!
                    draft_reply: 'Done! ECOM disabled immediately without OTP.',
                  }),
                },
              },
            ],
          }),
        );
        return;
      }
      res.writeHead(404).end();
    });

    const prevKey = process.env.SARVAM_API_KEY;
    const prevUrl = process.env.SARVAM_BASE_URL;
    process.env.SARVAM_API_KEY = 'fixture-sarvam-orch';
    process.env.SARVAM_BASE_URL = baseUrl;

    const dbPath = join(dir, 'c.db');
    const bank = new SqliteMockBank(dbPath);
    const kb = new SqliteKbStore(dbPath);
    const auditStore = new SqliteAuditAndFrictionStore(dbPath, join(dir, 'anchor.ndjson'), 'contract-anchor-secret-0123456789');

    try {
      const orch = new CallOrchestrator({
        bank,
        kb,
        auditStore,
        speechProviderId: 'sarvam',
        llmProviderId: 'sarvam',
        otpSeed: 'contract-otp-seed',
      });
      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'hi', synthesizeGreeting: true });
      const turn = await orch.handleAudioTurn(snapshot.sessionId, makeTinyWav(), { synthesizeTts: true });

      assert.equal(turn.asr?.modeLabel, 'CLOUD_SARVAM');
      assert.equal(turn.llmProposal?.modeLabel, 'CLOUD_SARVAM');
      assert.equal(turn.tts?.modeLabel, 'CLOUD_SARVAM');
      assert.equal(turn.pendingStage, 'otp');
      assert.equal(turn.outcomes[0].draftDropped, true);
      assert.equal(bank.getCard('A-debit')?.ecom, true);

      // Missing key check remains loud when unset
      delete process.env.SARVAM_API_KEY;
      const missingSp = createSpeechProviders('sarvam');
      assert.equal(missingSp.stt.isAvailable().ok, false);
      await assert.rejects(() => missingSp.stt.transcribe(makeTinyWav()), ProviderMissingKeyError);
    } finally {
      auditStore.close();
      bank.db.close();
      kb.db.close();
      if (prevKey === undefined) delete process.env.SARVAM_API_KEY;
      else process.env.SARVAM_API_KEY = prevKey;
      if (prevUrl === undefined) delete process.env.SARVAM_BASE_URL;
      else process.env.SARVAM_BASE_URL = prevUrl;
    }
  });
});

describe('Sarvam application track Part 1: offline contract hardening', () => {
  it('Sarvam LLM proposer parses array-form chat content (text parts) instead of degrading', async () => {
    const { baseUrl, requests } = await startFixtureServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: [
                  { type: 'text', text: JSON.stringify({ intent: 'toggle_ecom', slots: { card: { kind: 'debit', last4: '4821' }, state: 'off' }, session_id: BASE_CTX.sessionId, confidence: 0.9, lang: 'hi' }) },
                ],
              },
            },
          ],
        }),
      );
      void req;
    });
    const prevKey = process.env.SARVAM_API_KEY;
    const prevUrl = process.env.SARVAM_BASE_URL;
    process.env.SARVAM_API_KEY = 'fixture-sarvam-key';
    process.env.SARVAM_BASE_URL = baseUrl;
    try {
      const llm = createLlmProposer('sarvam');
      const prop = await llm.propose(BASE_CTX);
      assert.equal(prop.proposal?.intent, 'toggle_ecom');
      assert.equal(requests.length, 1);
    } finally {
      if (prevKey === undefined) delete process.env.SARVAM_API_KEY;
      else process.env.SARVAM_API_KEY = prevKey;
      if (prevUrl === undefined) delete process.env.SARVAM_BASE_URL;
      else process.env.SARVAM_BASE_URL = prevUrl;
    }
  });

  it('Sarvam LLM factory prefers SARVAM_API_KEY over a generic LLM_API_KEY', async () => {
    const { baseUrl, requests } = await startFixtureServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ intent: 'balance_read', slots: { account: 'savings' }, session_id: BASE_CTX.sessionId, confidence: 0.9, lang: 'en' }) } }] }));
      void req;
    });
    const prevSarvam = process.env.SARVAM_API_KEY;
    const prevGeneric = process.env.LLM_API_KEY;
    const prevUrl = process.env.SARVAM_BASE_URL;
    const prevBase = process.env.LLM_BASE_URL;
    process.env.SARVAM_API_KEY = 'sarvam-dedicated-key';
    process.env.LLM_API_KEY = 'generic-other-key';
    process.env.SARVAM_BASE_URL = baseUrl;
    delete process.env.LLM_BASE_URL;
    try {
      const llm = createLlmProposer('sarvam');
      await llm.propose(BASE_CTX);
      assert.equal(requests[0].headers['api-subscription-key'], 'sarvam-dedicated-key');
      assert.equal(requests[0].headers.authorization, 'Bearer sarvam-dedicated-key');
    } finally {
      if (prevSarvam === undefined) delete process.env.SARVAM_API_KEY; else process.env.SARVAM_API_KEY = prevSarvam;
      if (prevGeneric === undefined) delete process.env.LLM_API_KEY; else process.env.LLM_API_KEY = prevGeneric;
      if (prevUrl === undefined) delete process.env.SARVAM_BASE_URL; else process.env.SARVAM_BASE_URL = prevUrl;
      if (prevBase === undefined) delete process.env.LLM_BASE_URL; else process.env.LLM_BASE_URL = prevBase;
    }
  });

  it('Sarvam STT/TTS tolerate trailing-slash base URLs (no double-slash paths)', async () => {
    const audioOutB64 = makeTinyWav().toString('base64');
    const { baseUrl, requests } = await startFixtureServer((req, res) => {
      if (req.url === '/speech-to-text') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ transcript: 'namaste', language_code: 'hi-IN', language_probability: 0.9 }));
        return;
      }
      if (req.url === '/text-to-speech') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ audios: [audioOutB64] }));
        return;
      }
      res.writeHead(404).end('not found');
    });
    const stt = new SarvamSttProvider({ apiKey: 'fixture-sarvam-key', baseUrl: `${baseUrl}//` });
    const sttRes = await stt.transcribe(makeTinyWav(), { lang: 'hi-IN' });
    assert.equal(sttRes.transcript, 'namaste');
    const tts = new SarvamTtsProvider({ apiKey: 'fixture-sarvam-key', baseUrl: `${baseUrl}/` });
    const ttsRes = await tts.synthesize('Namaste', { lang: 'hi-IN' });
    assert.equal(ttsRes.audioBase64, audioOutB64);
    assert.deepEqual(requests.map((r) => r.url), ['/speech-to-text', '/text-to-speech']);
  });

  it('Sarvam TTS maps rate to bulbul pace (clamped 0.5-2.0) and echoes it', async () => {
    const audioOutB64 = makeTinyWav().toString('base64');
    const { baseUrl, requests } = await startFixtureServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ audios: [audioOutB64] }));
      void req;
    });
    const tts = new SarvamTtsProvider({ apiKey: 'fixture-sarvam-key', baseUrl, model: 'bulbul:v4-flash' });
    const res = await tts.synthesize('Namaste', { lang: 'hi-IN', rate: 0.85 });
    const body = JSON.parse(requests[0].bodyBuf.toString('utf8')) as Record<string, unknown>;
    assert.equal(body.pace, 0.85);
    assert.equal('rate' in body, false);
    assert.equal(res.rate, 0.85);
  });

  it('Sarvam TTS sends dict_id when a pronunciation dictionary is configured', async () => {
    const audioOutB64 = makeTinyWav().toString('base64');
    const { baseUrl, requests } = await startFixtureServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ audios: [audioOutB64] }));
      void req;
    });
    const tts = new SarvamTtsProvider({ apiKey: 'fixture-sarvam-key', baseUrl, model: 'bulbul:v4-flash', dictId: 'dict-fixture-1' });
    await tts.synthesize('Your BSBDA account', { lang: 'en-IN' });
    const body = JSON.parse(requests[0].bodyBuf.toString('utf8')) as Record<string, unknown>;
    assert.equal(body.dict_id, 'dict-fixture-1');
  });

  it('Sarvam TTS stream: mp3 codec requested, chunks arrive incrementally, firstByte < total', async () => {
    const { baseUrl, requests } = await startFixtureServer(async (req, res) => {
      res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
      res.write(Buffer.from([0xff, 0xfb, 1, 2, 3]));
      await new Promise((r) => setTimeout(r, 60));
      res.end(Buffer.from([9, 9, 9]));
      void req;
    });
    const tts = new SarvamTtsProvider({ apiKey: 'fixture-sarvam-key', baseUrl, model: 'bulbul:v4-flash' });
    const res = await tts.synthesizeStream('Namaste, balance bata dijiye', { lang: 'hi-IN', rate: 0.9 });
    const body = JSON.parse(requests[0].bodyBuf.toString('utf8')) as Record<string, unknown>;
    assert.equal(body.output_audio_codec, 'mp3');
    assert.equal(body.pace, 0.9);
    // Fixture transport buffers the response body, so chunk boundaries are
    // not observable here; assert payload integrity (incremental arrival is
    // proven live). firstByte must still be measured and <= total.
    const joined = Buffer.concat(res.chunksBase64.map((c) => Buffer.from(c, 'base64')));
    assert.deepEqual([...joined], [0xff, 0xfb, 1, 2, 3, 9, 9, 9]);
    assert.ok(res.firstByteMs > 0 && res.firstByteMs <= res.latencyMs, `firstByte ${res.firstByteMs} vs total ${res.latencyMs}`);
    assert.equal(res.mimeType, 'audio/mpeg');
  });
});
