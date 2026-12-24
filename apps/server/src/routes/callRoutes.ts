import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Lang } from '@aureka/gateway';
import { ProviderMissingKeyError, type CallOrchestrator } from '@aureka/voice';
import {
  authenticateOperator,
  isFullOperator,
  sendKnownError,
  wsJson,
  type OperatorTokenEntry,
} from '../config.ts';

export interface CallRoutesDeps {
  app: FastifyInstance;
  orch: CallOrchestrator;
  operatorTokens: OperatorTokenEntry[];
  callTokenValid: (id: string, provided: unknown) => boolean;
  requireCallToken: (req: FastifyRequest, reply: FastifyReply, id: string) => Promise<boolean>;
}

export function registerCallRoutes(deps: CallRoutesDeps): void {
  const { app, orch, operatorTokens, callTokenValid, requireCallToken } = deps;

  const stripCallToken = <T extends { callToken?: string }>(snap: T): Omit<T, 'callToken'> => {
    const { callToken: _omitted, ...rest } = snap;
    return rest;
  };

  app.post<{
    Body: {
      callerLine: string;
      lang?: Lang;
      condition?: 'clean' | 'telephony_8khz_g711';
      synthesizeGreeting?: boolean;
      simpleLanguage?: boolean;
    };
  }>('/api/call/start', async (req, reply) => {
    try {
      const { callerLine, lang, condition, synthesizeGreeting, simpleLanguage } = req.body ?? {};
      if (!callerLine || typeof callerLine !== 'string') {
        return reply.code(400).send({ error: 'callerLine is required' });
      }
      if (lang !== undefined && lang !== 'en' && lang !== 'hi') {
        return reply.code(400).send({ error: 'lang must be en or hi' });
      }
      if (condition !== undefined && condition !== 'clean' && condition !== 'telephony_8khz_g711') {
        return reply.code(400).send({ error: 'Unsupported audio condition' });
      }
      return await orch.startCall({ callerLine, lang, condition, synthesizeGreeting, simpleLanguage: simpleLanguage === true });
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{ Params: { id: string }; Body: { enabled: boolean } }>('/api/call/:id/simple-language', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      if (typeof req.body?.enabled !== 'boolean') {
        return reply.code(400).send({ error: 'enabled must be a boolean' });
      }
      orch.setSimpleLanguage(req.params.id, req.body.enabled);
      return stripCallToken(orch.getSnapshot(req.params.id));
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{ Params: { id: string }; Body: { lang: Lang } }>('/api/call/:id/language', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const lang = req.body?.lang;
      if (lang !== 'en' && lang !== 'hi') {
        return reply.code(400).send({ error: 'lang must be en or hi' });
      }
      return stripCallToken(orch.setLanguage(req.params.id, lang));
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{
    Params: { id: string };
    Body: { text: string; vadMs?: number; synthesizeTts?: boolean; injectWrongProposal?: boolean };
  }>('/api/call/:id/utterance', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const { text, vadMs, synthesizeTts, injectWrongProposal } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        return reply.code(400).send({ error: 'text must be a non-empty string' });
      }
      if (injectWrongProposal === true && !isFullOperator(req, operatorTokens)) {
        const entry = authenticateOperator(req, operatorTokens);
        return reply.code(entry ? 403 : 401).send(
          entry
            ? { error: 'OPERATOR_ROLE_INSUFFICIENT', message: 'This action requires the full operator role; the presented token is read-only.' }
            : { error: 'OPERATOR_AUTH_REQUIRED', message: 'Valid x-operator-token or Bearer token is required for operator actions.' },
        );
      }
      return await orch.handleTextTurn(req.params.id, text, { vadMs, synthesizeTts, injectWrongProposal: injectWrongProposal === true });
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{
    Params: { id: string };
    Body: { audioBase64: string; vadMs?: number; synthesizeTts?: boolean };
  }>('/api/call/:id/audio', { bodyLimit: 10 * 1024 * 1024 }, async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const { audioBase64, vadMs, synthesizeTts } = req.body ?? {};
      if (typeof audioBase64 !== 'string' || !audioBase64) {
        return reply.code(400).send({ error: 'audioBase64 is required' });
      }
      const wavBuf = Buffer.from(audioBase64, 'base64');
      return await orch.handleAudioTurn(req.params.id, wavBuf, { vadMs, synthesizeTts });
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{
    Params: { id: string };
    Body: { digits: string; synthesizeTts?: boolean };
  }>('/api/call/:id/keypad', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const digits = req.body?.digits;
      if (typeof digits !== 'string' || !digits.replace(/\D/g, '')) {
        return reply.code(400).send({ error: 'digits must contain keypad numerals' });
      }
      // Rule 4: keypad digits are immediately stripped/hashed in OtpService and NEVER logged
      return await orch.handleKeypad(req.params.id, digits, { synthesizeTts: req.body?.synthesizeTts });
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  // Demo "Tap to Key OTP": the latest simulated-SMS code is submitted to the
  // gateway server-side; digits never transit the browser (see wire redaction).
  // Set AUREKA_DISABLE_DEMO_OTP=true in hardened deployments to disable.
  app.post<{
    Params: { id: string };
    Body: { synthesizeTts?: boolean };
  }>('/api/call/:id/keypad/latest-sms', async (req, reply) => {
    try {
      if (process.env.AUREKA_DISABLE_DEMO_OTP === 'true') {
        return reply.code(403).send({ error: 'DEMO_ENDPOINT_DISABLED', message: 'Demo SMS keypad shortcut is disabled on this server.' });
      }
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      return await orch.handleLatestSmsKeypad(req.params.id, { synthesizeTts: req.body?.synthesizeTts });
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  // Rule-4 demo probe: speak the latest simulated-SMS code aloud server-side
  // so the scrubber path runs without exposing digits to the browser.
  app.post<{ Params: { id: string }; Body: { synthesizeTts?: boolean } }>('/api/call/:id/speak-latest-otp-probe', async (req, reply) => {
    try {
      if (process.env.AUREKA_DISABLE_DEMO_OTP === 'true') {
        return reply.code(403).send({ error: 'DEMO_ENDPOINT_DISABLED', message: 'Demo spoken OTP probe is disabled on this server.' });
      }
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      return await orch.handleSpokenLatestSmsProbe(req.params.id, { synthesizeTts: req.body?.synthesizeTts });
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{ Params: { id: string }; Body: { text: string } }>('/api/call/:id/tts', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const text = req.body?.text;
      if (typeof text !== 'string' || !text.trim()) {
        return reply.code(400).send({ error: 'text must be a non-empty string' });
      }
      const res = await orch.synthesizeForSession(req.params.id, text);
      if (res.ttsError) {
        return reply.code(res.ttsError.code === 'PROVIDER_KEY_MISSING' ? 503 : 502).send(res.ttsError);
      }
      return res;
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  // Streaming TTS replay: NDJSON lines {chunk} as Bulbul audio arrives,
  // terminal {done:true,...} or {done:false,error}. Same call-token and
  // approved-text guards as /tts; falls back client-side to whole-clip.
  app.post<{ Params: { id: string }; Body: { text: string } }>('/api/call/:id/tts-stream', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const text = req.body?.text;
      if (typeof text !== 'string' || !text.trim()) {
        return reply.code(400).send({ error: 'text must be a non-empty string' });
      }
      let headersSent = false;
      let clientClosed = false;
      req.raw.on('close', () => { clientClosed = true; });
      const ensureHeaders = () => {
        if (headersSent) return;
        headersSent = true;
        reply.hijack();
        reply.raw.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' });
      };
      try {
        const res = await orch.streamSynthesizeForSession(req.params.id, text, (chunk) => {
          if (clientClosed) return;
          ensureHeaders();
          reply.raw.write(JSON.stringify({ chunk }) + '\n');
        });
        if (clientClosed) {
          if (headersSent) reply.raw.end();
          return reply;
        }
        if (res.ttsError && !headersSent) {
          return reply.code(res.ttsError.code === 'PROVIDER_KEY_MISSING' ? 503 : 502).send(res.ttsError);
        }
        ensureHeaders();
        if (res.ttsError) {
          reply.raw.write(JSON.stringify({ done: false, error: res.ttsError }) + '\n');
        } else {
          reply.raw.write(JSON.stringify({ done: true, mimeType: res.mimeType, firstByteMs: res.firstByteMs, latencyMs: res.latencyMs, spokenText: res.spokenText }) + '\n');
        }
        reply.raw.end();
        return reply;
      } catch (streamErr) {
        if (headersSent) {
          if (!clientClosed) {
            reply.raw.write(JSON.stringify({ done: false, error: { code: 'TTS_STREAM_FAILED', message: streamErr instanceof Error ? streamErr.message : String(streamErr) } }) + '\n');
            reply.raw.end();
          }
          return reply;
        }
        throw streamErr;
      }
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.post<{ Params: { id: string }; Body: { stopLatencyMs?: number; heardRatio?: number; heardSource?: string } }>('/api/call/:id/barge-in', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      const stopLatencyMs = typeof req.body?.stopLatencyMs === 'number' ? req.body.stopLatencyMs : undefined;
      const heardRatio = typeof req.body?.heardRatio === 'number' ? req.body.heardRatio : undefined;
      const heardSource = typeof req.body?.heardSource === 'string' ? req.body.heardSource : undefined;
      return stripCallToken(await orch.recordBargeIn(req.params.id, stopLatencyMs, { ratio: heardRatio, source: heardSource }));
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.get<{ Params: { id: string } }>('/api/call/:id/state', async (req, reply) => {
    try {
      // B1/Cycle 23: state reads are bound to the call's own session token
      // (issued at call start to the starter only). The token is never echoed.
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      return stripCallToken(orch.getSnapshot(req.params.id));
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.delete<{ Params: { id: string } }>('/api/call/:id', async (req, reply) => {
    try {
      if (!(await requireCallToken(req, reply, req.params.id))) return;
      await orch.endCall(req.params.id);
      return { ok: true };
    } catch (err) {
      return sendKnownError(reply, err);
    }
  });

  app.get<{ Params: { id: string } }>('/ws/call/:id', { websocket: true }, async (socket, req) => {
    const sessionId = req.params.id;
    // Cycle 23: the call WebSocket is bound to the call's own token too —
    // a bare session id must never accept turns or return snapshots.
    await orch.ensureSessionLoaded(sessionId);
    const wsToken = (req.query as { callToken?: unknown } | undefined)?.callToken;
    if (!callTokenValid(sessionId, wsToken)) {
      socket.close(4401, 'CALL_TOKEN_REQUIRED');
      return;
    }
    // Streaming STT over this socket: client sends audio_stream_start,
    // audio_chunk (PCM16 16kHz base64), audio_stream_end; server feeds
    // chunks into dialogueManager.handleAudioStream (S01 gate + session
    // lock apply before any audio reaches ASR) and replies with
    // asr_partial events as Saaras partials arrive, then turn_result.
    interface ChunkStreamState {
      queue: Buffer[];
      done: boolean;
      wake: (() => void) | null;
      timer: ReturnType<typeof setTimeout> | null;
    }
    const MAX_CHUNK_QUEUE = 100;
    const safeSend = (data: string) => {
      if (socket.readyState === 1) {
        try {
          socket.send(data);
        } catch {
          // Ignore send races on closing sockets
        }
      }
    };
    let chunkStream: ChunkStreamState | null = null;
    const pushChunk = (buf: Buffer): boolean => {
      if (!chunkStream) return false;
      if (chunkStream.queue.length >= MAX_CHUNK_QUEUE) {
        safeSend(wsJson({ type: 'error', code: 'STREAM_QUEUE_OVERFLOW', error: 'Audio chunk queue limit exceeded.' }));
        endChunkStream();
        return false;
      }
      chunkStream.queue.push(buf);
      const wake = chunkStream.wake;
      chunkStream.wake = null;
      wake?.();
      return true;
    };
    const endChunkStream = () => {
      if (!chunkStream) return;
      chunkStream.done = true;
      if (chunkStream.timer) clearTimeout(chunkStream.timer);
      chunkStream.timer = null;
      const wake = chunkStream.wake;
      chunkStream.wake = null;
      wake?.();
    };
    async function* chunkGenerator(state: ChunkStreamState): AsyncGenerator<Buffer> {
      for (;;) {
        const next = state.queue.shift();
        if (next) {
          yield next;
          continue;
        }
        if (state.done) return;
        await new Promise<void>((resolve) => {
          state.wake = resolve;
        });
      }
    }
    const sendWsError = (err: unknown) => {
      if (err instanceof ProviderMissingKeyError) {
        safeSend(wsJson({ type: 'error', code: err.code, provider: err.provider, envVar: err.envVar, error: err.message }));
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      const code = message.startsWith('STREAMING_STT_UNSUPPORTED') ? 'STREAMING_STT_UNSUPPORTED' : undefined;
      safeSend(wsJson({ type: 'error', ...(code ? { code } : {}), error: message }));
    };
    socket.on('error', () => {
      endChunkStream();
    });
    socket.on('close', () => {
      endChunkStream();
    });

    socket.on('message', async (raw: unknown) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          type?: string;
          text?: string;
          audioBase64?: string;
          digits?: string;
          lang?: Lang;
          stopLatencyMs?: number;
          heardRatio?: number;
          heardSource?: string;
          vadMs?: number;
          synthesizeTts?: boolean;
          expectedDurationSec?: number;
        };
        if (msg.type === 'audio_stream_start') {
          if (chunkStream) {
            safeSend(wsJson({ type: 'error', code: 'STREAM_ALREADY_ACTIVE', error: 'A streaming audio session is already active on this socket.' }));
            return;
          }
          const state: ChunkStreamState = { queue: [], done: false, wake: null, timer: null };
          chunkStream = state;
          // Safety net: never hold the session turn lock forever on a
          // client that vanishes mid-utterance.
          state.timer = setTimeout(() => endChunkStream(), 60000);
          state.timer.unref?.();
          safeSend(wsJson({ type: 'audio_stream_started' }));
          void (async () => {
            try {
              const res = await orch.handleAudioStream(sessionId, chunkGenerator(state), {
                synthesizeTts: msg.synthesizeTts,
                expectedDurationSec: typeof msg.expectedDurationSec === 'number' && msg.expectedDurationSec > 0 ? msg.expectedDurationSec : undefined,
                onPartial: (text) => {
                  safeSend(wsJson({ type: 'asr_partial', text }));
                },
              });
              const { phoneInbox: _omittedInbox, ...wsTurnPayload } = res;
              safeSend(wsJson({ type: 'turn_result', payload: { ...wsTurnPayload, phoneInbox: [] } }));
            } catch (err) {
              sendWsError(err);
            } finally {
              if (chunkStream === state) chunkStream = null;
              if (state.timer) clearTimeout(state.timer);
            }
          })();
          return;
        }
        if (msg.type === 'audio_chunk' && typeof msg.audioBase64 === 'string') {
          if (!chunkStream) {
            safeSend(wsJson({ type: 'error', code: 'NO_ACTIVE_STREAM', error: 'Send audio_stream_start before audio_chunk.' }));
            return;
          }
          pushChunk(Buffer.from(msg.audioBase64, 'base64'));
          return;
        }
        if (msg.type === 'audio_stream_end') {
          endChunkStream();
          return;
        }
        if (msg.type === 'utterance' && typeof msg.text === 'string') {
          const res = await orch.handleTextTurn(sessionId, msg.text, {
            vadMs: msg.vadMs,
            synthesizeTts: msg.synthesizeTts,
          });
          // Never echo caller simulated SMS inbox codes over the call WebSocket stream
          const { phoneInbox: _omittedInbox, ...wsTurnPayload } = res;
          safeSend(wsJson({ type: 'turn_result', payload: { ...wsTurnPayload, phoneInbox: [] } }));
        } else if (msg.type === 'audio' && typeof msg.audioBase64 === 'string') {
          const res = await orch.handleAudioTurn(sessionId, Buffer.from(msg.audioBase64, 'base64'), {
            vadMs: msg.vadMs,
            synthesizeTts: msg.synthesizeTts,
          });
          const { phoneInbox: _omittedInbox, ...wsTurnPayload } = res;
          safeSend(wsJson({ type: 'turn_result', payload: { ...wsTurnPayload, phoneInbox: [] } }));
        } else if (msg.type === 'keypad' && typeof msg.digits === 'string') {
          const res = await orch.handleKeypad(sessionId, msg.digits, { synthesizeTts: msg.synthesizeTts });
          const { phoneInbox: _omittedInbox, ...wsTurnPayload } = res;
          safeSend(wsJson({ type: 'turn_result', payload: { ...wsTurnPayload, phoneInbox: [] } }));
        } else if (msg.type === 'barge_in') {
          const snap = await orch.recordBargeIn(sessionId, msg.stopLatencyMs, {
            ratio: typeof msg.heardRatio === 'number' ? msg.heardRatio : undefined,
            source: typeof msg.heardSource === 'string' ? msg.heardSource : undefined,
          });
          const { phoneInbox: _omittedInbox, callToken: _omittedToken, ...safeSnapshot } = snap;
          safeSend(wsJson({ type: 'barge_in_ack', payload: { ...safeSnapshot, phoneInbox: [] } }));
        } else if (msg.type === 'language' && (msg.lang === 'en' || msg.lang === 'hi')) {
          const snap = orch.setLanguage(sessionId, msg.lang);
          const { callToken: _omittedWsToken, ...publicSnap } = snap;
          safeSend(wsJson({ type: 'snapshot', payload: { ...publicSnap, phoneInbox: snap.phoneInbox.map((m) => ({ ...m, code: '' })) } }));
        } else {
          safeSend(wsJson({ type: 'error', error: 'UNSUPPORTED_WS_MESSAGE' }));
        }
      } catch (err) {
        if (err instanceof ProviderMissingKeyError) {
          safeSend(
            wsJson({
              type: 'error',
              code: err.code,
              provider: err.provider,
              envVar: err.envVar,
              error: err.message,
            }),
          );
        } else {
          safeSend(
            wsJson({
              type: 'error',
              error: err instanceof Error ? err.message : String(err),
            }),
          );
        }
      }
    });
  });
}
