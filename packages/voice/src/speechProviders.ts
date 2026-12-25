import { performance } from 'node:perf_hooks';
import { ElevenLabsTtsProvider } from './elevenLabs.ts';
import { COMPRESSED_AUDIO_BYTES_CAP, ElevenLabsScribeProvider, sniffAudioContainer } from './elevenScribe.ts';
import { quotaFetch, quotaFetchStream } from './quotaClient.ts';
import { readTtsCache, recordTtsCacheEvent, ttsCacheEnabled, ttsCacheKey, writeTtsCache } from './ttsCache.ts';
import {
  ProviderMissingKeyError,
  type SpeechProviderId,
  type SttProvider,
  type SttResult,
  type TtsProvider,
  type TtsResult,
} from './interfaces.ts';

const DEFAULT_KEYTERMS = [
  'AU Small Finance Bank',
  'BSBDA',
  'Vikaas',
  'Royale',
  'RuPay',
  'ECOM',
  'POS',
  'ATM',
  'FD',
  'EMI',
  'foreclose',
];

export class SarvamSttProvider implements SttProvider {
  readonly id: SpeechProviderId = 'sarvam';
  readonly modeLabel = 'CLOUD_SARVAM' as const;
  protected apiKey: string;
  protected baseUrl: string;
  protected model: string;
  protected mode: string;

  constructor(opts: { apiKey?: string; baseUrl?: string; model?: string; mode?: string } = {}) {
    this.apiKey = (opts.apiKey ?? process.env.SARVAM_API_KEY ?? '').trim();
    this.baseUrl = (opts.baseUrl ?? process.env.SARVAM_BASE_URL ?? 'https://api.sarvam.ai').replace(/\/+$/, '');
    this.model = opts.model ?? process.env.SARVAM_STT_MODEL ?? 'saaras:v4';
    this.mode = opts.mode ?? process.env.SARVAM_STT_MODE ?? 'codemix';
  }

  isAvailable() {
    return this.apiKey ? { ok: true } : { ok: false, missingKey: 'SARVAM_API_KEY' };
  }

