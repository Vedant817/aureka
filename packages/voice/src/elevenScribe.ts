import { performance } from 'node:perf_hooks';
import { ProviderMissingKeyError, type SttProvider, type SttResult } from './interfaces.ts';
import { fixtureTransport, quotaFetch, UsageBlockedError } from './quotaClient.ts';
import { requireElevenFreeAccount } from './elevenAccount.ts';

/** Accept only bounded mono PCM WAV. Header claims cannot hide additional billable samples. */
export function pcmWavDuration(wav: Buffer): number {
  if (wav.length < 44 || wav.length > 480044 || wav.toString('ascii', 0, 4) !== 'RIFF' ||
      wav.toString('ascii', 8, 12) !== 'WAVE' || wav.readUInt32LE(4) !== wav.length - 8) throw new UsageBlockedError('BLOCKED_AUDIO_FORMAT', 'elevenlabs');
  let offset = 12, bytes = 0, format = false, data = false, rate = 0;
  while (offset + 8 <= wav.length) {
    const name = wav.toString('ascii', offset, offset + 4), size = wav.readUInt32LE(offset + 4);
    offset += 8;
    if (offset + size > wav.length) throw new UsageBlockedError('BLOCKED_AUDIO_FORMAT', 'elevenlabs');
    if (name === 'fmt ') {
      if (format || size < 16 || wav.readUInt16LE(offset) !== 1 || wav.readUInt16LE(offset + 2) !== 1 ||
          wav.readUInt16LE(offset + 14) !== 16 || wav.readUInt16LE(offset + 12) !== 2) throw new UsageBlockedError('BLOCKED_AUDIO_FORMAT', 'elevenlabs');
      rate = wav.readUInt32LE(offset + 4);
      if (![8000, 16000].includes(rate) || wav.readUInt32LE(offset + 8) !== rate * 2) throw new UsageBlockedError('BLOCKED_AUDIO_FORMAT', 'elevenlabs');
      format = true;
    } else if (name === 'data') {
      if (data || size % 2 !== 0) throw new UsageBlockedError('BLOCKED_AUDIO_FORMAT', 'elevenlabs');
      bytes = size; data = true;
    } else if (!['LIST', 'JUNK'].includes(name)) throw new UsageBlockedError('BLOCKED_AUDIO_FORMAT', 'elevenlabs');
    offset += size + (size % 2);
  }
  const duration = bytes / (rate * 2);
  const cap = Number(process.env.ELEVENLABS_AUDIO_SECONDS_CAP ?? 15);
  if (!Number.isFinite(cap) || cap < 0.1 || cap > 15) throw new UsageBlockedError('BLOCKED_CONFIG', 'elevenlabs');
  if (!format || !data || offset !== wav.length || duration < 0.1 || duration > cap) throw new UsageBlockedError('BLOCKED_AUDIO_CAP', 'elevenlabs');
  return duration;
}

/** Batch Scribe after browser VAD, not a claim of streaming ASR. OTP audio is rejected by orchestration before entry. */
export class ElevenLabsScribeProvider implements SttProvider {
  readonly id = 'elevenlabs' as const;
  readonly modeLabel;
  private key: string;
  private base: string;
  constructor(opts: { apiKey?: string; baseUrl?: string } = {}) {
    this.key = (opts.apiKey ?? process.env.ELEVENLABS_API_KEY ?? '').trim();
    this.base = (opts.baseUrl ?? 'https://api.elevenlabs.io').replace(/\/$/, '');
    this.modeLabel = fixtureTransport(this.base) ? 'FIXTURE' as const : 'CLOUD_ELEVENLABS' as const;
  }
  isAvailable() { return this.key ? { ok: true } : { ok: false, missingKey: 'ELEVENLABS_API_KEY' }; }
  async transcribe(wav: Buffer, opts?: { languageCode?: string }): Promise<SttResult> {
    if (!this.key) throw new ProviderMissingKeyError(this.id, 'ELEVENLABS_API_KEY');
    const t0 = performance.now();
    const duration = pcmWavDuration(wav);
    const reservedCredits = Math.ceil(duration * 11); // Policy reservation, not an observed charge or vendor conversion.
    if (!fixtureTransport(this.base)) await requireElevenFreeAccount(this.key, reservedCredits);
    const body = new FormData();
    body.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'utterance.wav');
    body.append('model_id', 'scribe_v2');
    // Opt-in forced language (benchmarks): auto-detection can return the wrong
    // script for gu/pa speech. Default remains auto-detect (no field sent).
    if (opts?.languageCode !== undefined) {
      if (!/^[a-z]{2,3}$/i.test(opts.languageCode)) throw new UsageBlockedError('BLOCKED_CONFIG', 'elevenlabs');
      body.append('language_code', opts.languageCode.toLowerCase());
    }
    body.append('diarize', 'false'); body.append('tag_audio_events', 'false');
    body.append('timestamps_granularity', 'none');
    // No keyterms, transcript editing, speaker-role inference, remote URLs or paid add-ons.
    const response = await quotaFetch(this.id, `${this.base}/v1/speech-to-text`, {
      method: 'POST', headers: { 'xi-api-key': this.key }, body,
    }, reservedCredits);
    if (!response.ok) throw new Error(`ElevenLabs Scribe HTTP ${response.status}`);
    const result = await response.json() as { text?: unknown; language_code?: string; language_probability?: number };
    if (typeof result.text !== 'string') throw new Error('ElevenLabs Scribe returned no transcript');
    return { transcript: result.text, langDetected: result.language_code, langConfidence: result.language_probability,
      latencyMs: performance.now() - t0, modeLabel: this.modeLabel };
  }
}
