import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

/**
 * Final demo film assembler (Round 3 / Goal D Part 2).
 * HTML animated scenes (stage.html, 1920x1080, frame-seek render) intercut with
 * real-app clips sliced from docs/final/AUreka-prototype-demo-v5.mp4 (video only).
 * Narration: Microsoft Edge neural TTS (en-IN-NeerjaNeural) — free; the script
 * (~2,900 chars) exceeds the ~1,577-unit ElevenLabs reserve, so no spend.
 * Prerequisites: edge-tts installed to %TEMP%/opencode/edge-tts-lib
 *   python -m pip install --target %TEMP%/opencode/edge-tts-lib edge-tts
 * Usage: node docs/presentation/final-video/build-final.mjs [--preview]
 */
const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(DIR, '..', '..', '..');
const AUDIO = path.join(DIR, 'audio');
const BUILD = path.join(DIR, 'build');
const V5 = path.join(ROOT, 'docs', 'final', 'AUreka-prototype-demo-v5.mp4');
const OUT = path.join(ROOT, 'docs', 'final', 'AUreka-demo-final.mp4');
const OUTSRT = path.join(ROOT, 'docs', 'final', 'AUreka-demo-final.srt');
const FPS = 30;
const LEAD = 0.8;
const PAD = 0.9;
const VOICE = 'en-IN-NeerjaNeural';
const TTS_LIB = path.join(os.tmpdir(), 'opencode', 'edge-tts-lib');
const preview = process.argv.includes('--preview');

fs.mkdirSync(AUDIO, { recursive: true });
fs.mkdirSync(BUILD, { recursive: true });

const spec = JSON.parse(fs.readFileSync(path.join(DIR, 'narration.json'), 'utf8'));

