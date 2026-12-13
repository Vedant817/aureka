import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const AUDIO = path.join(DIR, 'audio');
const BUILD = path.join(DIR, 'build');
const FRAMES = path.join(BUILD, 'frames');
const FPS = 30;
const LEAD = 0.8;
const PAD = 0.9;
const preview = process.argv.includes('--preview');
const onlyAudio = process.argv.includes('--audio-only');

fs.mkdirSync(BUILD, { recursive: true });
if (!onlyAudio) fs.mkdirSync(FRAMES, { recursive: true });

const spec = JSON.parse(fs.readFileSync(path.join(DIR, 'narration.json'), 'utf8'));

function duration(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of',
    'default=noprint_wrappers=1:nokey=1', file], { encoding: 'utf8' });
  return parseFloat(out.trim());
}

let start = 0;
const scenes = spec.beats.map(beat => {
  const file = path.join(AUDIO, `${beat.id}.wav`);
  if (!fs.existsSync(file)) throw new Error(`Missing narration: ${file}`);
  const audio = duration(file);
  const dur = Math.max(beat.minSeconds, Math.ceil((audio + LEAD + PAD) * 10) / 10);
  const scene = {
    id: beat.scene, beat: beat.id, start: Math.round(start * 1000) / 1000,
    dur, audioStart: Math.round((start + LEAD) * 1000) / 1000,
    audioDur: Math.round(audio * 1000) / 1000, caption: beat.text,
  };
  start += dur;
  return scene;
});
const total = Math.round((start + 0.6) * 1000) / 1000;
const timeline = { fps: FPS, total, scenes, narration: path.join('audio') };
fs.writeFileSync(path.join(DIR, 'timeline.js'), `window.TIMELINE=${JSON.stringify(timeline)};\n`);
console.log(`Timeline: ${scenes.length} scenes, ${total.toFixed(1)}s`);

if (!onlyAudio) {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await page.goto('file:///' + path.join(DIR, 'stage.html').replaceAll('\\', '/'));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => window.TIMELINE && window.render);

  if (preview) {
    const times = process.argv.slice(2).filter(a => /^\d+(\.\d+)?$/.test(a)).map(Number);
    const list = times.length ? times : [1, 6, 12, 22, 32, 42, 52, 62, 72, 82, 92, 102, 112, 122, 132];
    for (const t of list) {
      const clamped = Math.min(t, total - 0.05);
      await page.evaluate(x => window.render(x), clamped);
      await page.screenshot({ path: path.join(BUILD, `preview-${String(clamped.toFixed(1)).padStart(6, '0')}.png`) });
    }
    console.log('Preview frames written to build/.');
    await browser.close();
    process.exit(0);
  }

  const frameCount = Math.ceil(total * FPS);
  for (let f = 0; f < frameCount; f++) {
    const framePath = path.join(FRAMES, `f${String(f + 1).padStart(5, '0')}.png`);
    if (fs.existsSync(framePath)) continue;
    await page.evaluate(x => window.render(x), f / FPS);
    await page.screenshot({ path: framePath });
    if ((f + 1) % 300 === 0) console.log(`  ${f + 1}/${frameCount} frames`);
  }
  console.log(`Rendered ${frameCount} frames.`);
  await browser.close();
}

// Audio mix: each narration at its scene offset, then pad to the full length.
const inputs = scenes.flatMap(s => ['-i', path.join(AUDIO, `${s.beat}.wav`)]);
const delays = scenes.map((s, i) =>
  `[${i}:a]adelay=${Math.round(s.audioStart * 1000)}|${Math.round(s.audioStart * 1000)}[a${i}]`);
const mixIn = scenes.map((_, i) => `[a${i}]`).join('');
const filter = [
  ...delays,
  `${mixIn}amix=inputs=${scenes.length}:normalize=0,alimiter=limit=0.95,` +
  `aresample=48000,pan=stereo|c0=c0|c1=c0,apad=whole_dur=${total},` +
  `afade=t=out:st=${(total - 1.2).toFixed(3)}:d=1.2[aout]`,
].join(';');
execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...inputs,
  '-filter_complex', filter, '-map', '[aout]', '-c:a', 'pcm_s16le',
  path.join(BUILD, 'mix.wav')], { stdio: 'inherit' });
console.log('Mixed narration.');

if (onlyAudio) process.exit(0);

execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error',
  '-framerate', String(FPS), '-i', path.join(FRAMES, 'f%05d.png'),
  '-i', path.join(BUILD, 'mix.wav'),
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium',
  '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart',
  path.join(BUILD, 'AUreka-prototype-demo-v2.mp4')], { stdio: 'inherit' });

// Subtitle file, same words as the captions drawn in the video.
const srtTime = s => {
  const ms = Math.round(s * 1000);
  const h = Math.floor(ms / 3600000); const m = Math.floor(ms % 3600000 / 60000);
  const sec = Math.floor(ms % 60000 / 1000); const rest = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(rest).padStart(3, '0')}`;
};
const srt = scenes.map((s, i) =>
  `${i + 1}\n${srtTime(s.audioStart)} --> ${srtTime(s.audioStart + s.audioDur + 0.2)}\n${s.caption}\n`).join('\n');
fs.writeFileSync(path.join(BUILD, 'AUreka-prototype-demo-v2.srt'), srt);
console.log('Wrote MP4 and SRT into build/.');
