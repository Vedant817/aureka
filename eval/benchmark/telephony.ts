// Node PCM WAV helpers and synthetic probes for the telephony benchmark.

export { degradeToTelephony, mulawDecodeSample, mulawEncodeSample, mulberry32, resample } from '../../packages/voice/src/telephony.ts';

export function parseWav(buf: Buffer): { rate: number; samples: Float32Array } {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('not a RIFF/WAVE file');
  }
  let pos = 12;
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  let data: Buffer | null = null;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    let size = buf.readUInt32LE(pos + 4);
    const start = pos + 8;
    if (id === 'fmt ') {
      fmt = {
        format: buf.readUInt16LE(start),
        channels: buf.readUInt16LE(start + 2),
        rate: buf.readUInt32LE(start + 4),
        bits: buf.readUInt16LE(start + 14),
      };
    }
    if (id === 'data') {
      if (start + size > buf.length) size = buf.length - start;
      data = buf.subarray(start, start + size);
      break;
    }
    pos = start + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('WAV missing fmt or data chunk');
  if (fmt.format !== 1 || fmt.bits !== 16) {
    throw new Error(`need 16-bit PCM WAV, got format=${fmt.format} bits=${fmt.bits}`);
  }
  const n = Math.floor(data.length / 2 / fmt.channels);
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < fmt.channels; c++) s += data.readInt16LE((i * fmt.channels + c) * 2);
    samples[i] = s / fmt.channels / 32768;
  }
  return { rate: fmt.rate, samples };
}

export function encodeWav(samples: Float32Array, rate: number): Buffer {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + samples.length * 2, 4);
  out.write('WAVE', 8);
  out.write('fmt ', 12);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  }
  return out;
}

export function seedFrom(str: string): number {
  let h = 2166136261;
  for (const c of str) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Generates a synthetic 16 kHz voiced test tone burst for deterministic codec measurement (zero speech claims). */
export function syntheticProbeTone(durationSec = 1.5, rate = 16000): Float32Array {
  const n = Math.floor(durationSec * rate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const env = t < 0.05 ? t / 0.05 : t > durationSec - 0.05 ? (durationSec - t) / 0.05 : 1;
    out[i] = env * 0.25 * (Math.sin(2 * Math.PI * 220 * t) + 0.5 * Math.sin(2 * Math.PI * 520 * t));
  }
  return out;
}