function duration(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of',
    'default=noprint_wrappers=1:nokey=1', file], { encoding: 'utf8' });
  return parseFloat(out.trim());
}
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} failed: ${(r.stderr ?? '').slice(-800)}`);
  return r.stdout;
}

// --- 1. Synthesize narration per beat (Edge neural TTS, cached by beat id) ---
for (const beat of spec.beats) {
  const out = path.join(AUDIO, `${beat.id}.mp3`);
  if (fs.existsSync(out) && fs.statSync(out).size > 1000) continue;
  const textFile = path.join(AUDIO, `${beat.id}.txt`);
  fs.writeFileSync(textFile, beat.text, 'utf8');
  run('python', ['-m', 'edge_tts', '--voice', VOICE, '--file', textFile, '--write-media', out], {
    env: { ...process.env, PYTHONPATH: TTS_LIB },
  });
  console.log(`VO ${beat.id}: ${duration(out).toFixed(1)}s (${beat.text.length} chars)`);
}

// --- 2. Timeline from measured VO durations (same shaping as v2 build) ---
let start = 0;
const scenes = spec.beats.map((beat) => {
  const audio = duration(path.join(AUDIO, `${beat.id}.mp3`));
  const dur = Math.max(beat.minSeconds, Math.ceil((audio + LEAD + PAD) * 10) / 10);
  const scene = {
    ...beat, start: Math.round(start * 1000) / 1000, dur,
    audioStart: Math.round((start + LEAD) * 1000) / 1000,
    audioDur: Math.round(audio * 1000) / 1000,
  };
  start += dur;
  return scene;
});
const total = Math.round(start * 1000) / 1000;
console.log(`Timeline: ${scenes.length} scenes, ${total.toFixed(1)}s`);

// --- 3. HTML animated scenes: frame-seek render per beat ---
async function renderHtmlBeat(scene) {
  const framesDir = path.join(BUILD, `frames-${scene.id}`);
  fs.rmSync(framesDir, { recursive: true, force: true });
  fs.mkdirSync(framesDir, { recursive: true });
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto('file:///' + path.join(DIR, 'stage.html').replaceAll('\\', '/'));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => window.__ready && window.renderScene);
  const count = Math.ceil(scene.dur * FPS);
  for (let f = 0; f < count; f++) {
    const local = f / FPS;
    await page.evaluate(
      ([s, t, d, cap, gt, gd]) => window.renderScene(s, t, d, cap, gt, gd),
      [scene.scene, local, scene.dur, scene.text, scene.start + local, total],
    );
    await page.screenshot({ path: path.join(framesDir, `f${String(f + 1).padStart(5, '0')}.png`) });
  }
  await browser.close();
  const mp4 = path.join(BUILD, `${scene.id}.mp4`);
  run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-framerate', String(FPS),
    '-i', path.join(framesDir, 'f%05d.png'), '-t', scene.dur.toFixed(2),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', mp4.replaceAll('\\', '/')]);
  return mp4;
}

// --- 4. Real-app clip scenes: slice v5 (video only), blurred-fill to 1920x1080 ---
function renderClipBeat(scene) {
  const mp4 = path.join(BUILD, `${scene.id}.mp4`);
  const fc = `[0:v]split=2[bg][fg];[bg]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,gblur=sigma=28[bgout];` +
    `[fg]scale=1920:1080:force_original_aspect_ratio=decrease[fgout];` +
    `[bgout][fgout]overlay=(W-w)/2:(H-h)/2,fps=30,tpad=stop_mode=clone:stop_duration=${scene.dur.toFixed(2)},` +
    `trim=end=${scene.dur.toFixed(2)},setpts=PTS-STARTPTS,format=yuv420p[v]`;
  run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-ss', String(scene.clipStart),
    '-i', V5.replaceAll('\\', '/'), '-filter_complex', fc, '-map', '[v]', '-an',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium',
    '-t', scene.dur.toFixed(2), mp4.replaceAll('\\', '/')]);
  return mp4;
}

if (preview) {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto('file:///' + path.join(DIR, 'stage.html').replaceAll('\\', '/'));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => window.__ready && window.renderScene);
  for (const scene of scenes.filter((s) => s.kind === 'html')) {
    await page.evaluate(
      ([s, t, d, cap, gt, gd]) => window.renderScene(s, t, d, cap, gt, gd),
      [scene.scene, Math.min(2.5, scene.dur / 2), scene.dur, scene.text, scene.start + 2.5, total],
    );
    await page.screenshot({ path: path.join(BUILD, `preview-${scene.id}.png`) });
    console.log(`preview ${scene.id} -> build/preview-${scene.id}.png`);
  }
  await browser.close();
  process.exit(0);
}

const sceneMp4s = [];
for (const scene of scenes) {
  const mp4 = scene.kind === 'html' ? await renderHtmlBeat(scene) : renderClipBeat(scene);
  sceneMp4s.push(mp4);
  console.log(`scene ${scene.id} (${scene.kind}): ${scene.dur.toFixed(1)}s`);
}

// --- 5. Concatenate, mix VO at beat offsets, embed + sidecar captions ---
const listFile = path.join(BUILD, 'concat.txt');
fs.writeFileSync(listFile, sceneMp4s.map((v) => `file '${v.replaceAll('\\', '/')}'`).join('\n'));

const srtTime = (s) => {
  const ms = Math.round(s * 1000);
  const h = Math.floor(ms / 3600000); const m = Math.floor(ms % 3600000 / 60000);
  const sec = Math.floor(ms % 60000 / 1000); const rest = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(rest).padStart(3, '0')}`;
};
const srt = scenes.map((s, i) =>
  `${i + 1}\n${srtTime(s.audioStart)} --> ${srtTime(s.audioStart + s.audioDur + 0.25)}\n${s.text}\n`).join('\n');
fs.writeFileSync(OUTSRT.replaceAll('\\', '/'), srt);

const voInputs = scenes.flatMap((s) => ['-i', path.join(AUDIO, `${s.id}.mp3`)]);
const delays = scenes.map((s, i) =>
  `[${i + 1}:a]adelay=${Math.round(s.audioStart * 1000)}|${Math.round(s.audioStart * 1000)}[a${i}]`);
const mixIn = scenes.map((_, i) => `[a${i}]`).join('');
const voFilter = [...delays,
  `${mixIn}amix=inputs=${scenes.length}:normalize=0,alimiter=limit=0.95,aresample=48000,pan=stereo|c0=c0|c1=c0,apad=whole_dur=${total},afade=t=out:st=${(total - 1.2).toFixed(3)}:d=1.2[aout]`].join(';');

run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error',
  '-f', 'concat', '-safe', '0', '-i', listFile.replaceAll('\\', '/'),
  ...voInputs,
  '-i', OUTSRT.replaceAll('\\', '/'),
  '-filter_complex', voFilter,
  '-map', '0:v', '-map', `[aout]`, '-map', `${scenes.length + 1}:s`,
  '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-c:s', 'mov_text',
  '-metadata:s:s:0', 'language=eng', '-movflags', '+faststart',
  '-shortest', OUT.replaceAll('\\', '/')]);
console.log(`Built ${OUT} (${duration(OUT).toFixed(1)}s) + ${OUTSRT}`);
console.log(`Timeline total ${total.toFixed(1)}s over ${scenes.length} scenes; VO: ${VOICE}`);
