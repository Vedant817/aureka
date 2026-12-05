import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { scrub } from '@aureka/gateway';
import { ProviderMissingKeyError, type TtsProvider, type TtsResult } from './interfaces.ts';
import { fixtureTransport, PROJECT_ROOT, quotaFetch, UsageBlockedError } from './quotaClient.ts';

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
    this.cache = opts.cacheDir ?? path.resolve(PROJECT_ROOT, 'data/tts-cache');
    this.modeLabel = fixtureTransport(this.base) ? 'FIXTURE' as const : 'CLOUD_ELEVENLABS' as const;
  }
  isAvailable() {
    if (!this.key) return { ok: false, missingKey: 'ELEVENLABS_API_KEY' };
    if (!this.voice) return { ok: false, missingKey: 'ELEVENLABS_VOICE_ID' };
    return { ok: true };
  }
  async synthesize(text: string, opts: { lang: 'en-IN' | 'hi-IN' }): Promise<TtsResult> {
    const available = this.isAvailable();
    if (!available.ok) throw new ProviderMissingKeyError(this.id, available.missingKey!);
    if (!['eleven_flash_v2_5', 'eleven_multilingual_v2'].includes(this.model)) throw new UsageBlockedError('BLOCKED_MODEL', this.id);
    // Defense in depth. Call orchestration separately requires approved output, never a draft/caller string.
    const safe = scrub(text, { otpOutstanding: false }).text;
    const lang = opts.lang.slice(0, 2);
    const digest = createHash('sha256').update(JSON.stringify([new URL(this.base).origin, this.voice, this.model, lang, safe])).digest('hex');
    const file = path.join(this.cache, digest + '.mp3');
    const t0 = performance.now();
    let audio: Buffer;
    if (fs.existsSync(file)) audio = fs.readFileSync(file);
    else {
      if (!fixtureTransport(this.base)) {
        const proofFile = path.resolve(PROJECT_ROOT, 'data/elevenlabs-account.json');
        if (!fs.existsSync(proofFile)) throw new UsageBlockedError('BLOCKED_BILLING', this.id);
        const proof = JSON.parse(fs.readFileSync(proofFile, 'utf8'));
        const bound = createHash('sha256').update(this.key).digest('hex');
        const age = Date.now() - Date.parse(proof.recordedAt);
        if (proof.status !== 'VERIFIED_FREE' || proof.tier !== 'free' || proof.noOverage !== true || proof.credentialFingerprint !== bound || !Number.isFinite(age) || age < 0 || age > 60000 || !Number.isFinite(proof.remaining) || proof.remaining < safe.length) throw new UsageBlockedError('BLOCKED_BILLING', this.id);
      }
      const response = await quotaFetch(this.id, `${this.base}/v1/text-to-speech/${encodeURIComponent(this.voice)}?output_format=mp3_44100_128`, {
        method: 'POST', headers: { 'xi-api-key': this.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: safe, model_id: this.model, ...(this.model === 'eleven_flash_v2_5' ? { language_code: lang } : {}) }),
      }, safe.length, safe.length); // Conservative 1 credit/UTF-16 character; API Flash published 0.5.
      if (!response.ok) throw new Error(`ElevenLabs TTS HTTP ${response.status}`);
      audio = Buffer.from(await response.arrayBuffer());
      if (!audio.length) throw new Error('ElevenLabs returned empty audio');
      fs.mkdirSync(this.cache, { recursive: true });
      const temporary = file + '.' + randomUUID() + '.tmp';
      try {
        fs.writeFileSync(temporary, audio, { mode: 0o600, flag: 'wx' });
        fs.renameSync(temporary, file);
      } finally { fs.rmSync(temporary, { force: true }); }
    }
    return { audioBase64: audio.toString('base64'), mimeType: 'audio/mpeg', latencyMs: performance.now() - t0, modeLabel: this.modeLabel };
  }
}