  async transcribe(wavBuf: Buffer, opts: { lang?: string; mode?: string; keyterms?: string[] } = {}): Promise<SttResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError('sarvam', 'SARVAM_API_KEY');
    // Label by actual container (phones send AAC/MP4, browsers WebM); the
    // legacy path sent everything as clip.wav. WAV keeps its exact formula;
    // compressed uploads are byte-capped and unit-estimated at a 32 kbps
    // floor (bytes/4000 s), capped at the 15 s policy ceiling.
    const container = sniffAudioContainer(wavBuf);
    let fileName = 'clip.wav';
    let mimeType = 'audio/wav';
    let units = Math.max(1, wavBuf.length / 32000) * 0.59;
    if (container === 'mp4' || container === 'webm' || container === 'mp3') {
      if (wavBuf.length > COMPRESSED_AUDIO_BYTES_CAP) throw new Error(`Sarvam STT audio exceeds ${COMPRESSED_AUDIO_BYTES_CAP}-byte cap`);
      fileName = container === 'mp4' ? 'clip.m4a' : container === 'webm' ? 'clip.webm' : 'clip.mp3';
      mimeType = container === 'mp4' ? 'audio/mp4' : container === 'webm' ? 'audio/webm' : 'audio/mpeg';
      units = Math.max(1, Math.min(15, wavBuf.length / 4000)) * 0.59;
    }
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(wavBuf)], { type: mimeType }), fileName);
    fd.append('model', this.model);
    fd.append('mode', opts.mode ?? this.mode);
    if (opts.lang) fd.append('language_code', opts.lang);
    fd.append('keyterms', JSON.stringify(opts.keyterms ?? DEFAULT_KEYTERMS));

    const t0 = performance.now();
    const res = await quotaFetch(this.id, `${this.baseUrl}/speech-to-text`, {
      method: 'POST',
      headers: { 'api-subscription-key': this.apiKey },
      body: fd,
    }, units);
    const latencyMs = performance.now() - t0;
    if (!res.ok) {
      throw new Error(`Sarvam STT HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const json = (await res.json()) as {
      transcript?: string;
      language_code?: string | null;
      language_probability?: number | null;
    };
    return {
      transcript: json.transcript ?? '',
      langDetected: json.language_code ?? undefined,
      langConfidence: json.language_probability ?? undefined,
      latencyMs,
      modeLabel: this.modeLabel,
    };
  }
}

export class SarvamTtsProvider implements TtsProvider {
  readonly id: SpeechProviderId = 'sarvam';
  readonly modeLabel = 'CLOUD_SARVAM' as const;
  private apiKey: string;
  private baseUrl: string;
  private model: string;
  private speaker: string;

  private dictId: string;
  private inflight = new Map<string, Promise<TtsResult>>();

  constructor(opts: { apiKey?: string; baseUrl?: string; model?: string; speaker?: string; dictId?: string } = {}) {
    this.apiKey = (opts.apiKey ?? process.env.SARVAM_API_KEY ?? '').trim();
    this.baseUrl = (opts.baseUrl ?? process.env.SARVAM_BASE_URL ?? 'https://api.sarvam.ai').replace(/\/+$/, '');
    this.model = opts.model ?? process.env.SARVAM_TTS_MODEL ?? 'bulbul:v4-flash';
    this.speaker = opts.speaker ?? process.env.SARVAM_TTS_SPEAKER ?? '';
    this.dictId = (opts.dictId ?? process.env.SARVAM_PRONUNCIATION_DICT_ID ?? '').trim();
  }

  isAvailable() {
    return this.apiKey ? { ok: true } : { ok: false, missingKey: 'SARVAM_API_KEY' };
  }

  async synthesize(text: string, opts: { lang: 'en-IN' | 'hi-IN'; speaker?: string; sampleRate?: number; rate?: number }): Promise<TtsResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError('sarvam', 'SARVAM_API_KEY');
    const body: Record<string, unknown> = {
      text,
      language_code: opts.lang,
      model: this.model,
      speech_sample_rate: opts.sampleRate ?? 16000,
    };
    // Bulbul pace (0.5-2.0) is the documented speed control; map the
    // generic rate opt to it instead of silently dropping simple-mode slowing.
    if (opts.rate !== undefined) body.pace = Math.min(2.0, Math.max(0.5, opts.rate));
    const spk = opts.speaker || this.speaker;
    if (spk) body.speaker = spk;
    const dictId = this.dictId;
    if (dictId) body.dict_id = dictId;

    const cacheKey = ttsCacheEnabled()
      ? ttsCacheKey({
          provider: 'sarvam', origin: new URL(this.baseUrl).origin, model: this.model,
          speaker: spk, lang: opts.lang, pace: body.pace ?? null, dictId: dictId || '',
          sampleRate: body.speech_sample_rate, codec: 'wav-rest', text,
        })
      : null;
    if (cacheKey) {
      const cached = readTtsCache(cacheKey, 'wav');
      if (cached) {
        recordTtsCacheEvent('hit', text.length);
        return {
          audioBase64: cached.toString('base64'),
          mimeType: 'audio/wav',
          latencyMs: 0,
          ...(opts.rate !== undefined ? { rate: body.pace as number } : {}),
          modeLabel: this.modeLabel,
        };
      }
      const pending = this.inflight.get(cacheKey);
      if (pending) {
        const shared = await pending;
        recordTtsCacheEvent('hit', text.length);
        return shared;
      }
    }
    const fetchOnce = (async (): Promise<TtsResult> => {
    const t0 = performance.now();
    const res = await quotaFetch(this.id, `${this.baseUrl}/text-to-speech`, {
      method: 'POST',
      headers: { 'api-subscription-key': this.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }, undefined, text.length);
    const latencyMs = performance.now() - t0;
    if (!res.ok) {
      throw new Error(`Sarvam TTS HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const json = (await res.json()) as { audios?: string[] };
    if (!json.audios?.[0]) throw new Error('Sarvam TTS returned no audio payload');
    const result: TtsResult = {
      audioBase64: json.audios[0],
      mimeType: 'audio/wav',
      latencyMs,
      ...(opts.rate !== undefined ? { rate: body.pace as number } : {}),
      modeLabel: this.modeLabel,
    };
    if (cacheKey) {
      recordTtsCacheEvent('miss', text.length);
      writeTtsCache(cacheKey, 'wav', Buffer.from(json.audios[0], 'base64'));
    }
    return result;
    })();
    if (!cacheKey) return fetchOnce;
    this.inflight.set(cacheKey, fetchOnce);
    try {
      return await fetchOnce;
    } finally {
      this.inflight.delete(cacheKey);
    }
  }

  /**
   * Streaming TTS (POST /text-to-speech/stream): raw audio arrives as a
   * chunked response; firstByteMs measures playback-readiness latency.
   * Same ledger accounting as synthesize (characters-based).
   */
  async synthesizeStream(
    text: string,
    opts: { lang: 'en-IN' | 'hi-IN'; speaker?: string; sampleRate?: number; rate?: number; codec?: string; dictId?: string; onChunk?: (chunkBase64: string) => void },
  ): Promise<import('./interfaces.ts').TtsStreamResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError('sarvam', 'SARVAM_API_KEY');
    const codec = opts.codec ?? 'mp3';
    const body: Record<string, unknown> = {
      text,
      language_code: opts.lang,
      model: this.model,
      speech_sample_rate: opts.sampleRate ?? 16000,
      output_audio_codec: codec,
    };
    if (opts.rate !== undefined) body.pace = Math.min(2.0, Math.max(0.5, opts.rate));
    const spk = opts.speaker || this.speaker;
    if (spk) body.speaker = spk;
    const dictId = opts.dictId || this.dictId;
    if (dictId) body.dict_id = dictId;

    const streamExt = codec === 'wav' ? 'wav' : 'mp3';
    const streamKey = ttsCacheEnabled()
      ? ttsCacheKey({
          provider: 'sarvam', origin: new URL(this.baseUrl).origin, model: this.model,
          speaker: spk, lang: opts.lang, pace: body.pace ?? null, dictId: dictId || '',
          sampleRate: body.speech_sample_rate, codec: `stream-${codec}`, text,
        })
      : null;
    if (streamKey) {
      const cached = readTtsCache(streamKey, streamExt);
      if (cached) {
        recordTtsCacheEvent('hit', text.length);
        const t0c = performance.now();
        const chunksBase64: string[] = [];
        for (let off = 0; off < cached.length; off += 16384) {
          const part = cached.subarray(off, off + 16384).toString('base64');
          chunksBase64.push(part);
          opts.onChunk?.(part);
        }
        return {
          chunksBase64,
          mimeType: codec === 'wav' ? 'audio/wav' : 'audio/mpeg',
          firstByteMs: performance.now() - t0c,
          latencyMs: performance.now() - t0c,
        };
      }
    }

    const t0 = performance.now();
    const res = await quotaFetchStream(this.id, `${this.baseUrl}/text-to-speech/stream`, {
      method: 'POST',
      headers: { 'api-subscription-key': this.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }, undefined, text.length);
    if (!res.ok) {
      throw new Error(`Sarvam TTS stream HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    if (!res.body) throw new Error('Sarvam TTS stream returned no body');
    const chunksBase64: string[] = [];
    let firstByteMs = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.length > 0) {
        if (firstByteMs === 0) firstByteMs = performance.now() - t0;
        const chunkB64 = Buffer.from(value).toString('base64');
        chunksBase64.push(chunkB64);
        opts.onChunk?.(chunkB64);
      }
    }
    if (streamKey) {
      recordTtsCacheEvent('miss', text.length);
      writeTtsCache(streamKey, streamExt, Buffer.concat(chunksBase64.map((c) => Buffer.from(c, 'base64'))));
    }
    return {
      chunksBase64,
      mimeType: codec === 'wav' ? 'audio/wav' : 'audio/mpeg',
      firstByteMs,
      latencyMs: performance.now() - t0,
    };
  }
}

export class OpenAiCompatSttProvider implements SttProvider {
  readonly id: SpeechProviderId = 'openai_compatible';
  readonly modeLabel = 'CLOUD_OPENAI_COMPAT' as const;
  private apiKey: string;
  private baseUrl: string;
  private model: string;

  constructor(opts: { apiKey?: string; baseUrl?: string; model?: string } = {}) {
    this.apiKey = (opts.apiKey ?? process.env.OPENAI_API_KEY ?? '').trim();
    this.baseUrl = (opts.baseUrl ?? process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
    this.model = opts.model ?? process.env.OPENAI_STT_MODEL ?? 'whisper-1';
  }

  isAvailable() {
    return this.apiKey ? { ok: true } : { ok: false, missingKey: 'OPENAI_API_KEY' };
  }

  async transcribe(wavBuf: Buffer, opts: { lang?: string } = {}): Promise<SttResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError('openai_compatible', 'OPENAI_API_KEY');
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(wavBuf)], { type: 'audio/wav' }), 'clip.wav');
    fd.append('model', this.model);
    if (opts.lang) fd.append('language', opts.lang.slice(0, 2));

    const t0 = performance.now();
    const res = await quotaFetch(this.id, `${this.baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: fd,
    });
    const latencyMs = performance.now() - t0;
    if (!res.ok) {
      throw new Error(`OpenAI STT HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const json = (await res.json()) as { text?: string; language?: string };
    return {
      transcript: json.text ?? '',
      langDetected: json.language,
      latencyMs,
      modeLabel: this.modeLabel,
    };
  }
}

export class OpenAiCompatTtsProvider implements TtsProvider {
  readonly id: SpeechProviderId = 'openai_compatible';
  readonly modeLabel = 'CLOUD_OPENAI_COMPAT' as const;
  private apiKey: string;
  private baseUrl: string;
  private model: string;

  constructor(opts: { apiKey?: string; baseUrl?: string; model?: string } = {}) {
    this.apiKey = (opts.apiKey ?? process.env.OPENAI_API_KEY ?? '').trim();
    this.baseUrl = (opts.baseUrl ?? process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
    this.model = opts.model ?? process.env.OPENAI_TTS_MODEL ?? 'gpt-4o-mini-tts';
  }

  isAvailable() {
    return this.apiKey ? { ok: true } : { ok: false, missingKey: 'OPENAI_API_KEY' };
  }

  async synthesize(text: string, opts: { rate?: number } = {}): Promise<TtsResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError('openai_compatible', 'OPENAI_API_KEY');
    const t0 = performance.now();
    const res = await quotaFetch(this.id, `${this.baseUrl}/audio/speech`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.model,
        voice: 'alloy',
        input: text,
        response_format: 'wav',
        ...(typeof opts.rate === 'number' ? { speed: opts.rate } : {}),
      }),
    });
    const latencyMs = performance.now() - t0;
    if (!res.ok) {
      throw new Error(`OpenAI TTS HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return {
      audioBase64: buf.toString('base64'),
      mimeType: 'audio/wav',
      latencyMs,
      modeLabel: this.modeLabel,
    };
  }
}

export class OfflineBrowserSttProvider implements SttProvider {
  readonly id: SpeechProviderId = 'browser_local';
  readonly modeLabel = 'OFFLINE_DEV' as const;

  isAvailable() {
    return { ok: true };
  }

  async transcribe(): Promise<SttResult> {
    throw new ProviderMissingKeyError(
      'browser_local',
      'SARVAM_API_KEY',
      'Offline browser_local STT relies on browser Web SpeechRecognition transcripts on the client; server-side WAV transcription requires SARVAM_API_KEY or OPENAI_API_KEY.',
    );
  }
}

export class OfflineBrowserTtsProvider implements TtsProvider {
  readonly id: SpeechProviderId = 'browser_local';
  readonly modeLabel = 'OFFLINE_DEV' as const;

  isAvailable() {
    return { ok: true };
  }

  async synthesize(_text?: string, opts?: { lang?: string; rate?: number }): Promise<TtsResult> {
    const rate = typeof opts?.rate === 'number' ? opts.rate : undefined;
    return {
      audioBase64: '',
      mimeType: 'audio/x-browser-speech',
      latencyMs: 0,
      firstByteMs: 0,
      modeLabel: this.modeLabel,
      isSilentOffline: true,
      ...(rate !== undefined ? { rate } : {}),
    };
  }
}

export function createSpeechProviders(id: SpeechProviderId): { stt: SttProvider; tts: TtsProvider } {
  switch (id) {
    case 'elevenlabs':
      return { stt: new ElevenLabsScribeProvider(), tts: new ElevenLabsTtsProvider() };
    case 'sarvam':
      return { stt: new SarvamSttProvider(), tts: new SarvamTtsProvider() };
    case 'openai_compatible':
      return { stt: new OpenAiCompatSttProvider(), tts: new OpenAiCompatTtsProvider() };
    case 'browser_local':
      return { stt: new OfflineBrowserSttProvider(), tts: new OfflineBrowserTtsProvider() };
  }
}
