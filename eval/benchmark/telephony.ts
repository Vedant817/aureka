// Telephony degradation (8 kHz G.711 mu-law + pink noise + FIR resampler) & 16-bit PCM WAV helpers.
// Pure Node TypeScript, adapted from docs/eval/lib/telephony.mjs.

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

export function mulawEncodeSample(pcm16: number): number {
  const BIAS = 0x84;
  const CLIP = 32635;
  const sign = (pcm16 >> 8) & 0x80;
  let mag = sign ? -pcm16 : pcm16;
  if (mag > CLIP) mag = CLIP;
  mag += BIAS;
  let exp = 7;
  for (let mask = 0x4000; (mag & mask) === 0 && exp > 0; exp--, mask >>= 1);
  const mant = (mag >> (exp + 3)) & 0x0f;
  return ~(sign | (exp << 4) | mant) & 0xff;
}

export function mulawDecodeSample(u: number): number {
  const v = ~u & 0xff;
  const sign = v & 0x80;
  const exp = (v >> 4) & 7;
  const mant = v & 0x0f;
  const mag = (((mant << 3) + 0x84) << exp) - 0x84;
  return sign ? -mag : mag;
}

function firLowpass(cutoffNorm: number, taps: number): Float32Array {
  const h = new Float32Array(taps);
  const m = (taps - 1) / 2;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - m;
    const sinc = x === 0 ? 2 * cutoffNorm : Math.sin(2 * Math.PI * cutoffNorm * x) / (Math.PI * x);
    const w = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1));
    h[i] = sinc * w;
    sum += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  return h;
}

function convolveSame(x: Float32Array, h: Float32Array): Float32Array {
  const y = new Float32Array(x.length);
  const m = (h.length - 1) / 2;
  for (let n = 0; n < x.length; n++) {
    let acc = 0;
    for (let k = 0; k < h.length; k++) {
      const idx = n + k - m;
      if (idx >= 0 && idx < x.length) acc += x[idx] * h[h.length - 1 - k];
    }
    y[n] = acc;
  }
  return y;
}

export function resample(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate <= 0 || toRate <= 0) {
    throw new Error(`invalid sample rates: ${fromRate}->${toRate}`);
  }
  if (samples.length === 0) return new Float32Array(0);
  if (fromRate === toRate) return samples;
  if (fromRate % toRate === 0) {
    const f = fromRate / toRate;
    const lp = convolveSame(samples, firLowpass(0.45 / f, 63));
    const out = new Float32Array(Math.floor(samples.length / f));
    for (let i = 0; i < out.length; i++) out[i] = lp[i * f];
    return out;
  }
  if (toRate % fromRate === 0) {
    const f = toRate / fromRate;
    const up = new Float32Array(samples.length * f);
    for (let i = 0; i < samples.length; i++) up[i * f] = samples[i] * f;
    return convolveSame(up, firLowpass(0.45 / f, 63));
  }
  const ratio = toRate / fromRate;
  const filtered = ratio < 1 ? convolveSame(samples, firLowpass(Math.max(0.05, 0.45 * ratio), 63)) : samples;
  const outLen = Math.max(1, Math.round(filtered.length * ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcPos = i / ratio;
    const idx0 = Math.min(filtered.length - 1, Math.floor(srcPos));
    const idx1 = Math.min(filtered.length - 1, idx0 + 1);
    const frac = srcPos - idx0;
    out[i] = filtered[idx0] * (1 - frac) + filtered[idx1] * frac;
  }
  return out;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFrom(str: string): number {
  let h = 2166136261;
  for (const c of str) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const rms = (x: Float32Array): number => {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, x.length));
};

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

export function degradeToTelephony(samples16k: Float32Array, opts: { snrDb?: number; seed?: number } = {}) {
  const snrDb = opts.snrDb ?? 15;
  const seed = opts.seed ?? 1;
  const rand = mulberry32(seed);
  const x8 = resample(samples16k, 16000, 8000);
  const sigRms = rms(x8) || 1e-4;
  const noiseRms = sigRms / Math.pow(10, snrDb / 20);
  let lp = 0;
  const noise = new Float32Array(x8.length);
  for (let i = 0; i < x8.length; i++) {
    const g = Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand());
    lp = 0.9 * lp + 0.1 * g;
    noise[i] = lp;
  }
  const nScale = noiseRms / (rms(noise) || 1);
  const noisy = new Float32Array(x8.length);
  for (let i = 0; i < x8.length; i++) noisy[i] = x8[i] + noise[i] * nScale;
  const bp = convolveSame(noisy, firLowpass(3400 / 8000, 63));
  const hp = new Float32Array(bp.length);
  let prevIn = 0;
  let prevOut = 0;
  for (let i = 0; i < bp.length; i++) {
    prevOut = 0.96 * (prevOut + bp[i] - prevIn);
    prevIn = bp[i];
    hp[i] = prevOut;
  }
  const coded = new Float32Array(hp.length);
  for (let i = 0; i < hp.length; i++) {
    const s16 = Math.max(-32768, Math.min(32767, Math.round(hp[i] * 32768)));
    coded[i] = mulawDecodeSample(mulawEncodeSample(s16)) / 32768;
  }
  const out = resample(coded, 8000, 16000);
  const diff = new Float32Array(x8.length);
  for (let i = 0; i < x8.length; i++) diff[i] = noisy[i] - x8[i];
  const measuredSnr = 20 * Math.log10(sigRms / (rms(diff) || 1e-9));
  return {
    samples: out,
    rate: 16000,
    meta: {
      codec: 'G.711 mu-law 8 kHz',
      band: '~300-3400 Hz',
      target_snr_db: snrDb,
      measured_snr_db: +measuredSnr.toFixed(1),
      seed,
    },
  };
}
