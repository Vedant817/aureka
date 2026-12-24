import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { PROJECT_ROOT, writableDirPath } from './quotaClient.ts';

/**
 * Shared disk cache for cloud TTS audio (Sarvam + ElevenLabs), in the same
 * spirit as the long-standing ElevenLabs clip cache in data/tts-cache:
 * repeated bot lines (greetings, OTP prompts, common KB answers) are
 * synthesized once and replayed for free.
 *
 * Key discipline: the cache key mixes EVERY input that changes the audio
 * (provider, origin, model, voice/speaker, language, rate/pace, dict,
 * codec, text) — a key that omits an input serves the wrong clip.
 * Reads are validity-checked (WAV RIFF / MP3 frame sync); corrupt entries
 * count as corruption, are evicted, and refetched.
 * Bounds: AUREKA_TTS_CACHE_MAX files (default 500), oldest-mtime eviction.
 * Disable with AUREKA_TTS_CACHE=0. Stats counters persist in stats.json
 * beside the clips and feed scripts/usage-efficiency-report.mjs.
 */

export interface TtsCacheStats {
  hits: number;
  misses: number;
  hitCharsSaved: number;
  stores: number;
  corrupt: number;
}

export function ttsCacheEnabled(): boolean {
  return process.env.AUREKA_TTS_CACHE !== '0';
}

export function ttsCacheDir(): string {
  return writableDirPath(process.env.AUREKA_TTS_CACHE_DIR ?? path.resolve(PROJECT_ROOT, 'data/tts-cache'));
}

function statsPath(): string {
  return path.join(ttsCacheDir(), 'stats.json');
}

export function readTtsCacheStats(): TtsCacheStats {
  try {
    const parsed = JSON.parse(fs.readFileSync(statsPath(), 'utf8')) as Partial<TtsCacheStats>;
    return {
      hits: parsed.hits ?? 0,
      misses: parsed.misses ?? 0,
      hitCharsSaved: parsed.hitCharsSaved ?? 0,
      stores: parsed.stores ?? 0,
      corrupt: parsed.corrupt ?? 0,
    };
  } catch {
    return { hits: 0, misses: 0, hitCharsSaved: 0, stores: 0, corrupt: 0 };
  }
}

function writeJsonAtomic(target: string, value: unknown): void {
  const tmp = `${target}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, target);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export function recordTtsCacheEvent(kind: 'hit' | 'miss' | 'corrupt', chars = 0): void {
  try {
    const dir = ttsCacheDir();
    fs.mkdirSync(dir, { recursive: true });
    const stats = readTtsCacheStats();
    if (kind === 'hit') {
      stats.hits++;
      stats.hitCharsSaved += chars;
    } else if (kind === 'miss') {
      stats.misses++;
    } else {
      stats.corrupt++;
    }
    writeJsonAtomic(statsPath(), stats);
  } catch {
    // Telemetry is best-effort; never fail a turn for counters.
  }
}

export function ttsCacheKey(parts: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function looksValid(buf: Buffer, ext: string): boolean {
  if (buf.length < 8) return false;
  if (ext === 'wav') {
    return buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE';
  }
  // mp3: ID3 tag or MPEG frame sync (11 sync bits).
  if (buf.toString('ascii', 0, 3) === 'ID3') return true;
  return buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
}

export function readTtsCache(key: string, ext: string): Buffer | null {
  const file = path.join(ttsCacheDir(), `${key}.${ext}`);
  try {
    const buf = fs.readFileSync(file);
    if (!looksValid(buf, ext)) {
      try { fs.unlinkSync(file); } catch { /* eviction best-effort */ }
      recordTtsCacheEvent('corrupt');
      return null;
    }
    return buf;
  } catch {
    return null;
  }
}

export function writeTtsCache(key: string, ext: string, buf: Buffer): void {
  try {
    const dir = ttsCacheDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${key}.${ext}`);
    const tmp = `${file}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(tmp, buf, { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, file);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
    const stats = readTtsCacheStats();
    stats.stores++;
    writeJsonAtomic(statsPath(), stats);
    pruneTtsCache();
  } catch {
    // Cache writes are best-effort; audio still reaches the caller.
  }
}

function pruneTtsCache(): void {
  try {
    const max = Math.max(10, Number(process.env.AUREKA_TTS_CACHE_MAX ?? 500));
    const dir = ttsCacheDir();
    const files = fs.readdirSync(dir)
      .filter((f) => f.endsWith('.wav') || f.endsWith('.mp3'))
      .map((f) => ({ f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => a.mtime - b.mtime);
    let excess = files.length - max;
    for (const { f } of files) {
      if (excess <= 0) break;
      try { fs.unlinkSync(path.join(dir, f)); excess--; } catch { /* best-effort */ }
    }
  } catch {
    // Best-effort.
  }
}
