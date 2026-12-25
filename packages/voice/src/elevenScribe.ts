import { performance } from 'node:perf_hooks';
import { ProviderMissingKeyError, type SttProvider, type SttResult } from './interfaces.ts';
import { fixtureTransport, quotaFetch, UsageBlockedError } from './quotaClient.ts';
import { requireElevenFreeAccount } from './elevenAccount.ts';

export type AudioContainer = 'wav' | 'mp4' | 'webm' | 'mp3';

/** Magic-byte container sniff. WAV stays on the strict byte-exact path below;
 *  compressed containers (phones record AAC-in-MP4, browsers WebM) cannot be
 *  duration-verified by header, so they are byte-capped and reserved at the
 *  full seconds cap instead (see ElevenLabsScribeProvider.transcribe). */
export function sniffAudioContainer(buf: Buffer): AudioContainer | null {
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  if (buf.length >= 8 && buf.toString('ascii', 4, 8) === 'ftyp') return 'mp4';
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm';
  if (buf.length >= 3 && buf.toString('ascii', 0, 3) === 'ID3') return 'mp3';
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return 'mp3';
  return null;
}

/** Byte cap for compressed uploads: 1 MiB bounds worst-case vendor-billable
 *  seconds even at low bitrates, and comfortably fits a 15 s phone recording
 *  (AAC 128 kbps ≈ 240 KB). */
export const COMPRESSED_AUDIO_BYTES_CAP = 1_048_576;

export function audioSecondsCap(): number {
  const cap = Number(process.env.ELEVENLABS_AUDIO_SECONDS_CAP ?? 15);
  if (!Number.isFinite(cap) || cap < 0.1 || cap > 15) throw new UsageBlockedError('BLOCKED_CONFIG', 'elevenlabs');
  return cap;
}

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
  const cap = audioSecondsCap();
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
    const container = sniffAudioContainer(wav);
    let duration: number;
    let fileName = 'utterance.wav';
    let mimeType = 'audio/wav';
    if (container === 'wav') {
      duration = pcmWavDuration(wav);
    } else if (container) {
      // Compressed upload (phone AAC/MP4, browser WebM, MP3): duration is not
      // header-verifiable, so cap bytes and reserve the full seconds cap.
      // The reservation is a policy hold, never an observed charge.
      if (wav.length > COMPRESSED_AUDIO_BYTES_CAP) throw new UsageBlockedError('BLOCKED_AUDIO_CAP', 'elevenlabs');
      duration = audioSecondsCap();
      if (container === 'mp4') { fileName = 'utterance.m4a'; mimeType = 'audio/mp4'; }
      if (container === 'webm') { fileName = 'utterance.webm'; mimeType = 'audio/webm'; }
      if (container === 'mp3') { fileName = 'utterance.mp3'; mimeType = 'audio/mpeg'; }
    } else {
      throw new UsageBlockedError('BLOCKED_AUDIO_FORMAT', 'elevenlabs');
    }
    const reservedCredits = Math.ceil(duration * 11); // Policy reservation, not an observed charge or vendor conversion.
    if (!fixtureTransport(this.base)) await requireElevenFreeAccount(this.key, reservedCredits);
    const body = new FormData();
    body.append('file', new Blob([new Uint8Array(wav)], { type: mimeType }), fileName);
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
