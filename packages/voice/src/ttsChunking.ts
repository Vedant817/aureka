import type { TtsProvider, TtsResult } from './interfaces.ts';

/**
 * I01 sentence-level TTS chunking. Additive: the default synthesize path is
 * unchanged. First-byte time is the first chunk's firstByteMs when the
 * provider reports it, otherwise the time until that chunk's synthesize resolves.
 * This does not open a live provider call by itself.
 */
export function splitSentences(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?।])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length > 0) return parts;
  const trimmed = text.trim();
  return trimmed ? [trimmed] : [];
}

export interface SentenceChunkTiming {
  index: number;
  chars: number;
  firstByteMs: number;
  latencyMs: number;
}

export async function synthesizeSentenceChunks(
  provider: Pick<TtsProvider, 'synthesize'>,
  text: string,
  opts: { lang: string; speaker?: string; sampleRate?: number; rate?: number },
  now: () => number = () => performance.now(),
): Promise<{ chunks: TtsResult[]; timings: SentenceChunkTiming[]; firstByteMs: number; sentenceCount: number }> {
  const sentences = splitSentences(text);
  const started = now();
  const chunks: TtsResult[] = [];
  const timings: SentenceChunkTiming[] = [];
  for (let index = 0; index < sentences.length; index++) {
    const sentence = sentences[index] ?? '';
    const chunkStart = now();
    const result = await provider.synthesize(sentence, opts);
    const providerFirst = typeof result.firstByteMs === 'number' && Number.isFinite(result.firstByteMs)
      ? result.firstByteMs
      : now() - chunkStart;
    const firstByteMs = index === 0 ? providerFirst : (chunkStart - started) + providerFirst;
    chunks.push(result);
    timings.push({ index, chars: sentence.length, firstByteMs, latencyMs: result.latencyMs });
  }
  return {
    chunks,
    timings,
    firstByteMs: timings[0]?.firstByteMs ?? 0,
    sentenceCount: sentences.length,
  };
}

/**
 * Concatenates same-format 44-byte-header WAV base64 chunks into one WAV.
 * Returns null when formats differ or headers are non-standard, so callers
 * can fall back instead of emitting corrupt audio.
 */
export function concatWavBase64(chunks: string[]): string | null {
  if (chunks.length === 0) return null;
  const bufs = chunks.map((c) => Buffer.from(c, 'base64'));
  const datas: Buffer[] = [];
  for (const buf of bufs) {
    if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
    const dataTag = buf.indexOf('data');
    if (dataTag !== 36) return null;
    datas.push(buf.subarray(44));
  }
  const fmtId = bufs[0].subarray(0, 36);
  for (const buf of bufs.slice(1)) {
    if (!buf.subarray(0, 36).equals(fmtId)) return null;
  }
  const totalData = datas.reduce((n, d) => n + d.length, 0);
  const header = Buffer.from(bufs[0].subarray(0, 44));
  header.writeUInt32LE(36 + totalData, 4);
  header.writeUInt32LE(totalData, 40);
  return Buffer.concat([header, ...datas]).toString('base64');
}
