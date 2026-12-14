import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ElevenLabsScribeProvider, UsageLedger } from '@aureka/voice';
import { requireElevenFreeAccount } from '../packages/voice/src/elevenAccount.ts';
import { encodeWav, parseWav } from '../eval/benchmark/telephony.ts';

/**
 * Transcribes the supplied BharatVoice dummy-call recordings (organizer pack,
 * .m4a) with ElevenLabs Scribe v2. Each file is decoded to 16kHz WAV locally
 * and transcribed in <=15s provider-bounded segments (per-segment transcripts
 * retained). Reserve-guarded: stops before a file when
 * the fresh free-tier proof shows remaining <= ELEVENLABS_EMERGENCY_RESERVE
 * (default 2500). No reference transcripts exist for these files, so this
 * produces ASR output + detected language only — no WER/accuracy claim.
 *
 * Usage:
 *   ELEVENLABS_CREDIT_BUDGET=30000 ELEVENLABS_CALL_BUDGET=450 \
 *   ELEVENLABS_METADATA_CALL_BUDGET=120 \
 *   node --no-warnings scripts/transcribe-recordings.mjs [recordingsDir]
 * Default recordingsDir: %TEMP%/opencode/bharatvoice-rec (extracted pack).
 */
process.env.AUREKA_VERIFIED_FREE_SERVICES ||= 'elevenlabs';
const DIR = process.argv[2] ?? path.join(os.tmpdir(), 'opencode', 'bharatvoice-rec');
const OUT = process.argv.find((a) => a.startsWith('--out='))?.slice(6)
  ?? 'docs/evidence/prototype/bharatvoice-transcripts-2026-12-14.json';
const RESERVE = Number(process.env.ELEVENLABS_EMERGENCY_RESERVE ?? 2500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (/\.(m4a|mp3|wav|ogg|aac)$/i.test(e.name)) out.push(p);
  }
  return out.sort();
}
function probeDurationSec(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return Number.parseFloat(r.stdout.trim());
}

const files = walk(DIR);
if (!files.length) throw new Error(`No audio recordings under ${DIR}`);
const key = process.env.ELEVENLABS_API_KEY?.trim();
if (!key) throw new Error('ELEVENLABS_API_KEY missing (dotenv)');

let ledger = new UsageLedger();
const beforeRow = ledger.summary().find((r) => r.service === 'elevenlabs');
ledger.close();
const proofBefore = await requireElevenFreeAccount(key, 0);
console.log(`[tx] files=${files.length} account before: used=${proofBefore.used}/${proofBefore.limit} remaining=${proofBefore.remaining} reserveFloor=${RESERVE}`);

const asr = new ElevenLabsScribeProvider();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-tx-'));
const results = [];
let stoppedForReserve = false;

for (const file of files) {
  const proof = await requireElevenFreeAccount(key, 0);
  if (proof.remaining <= RESERVE) {
    console.log(`[tx] EMERGENCY RESERVE reached before ${path.basename(file)}: remaining=${proof.remaining} <= ${RESERVE}; stopping.`);
    stoppedForReserve = true;
    break;
  }
  const row = { file: path.basename(file), durationSec: Math.round(probeDurationSec(file) * 10) / 10 };
  try {
    const wavPath = path.join(tmp, `${path.parse(file).name}.wav`);
    const ff = spawnSync('ffmpeg', ['-y', '-i', file, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavPath], { encoding: 'utf8' });
    if (ff.status !== 0) throw new Error(`ffmpeg decode failed: ${(ff.stderr ?? '').slice(-200)}`);
    // Provider accepts bounded <=15s utterances only: transcribe in 15s
    // segments (240k samples @16kHz), kept per-segment to avoid join artifacts.
    const { samples, rate } = parseWav(fs.readFileSync(wavPath));
    const segSamples = rate * 15;
    row.segments = [];
    for (let start = 0, idx = 0; start < samples.length; start += segSamples, idx++) {
      const chunk = encodeWav(samples.slice(start, start + segSamples), rate);
      await sleep(1200);
      const heard = await asr.transcribe(chunk);
      row.segments.push({
        index: idx + 1,
        startSec: Math.round((start / rate) * 10) / 10,
        asrMs: Math.round(heard.latencyMs),
        langDetected: heard.langDetected ?? null,
        langConfidence: heard.langConfidence ?? null,
        transcript: heard.transcript,
      });
    }
    row.transcript = row.segments.map((s) => s.transcript).join(' ');
    row.transcriptChars = row.transcript.length;
    row.segmentCount = row.segments.length;
  } catch (err) {
    row.error = String(err?.message ?? err);
  }
  results.push(row);
  console.log(`[tx] ${row.file} ${row.durationSec}s ${row.error ? `ERROR ${row.error}` : `segments=${row.segmentCount} chars=${row.transcriptChars}`}`);
}

ledger = new UsageLedger();
const afterRow = ledger.summary().find((r) => r.service === 'elevenlabs');
ledger.close();
const proofAfter = await requireElevenFreeAccount(key, 0).catch(() => null);

const report = {
  tool: 'scripts/transcribe-recordings.mjs',
  at: new Date().toISOString(),
  note: 'Organizer-supplied BharatVoice dummy-call recordings (synthetic scenario audio from the hackathon pack) decoded to 16kHz WAV and transcribed with Scribe v2 in one call each. No human reference transcripts exist for these files, so transcripts/language detection are reported as ASR output only — no WER or acceptance claim.',
  emergencyReserveUnits: RESERVE,
  stoppedForReserve,
  account: {
    before: { used: proofBefore.used, limit: proofBefore.limit, remaining: proofBefore.remaining },
    after: proofAfter ? { used: proofAfter.used, limit: proofAfter.limit, remaining: proofAfter.remaining } : null,
  },
  ledger: {
    before: { calls: beforeRow?.calls ?? 0, units: beforeRow?.units ?? 0 },
    after: { calls: afterRow?.calls ?? 0, units: afterRow?.units ?? 0 },
  },
  results,
  okCount: results.filter((r) => !r.error).length,
  totalCount: results.length,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.error(`[transcribe-recordings] wrote ${OUT} ok=${report.okCount}/${report.totalCount} stoppedForReserve=${stoppedForReserve}`);
process.exit(report.okCount === results.length && results.length > 0 ? 0 : 1);
