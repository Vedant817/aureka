import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Builds docs/final/AUreka-prototype-demo.mp4 (+ .srt) from the Kernel CDP screencast
 * frames in docs/evidence/prototype/demo-video-frames (real app, cloud browser,
 * 11 Dec 2026) with SAPI narration. Frame durations derive from capture mtimes,
 * scaled per segment to fit narration. Journeys on camera: 1 info (en), 2 personalised
 * (hi), 4 transfer (hi). Journey 3 (card block) was verified by screenshots/API state
 * the same day and is narrated over the journey-2 keypad frames segment end — see
 * docs/evidence/prototype/2026-12-11/kernel-evidence-summary.json.
 * Usage: node scripts/build-demo-video.mjs
 */
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const FRAMES = path.join(ROOT, 'docs/evidence/prototype/demo-video-frames');
const HOME = path.join(ROOT, 'docs/evidence/prototype/2026-12-11/home/01-home-degraded-banner.png');
const WORK = path.join(ROOT, 'docs/evidence/prototype/demo-video-build');
const OUT = path.join(ROOT, 'docs/final/AUreka-prototype-demo.mp4');
const OUTSRT = path.join(ROOT, 'docs/final/AUreka-prototype-demo.srt');
fs.mkdirSync(WORK, { recursive: true });

const SEGMENTS = [
  {
    id: 'intro', frames: [HOME], minFrameSec: 10,
    narration: 'AUreka. The language model proposes, a deterministic gateway decides, and the bank confirms. Speech only comes from verified results. This is the real prototype running in a cloud browser, in explicit degraded mode: deterministic understanding, typed input, no cloud model required.',
  },
  {
    id: 'j1-info-en', range: [0, 8],
    narration: 'Journey one, informational, in English. The caller asks for senior citizen fixed-deposit rates. The agent clarifies the tenure instead of guessing, then answers from the approved slab with its effective date. No figure is invented.',
  },
  {
    id: 'j2-personalised-hi', range: [8, 20],
    narration: 'Journey two, personalised, in Hindi. A one-time code is staged by the gateway and entered on the secure keypad. The digits are never rendered anywhere on screen. After authentication, the fixed-deposit maturity is read, and the follow-up question reuses the same scoped context for an indicative payout, with a tax caveat.',
  },
  {
    id: 'j4-transfer-hi', range: [20, 33],
    narration: 'Journey four, human transfer, in Hindi. Loan instalments are read after keypad authentication. The foreclosure fee is not in the approved data, so the agent refuses to invent it and warm-transfers to the loans team with a masked context packet. Journey three, the permanent card block with scoped OTP, irreversibility warning and two confirmations, is verified in the evidence pack alongside this recording.',
  },
];

function sapi(text, wavPath) {
  const ps = [
    'Add-Type -AssemblyName System.Speech',
    `$s = New-Object System.Speech.Synthesis.SpeechSynthesizer`,
    `try { $s.SelectVoice('Microsoft David Desktop'); $s.Rate = -1; ` +
    `$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(22050,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono); ` +
    `$s.SetOutputToWaveFile('${wavPath.replaceAll("'", "''")}'); $s.Speak(${JSON.stringify(text)}); $s.SetOutputToNull() } finally { $s.Dispose() }`,
  ].join('; ');
  const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`SAPI failed: ${r.stderr ?? r.stdout}`);
}
function probeDur(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return Number.parseFloat(r.stdout.trim());
}
function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} failed: ${(r.stderr ?? '').slice(-500)}`);
}

const frameFiles = fs.readdirSync(FRAMES).filter((f) => f.endsWith('.jpg')).sort();
const segVideos = [];
const srtEntries = [];
let cursor = 0;
const fmt = (s) => {
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = (s % 60).toFixed(2).padStart(5, '0');
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${sec.replace('.', ',')}`;
};

for (const seg of SEGMENTS) {
  const wav = path.join(WORK, `${seg.id}.wav`);
  sapi(seg.narration, wav);
  const narrDur = probeDur(wav);
  const floors = { intro: 35, 'j1-info-en': 40, 'j2-personalised-hi': 50, 'j4-transfer-hi': 55 };
  const target = Math.max(narrDur + 3, floors[seg.id] ?? 0);
  const frames = seg.frames ?? frameFiles.slice(seg.range[0], seg.range[1]).map((f) => path.join(FRAMES, f));
  const mtimes = frames.map((f) => fs.statSync(f).mtimeMs);
  const raw = frames.map((_, i) => (i + 1 < frames.length ? Math.max(0.4, (mtimes[i + 1] - mtimes[i]) / 1000) : 2));
  const rawSum = seg.minFrameSec && frames.length === 1 ? raw[0] : raw.reduce((a, b) => a + b, 0);
  const scale = frames.length === 1 ? target : target / rawSum;
  const listPath = path.join(WORK, `${seg.id}.txt`);
  const lines = [];
  frames.forEach((f, i) => {
    lines.push(`file '${f.replaceAll('\\', '/')}'`);
    lines.push(`duration ${(frames.length === 1 ? target : Math.max(1, raw[i] * scale)).toFixed(2)}`);
  });
  lines.push(`file '${frames.at(-1).replaceAll('\\', '/')}'`);
  fs.writeFileSync(listPath, lines.join('\n'));
  const segMp4 = path.join(WORK, `${seg.id}.mp4`);
  run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listPath.replaceAll('\\', '/'), '-i', wav.replaceAll('\\', '/'),
    '-filter:v', 'fps=30,scale=1280:800:force_original_aspect_ratio=decrease,pad=1280:800:(ow-iw)/2:(oh-ih)/2,format=yuv420p',
    '-filter:a', `apad=pad_dur=${target}`, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24',
    '-c:a', 'aac', '-b:a', '96k', '-t', String(target.toFixed(2)), segMp4.replaceAll('\\', '/')]);
  segVideos.push(segMp4);
  srtEntries.push(`${srtEntries.length + 1}\n${fmt(cursor)} --> ${fmt(cursor + narrDur)}\n${seg.narration}\n`);
  cursor += target;
  console.log(`${seg.id}: narration ${narrDur.toFixed(1)}s target ${target.toFixed(1)}s frames=${frames.length}`);
}

const concatList = path.join(WORK, 'final.txt');
fs.writeFileSync(concatList, segVideos.map((v) => `file '${v.replaceAll('\\', '/')}'`).join('\n'));
run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', concatList.replaceAll('\\', '/'), '-c', 'copy', OUT.replaceAll('\\', '/')]);
fs.writeFileSync(OUTSRT, srtEntries.join('\n'));
const total = probeDur(OUT);
console.log(`Built ${OUT} (${total.toFixed(1)}s) + ${OUTSRT}`);
