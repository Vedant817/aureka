// No keys needed: node eval/latency/selftest-codec.mjs
import assert from 'node:assert/strict';
import { mulawEncodeSample, mulawDecodeSample, degradeToTelephony, encodeWav, parseWav } from '../lib/telephony.mjs';
// G.711 known vectors: 0 -> 0xFF, and round-trip error stays within mu-law quantisation (<~3% of magnitude for large values)
assert.equal(mulawEncodeSample(0), 0xff);
for (const v of [100, 1000, 8000, 20000, 32000, -100, -1000, -20000]) {
  const r = mulawDecodeSample(mulawEncodeSample(v));
  assert.ok(Math.abs(r - v) <= Math.max(16, Math.abs(v) * 0.04), `roundtrip ${v} -> ${r}`);
}
// Synthetic 1 s, 16 kHz, 440 Hz + 1.2 kHz tone: degradation keeps in-band content, drops >3.4 kHz, hits target SNR.
const n = 16000, s = new Float32Array(n);
for (let i = 0; i < n; i++) s[i] = 0.4 * Math.sin(2 * Math.PI * 440 * i / 16000) + 0.2 * Math.sin(2 * Math.PI * 1200 * i / 16000);
const { samples, rate, meta } = degradeToTelephony(s, { snrDb: 15, seed: 7 });
assert.equal(rate, 16000); assert.ok(Math.abs(samples.length - n) <= 4);
assert.ok(Math.abs(meta.measured_snr_db - 15) < 3, `SNR off: ${meta.measured_snr_db}`);
const wav = parseWav(encodeWav(samples, rate)); assert.equal(wav.rate, 16000);
const tone = (x, f) => { let re = 0, im = 0; for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos(2 * Math.PI * f * i / 16000); im += x[i] * Math.sin(2 * Math.PI * f * i / 16000); } return Math.hypot(re, im) / x.length; };
const hi = new Float32Array(n); for (let i = 0; i < n; i++) hi[i] = 0.4 * Math.sin(2 * Math.PI * 6000 * i / 16000);
const hiOut = degradeToTelephony(hi, { snrDb: 40, seed: 3 }).samples;
assert.ok(tone(hiOut, 6000) < 0.1 * tone(hi, 6000), 'energy above 4 kHz should be removed');
assert.ok(tone(samples, 440) > 0.5 * tone(s, 440), 'in-band tone should survive');
console.log('codec selftest OK', JSON.stringify(meta));
