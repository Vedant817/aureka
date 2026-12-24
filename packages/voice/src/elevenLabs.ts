import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { scrub } from '@aureka/gateway';
import { ProviderMissingKeyError, type TtsProvider, type TtsResult } from './interfaces.ts';
import { fixtureTransport, PROJECT_ROOT, quotaFetch, UsageBlockedError, writableDirPath } from './quotaClient.ts';
import { requireElevenFreeAccount } from './elevenAccount.ts';
import { recordTtsCacheEvent, ttsCacheEnabled } from './ttsCache.ts';

/** TTS only. No Agents workflow or ASR is given authority over the policy gateway. */
export class ElevenLabsTtsProvider implements TtsProvider {
  readonly id = 'elevenlabs' as const;
  readonly modeLabel;
  private key: string;
  private voice: string;
  private model: string;
  private base: string;
  private cache: string;
  constructor(opts: { apiKey?: string; voiceId?: string; model?: string; baseUrl?: string; cacheDir?: string } = {}) {
    this.key = (opts.apiKey ?? process.env.ELEVENLABS_API_KEY ?? '').trim();
    this.voice = opts.voiceId ?? (process.env.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb'); // Current skill's free premade George voice.
    this.model = opts.model ?? process.env.ELEVENLABS_MODEL_ID ?? 'eleven_flash_v2_5';
    this.base = (opts.baseUrl ?? 'https://api.elevenlabs.io').replace(/\/$/, '');
    this.cache = opts.cacheDir ? writableDirPath(opts.cacheDir) : writableDirPath(path.resolve(PROJECT_ROOT, 'data/tts-cache'));
    this.modeLabel = fixtureTransport(this.base) ? 'FIXTURE' as const : 'CLOUD_ELEVENLABS' as const;
  }
  isAvailable() {
    if (!this.key) return { ok: false, missingKey: 'ELEVENLABS_API_KEY' };
    if (!this.voice) return { ok: false, missingKey: 'ELEVENLABS_VOICE_ID' };
    return { ok: true };
  }
  async synthesize(text: string, opts: { lang: string; rate?: number }): Promise<TtsResult> {
    const available = this.isAvailable();
    if (!available.ok) throw new ProviderMissingKeyError(this.id, available.missingKey!);
    if (!['eleven_flash_v2_5', 'eleven_multilingual_v2'].includes(this.model)) throw new UsageBlockedError('BLOCKED_MODEL', this.id);
    // Defense in depth. Call orchestration separately requires approved output, never a draft/caller string.
    const safe = scrub(text, { otpOutstanding: false }).text;
    const lang = opts.lang.slice(0, 2);
    const rate = typeof opts.rate === 'number' && opts.rate >= 0.7 && opts.rate <= 1.2 ? Math.round(opts.rate * 100) / 100 : undefined;
    // Keep the historical cache key when rate is omitted so existing clips still hit.
    const voiceSettings = {
      stability: 0.55,
      similarity_boost: 0.78,
      style: 0.15,
      use_speaker_boost: true,
      ...(rate !== undefined ? { speed: rate } : {}),
    };
    const digest = createHash('sha256').update(JSON.stringify(
      rate === undefined
        ? [new URL(this.base).origin, this.voice, this.model, lang, safe]
        : [new URL(this.base).origin, this.voice, this.model, lang, safe, rate],
    )).digest('hex');
    const file = path.join(this.cache, digest + '.mp3');
    const t0 = performance.now();
    let audio: Buffer;
    let firstByteMs: number | undefined, byteSource: 'HTTP_BODY' | 'DISK_CACHE';
    if (ttsCacheEnabled() && fs.existsSync(file)) { audio = fs.readFileSync(file); firstByteMs = performance.now() - t0; byteSource = 'DISK_CACHE'; recordTtsCacheEvent('hit', safe.length); }
    else {
      if (!fixtureTransport(this.base)) {
        await requireElevenFreeAccount(this.key, safe.length);
      }
      const requestOffsetMs = performance.now() - t0;
      const doRequest = (model: string) => quotaFetch(this.id, `${this.base}/v1/text-to-speech/${encodeURIComponent(this.voice)}?output_format=mp3_44100_128`, {
        method: 'POST', headers: { 'xi-api-key': this.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: safe,
          model_id: model,
          ...(model === 'eleven_flash_v2_5' ? { language_code: lang } : {}),
          voice_settings: voiceSettings,
        }),
      }, safe.length, safe.length); // Conservative 1 credit/UTF-16 character; API Flash published 0.5.
      let response = await doRequest(this.model);
      // Some language_codes are rejected by Flash (HTTP 400, observed for mr-IN on
      // 11 Dec 2026). Generically retry once on the multilingual model, which
      // auto-detects language, instead of failing the turn.
      if (!response.ok && response.status === 400 && this.model === 'eleven_flash_v2_5') {
        await response.body?.cancel().catch(() => {});
        // Respect the ledger's 1000 ms min-interval so the retry cannot self-block on BLOCKED_RATE.
        if (!fixtureTransport(this.base)) await new Promise((r) => setTimeout(r, 1100));
        response = await doRequest('eleven_multilingual_v2');
      }
      if (!response.ok) throw new Error(`ElevenLabs TTS HTTP ${response.status}`);
      const header = response.headers.get('x-aureka-first-byte-ms');
      if (header !== null && Number.isFinite(Number(header))) firstByteMs = requestOffsetMs + Number(header);
      byteSource = 'HTTP_BODY';
      recordTtsCacheEvent('miss', safe.length);
      audio = Buffer.from(await response.arrayBuffer());
      if (!audio.length) throw new Error('ElevenLabs returned empty audio');
      if (ttsCacheEnabled()) {
        try {
          fs.mkdirSync(this.cache, { recursive: true });
          const temporary = file + '.' + randomUUID() + '.tmp';
          try {
            fs.writeFileSync(temporary, audio, { mode: 0o600, flag: 'wx' });
            fs.renameSync(temporary, file);
          } finally { fs.rmSync(temporary, { force: true }); }
        } catch {
          // Cache writes are best-effort; already-synthesized audio still reaches the caller.
        }
      }
    }
    return { audioBase64: audio.toString('base64'), mimeType: 'audio/mpeg', latencyMs: performance.now() - t0, firstByteMs, byteSource, modeLabel: this.modeLabel, ...(rate !== undefined ? { rate } : {}) };
  }
}
