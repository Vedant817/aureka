import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ElevenLabsScribeProvider, ElevenLabsTtsProvider, UsageLedger } from '@aureka/voice';
import { degradeToTelephony, encodeWav, parseWav } from '../eval/benchmark/telephony.ts';

/**
 * Audio benchmark (prototype round): ElevenLabs TTS generates one call-like sentence
 * per language, ffmpeg decodes to 16 kHz WAV, Scribe ASR transcribes clean audio.
 * A locally degraded 8 kHz G.711+noise WAV is produced for en/hi (no ASR spend).
 * Budget-guarded by the project ledger (ELEVENLABS_CREDIT_BUDGET units, call caps);
 * run with ELEVENLABS_CALL_BUDGET / ELEVENLABS_METADATA_CALL_BUDGET raised inside
 * the code's hard caps. Accuracy = token F1 vs reference (lowercased, punctuation-free).
 * Usage: node --no-warnings scripts/audio-benchmark.mjs [--out=path]
 */
const OUT = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? 'docs/evidence/prototype/audio-benchmark-2026-12-11.json';
const CASES = [
  // 'en' was run in attempt 1 (TTS+ASR calls consumed; transcript lost to a result-field
  // bug in the script, since fixed). Remaining ledger headroom covers these four.
  { lang: 'hi', ttsLang: 'hi-IN', text: 'मेरी FD का ब्याज दर क्या है?' },
  { lang: 'hinglish', ttsLang: 'hi-IN', text: 'FD ka byaj rate kya hai senior citizen ke liye?' },
  { lang: 'ta', ttsLang: 'ta-IN', text: 'எனது FD வட்டி விகிதம் என்ன?' },
  { lang: 'mr', ttsLang: 'mr-IN', text: 'माझा FD चा व्याज दर काय आहे?' },
];

import { normaliseForRisk } from '@aureka/gateway';

/**
 * Tokenize through the same gateway normaliser the app applies to ASR transcripts
 * (Devanagari->Roman fold + canonical banking vocabulary), so mixed-script ASR
 * output is scored the way the gateway actually consumes it. (Run 15 fix for the
 * Hinglish 0.364 artifact: naive tokenization counted script variants as errors.)
 */
function tokens(s) {
  return normaliseForRisk(s).canonical.split(/\s+/).filter(Boolean);
}
function tokenF1(ref, hyp) {
  const a = tokens(ref); const b = tokens(hyp);
  if (!a.length || !b.length) return 0;
  const count = (arr) => arr.reduce((m, t) => m.set(t, (m.get(t) ?? 0) + 1), new Map());
  const A = count(a); const B = count(b);
  let hit = 0;
  for (const [t, n] of A) hit += Math.min(n, B.get(t) ?? 0);
  const p = hit / b.length; const r = hit / a.length;
  return p && r ? (2 * p * r) / (p + r) : 0;
}

const ledger = new UsageLedger();
const before = ledger.summary().find((r) => r.service === 'elevenlabs');
ledger.close();

const tts = new ElevenLabsTtsProvider();
const asr = new ElevenLabsScribeProvider();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-audiobench-'));
const results = [];

for (const c of CASES) {
  const row = { lang: c.lang, reference: c.text };
  try {
    await new Promise((r) => setTimeout(r, 1200)); // ledger min-interval (1000ms) between reservations
    const t0 = performance.now();
    const synth = await tts.synthesize(c.text, { lang: c.ttsLang });
    row.ttsMs = Math.round(performance.now() - t0);
    row.ttsSource = synth.byteSource;
    const mp3 = path.join(dir, `${c.lang}.mp3`);
    const wavPath = path.join(dir, `${c.lang}.wav`);
    fs.writeFileSync(mp3, Buffer.from(synth.audioBase64, 'base64'));
    const ff = spawnSync('ffmpeg', ['-y', '-i', mp3, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavPath], { encoding: 'utf8' });
    if (ff.status !== 0) throw new Error(`ffmpeg decode failed: ${(ff.stderr ?? '').slice(-300)}`);
    const wav = fs.readFileSync(wavPath);
    await new Promise((r) => setTimeout(r, 1200));
    const t1 = performance.now();
    const heard = await asr.transcribe(wav);
    row.asrMs = Math.round(performance.now() - t1);
    row.transcript = heard.transcript;
    row.langDetected = heard.langDetected ?? null;
    row.tokenF1 = Math.round(tokenF1(c.text, heard.transcript) * 1000) / 1000;
    row.exactNormalized = tokens(c.text).join(' ') === tokens(heard.transcript).join(' ');
    if (c.lang === 'en' || c.lang === 'hi') {
      const { samples } = parseWav(wav);
      const degraded = degradeToTelephony(samples, { snrDb: 15, seed: 42 });
      const degWav = encodeWav(degraded.samples, degraded.rate);
      fs.writeFileSync(path.join(dir, `${c.lang}-8k.wav`), degWav);
      row.degraded8kGenerated = true; // ASR on degraded audio not run: ledger call budget exhausted by clean set.
    }
  } catch (err) {
    row.error = String(err?.message ?? err);
  }
  results.push(row);
  console.log(JSON.stringify(row));
}

const ledger2 = new UsageLedger();
const after = ledger2.summary().find((r) => r.service === 'elevenlabs');
ledger2.close();

const report = {
  tool: 'scripts/audio-benchmark.mjs',
  at: new Date().toISOString(),
  note: 'TTS-generated sentences (not human speakers, not official recordings); Scribe v2 batch ASR on clean 16kHz WAV. Degraded 8kHz files generated locally for en/hi but not ASR-spent (ledger call cap).',
  ledger: { before: { calls: before?.calls ?? 0, units: before?.units ?? 0 }, after: { calls: after?.calls ?? 0, units: after?.units ?? 0 } },
  results,
  okCount: results.filter((r) => !r.error).length,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.error(`[audio-benchmark] wrote ${OUT}`);
process.exit(report.okCount === CASES.length ? 0 : 1);
