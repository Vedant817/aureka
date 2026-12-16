import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

/**
 * AUreka demo film v2 assembler.
 * Fixes vs v1 (independent frame review, 5.5/10):
 *  - no blank frames: every join is an xfade; takes trimmed to real action
 *  - >=55% real app footage: problem/architecture are animated overlays over a
 *    fresh Kernel take; the four required moments are fresh native 1920x1080
 *    Kernel replay takes (visible cursor, real clicks/typing/scrolling)
 *  - zoom/highlight subs timed to drive-time marks + element boxes
 *  - caller phone mockup overlays per required moment (masked keypad dots)
 *  - animated HTML scenes (counters, fill bars, row reveals, clause captions)
 * Narration: pre-synthesized Edge en-IN-PrabhatNeural in audio2/ (0 ElevenLabs).
 * Usage: node docs/presentation/final-video/build-v2.mjs
 */
const DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const DIR2 = fileURLToPath(new URL('.', import.meta.url)).replace(/\\$/, '');
const ROOT = path.resolve(DIR2, '..', '..', '..');
const AUDIO = path.join(DIR2, 'audio2');
const TAKES = path.join(DIR2, 'takes');
const BUILD = path.join(DIR2, 'build2');
const OUT = path.join(ROOT, 'docs', 'final', 'AUreka-demo-final-v2.mp4');
const OUTSRT = path.join(ROOT, 'docs', 'final', 'AUreka-demo-final-v2.srt');
const FPS = 30;
const LEAD = 0.7;
const PAD = 0.5;
const XF = 0.6; // crossfade between beats
const XF2 = 0.5; // crossfade between zoom subs inside a beat
fs.mkdirSync(BUILD, { recursive: true });

const spec = JSON.parse(fs.readFileSync(path.join(DIR2, 'narration-v2.json'), 'utf8'));

function duration(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file], { encoding: 'utf8' });
  return parseFloat(out.trim());
}
function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, opts);
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(err) : reject(new Error(`${cmd} failed (${code}): ${err.slice(-900)}`))));
  });
}
const f2 = (n) => Math.round(n * 100) / 100;

// --- Timeline (same shaping as v1; pers beat pad trimmed so its take fills it) ---
let start = 0;
const scenes = spec.beats.map((beat) => {
  const audio = duration(path.join(AUDIO, `${beat.id}.mp3`));
  const pad = beat.id === 'n05' ? 0.2 : PAD;
  const dur = Math.max(beat.minSeconds, Math.ceil((audio + LEAD + pad) * 10) / 10);
  const scene = { ...beat, start: Math.round(start * 1000) / 1000, dur, audioDur: f2(audio) };
  start += dur;
  return scene;
});
const grossTotal = f2(start);
const finalTotal = f2(grossTotal - XF * (scenes.length - 1));
console.log(`Timeline: ${scenes.length} beats, gross ${grossTotal}s, after crossfades ${finalTotal}s`);

// --- Fresh Kernel take calibration (sweep-end absolute offset per take, read
// from 2fps contact sheets; marks are seconds relative to sweep end) ---
const TAKES_META = {
  bg: { file: 'take-bg.mp4', offset: 10.9, endRel: 30.1 },
  info: { file: 'take-info.mp4', offset: 9.2, endRel: 22.2 },
  pers: { file: 'take-pers.mp4', offset: 14.7, endRel: 17.2 },
  transfer: { file: 'take-transfer.mp4', offset: 13.8, endRel: 19.9 },
  action: { file: 'take-action.mp4', offset: 10.4, endRel: 30.9 },
};
// Per-beat clip plan: window start (rel), zoom subs [{until, box, z}], drawboxes
// [{from,to,box}], phone overlays [{from,to,state}]
const CLIP_PLANS = {
  n04: {
    take: 'info', startRel: 0.0,
    subs: [
      { until: 11.5 },
      { box: [64, 176, 875, 152], z: 1.5 },
    ],
    phones: [
      { from: 1.0, to: 10.5, state: { caption: 'Varisht nagrik ke liye FD par byaj rate kya hai?', state: 'Agent clarifying tenure…', lang: 'hi' } },
      { from: 11.0, to: 23.4, state: { caption: 'Do saal · senior citizen slab', state: 'Answered from approved slab ✓', lang: 'hi' } },
    ],
  },
  n05: {
    take: 'pers', startRel: 0.0,
    subs: [
      { until: 9.3 },
      { until: 14.2, box: [81, 131, 777, 98], z: 1.8 },
      { box: [81, 131, 777, 98], z: 1 },
    ],
    phones: [
      { from: 6.2, to: 9.7, state: { caption: 'Maturity date ke liye ek code pathaya gaya', state: 'Secure keypad — digits never spoken', dots: '••••', lang: 'hi' } },
      { from: 10.4, to: 20.9, state: { caption: 'Usse kitna milega?', state: 'Same scoped context · indicative payout + tax caveat', lang: 'hi' } },
    ],
  },
  n06: {
    take: 'action', startRel: 0.3,
    subs: [
      { until: 6.8 },
      { until: 11.8, box: [64, 463, 875, 125], z: 1.5 },
      { until: 17.5, box: [1460, 449, 371, 145], z: 2.2 },
      { until: 21.5 },
      { box: [57, 633, 1791, 102], z: 1 },
    ],
    phones: [
      { from: 0.8, to: 6.8, state: { caption: 'Kisi ne mera card use karke payment kiya hai', state: 'Preview shown before any action', lang: 'hi' } },
      { from: 7.2, to: 12.4, state: { caption: 'Nahi nahi — sirf temporary block karo', state: 'Change detected · permanent request cancelled', warn: true, lang: 'hi' } },
      { from: 12.8, to: 25.7, state: { caption: 'Call disconnect · caller calls back (Hindi)', state: 'Case resumed after fresh verification ✓', lang: 'hi' } },
    ],
  },
  n07: {
    take: 'transfer', startRel: 0.0,
    subs: [
      { until: 13.8 },
      { box: [1020, 382, 828, 148], z: 1.5 },
    ],
    phones: [
      { from: 3.0, to: 9.9, state: { caption: 'Mera loan balance aur bache hue EMIs batao?', state: 'Verifying before any read', lang: 'hi' } },
      { from: 10.3, to: 13.8, state: { caption: 'Code keypad par daala gaya', state: 'Secure keypad — never spoken', dots: '••••', lang: 'hi' } },
      { from: 14.2, to: 16.2, state: { caption: 'Foreclosure closure fee kitni padegi?', state: 'Not in approved data → warmed to Loans desk', lang: 'hi' } },
    ],
  },
};
const OVERLAY_PLANS = {
  n02: { take: 'bg', startRel: 0.2, speed: 0.92 },
  n03: { take: 'bg', startRel: 5.0, speed: 0.94 },
};

// --- Browser (local Chromium renders HTML scenes/phone PNGs only; all app
// footage is Kernel-recorded takes) ---
const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true });

async function pipeFramesToEncoder(ffmpegArgs, frameCount, getFrame) {
  const p = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'inherit', 'pipe'] });
  let err = '';
  p.stderr.on('data', (d) => { err += d; });
  const done = new Promise((resolve, reject) => {
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg pipe failed (${code}): ${err.slice(-800)}`))));
  });
  for (let f = 0; f < frameCount; f++) {
    const buf = await getFrame(f);
    if (buf && buf.length) {
      if (!p.stdin.write(buf)) await new Promise((r) => p.stdin.once('drain', r));
    }
  }
  p.stdin.end();
  await done;
}

async function renderHtmlBeat(scene) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto('file:///' + path.join(DIR2, 'stage-v2.html').replaceAll('\\', '/'));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => window.__ready && window.renderScene);
  const mp4 = path.join(BUILD, `${scene.id}.mp4`);
  const count = Math.ceil(scene.dur * FPS);
  await pipeFramesToEncoder([
    '-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-vcodec', 'png', '-framerate', String(FPS), '-i', 'pipe:0',
    '-t', scene.dur.toFixed(2), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', mp4.replaceAll('\\', '/'),
  ], count, async (f) => {
    const local = f / FPS;
    await page.evaluate(([s, t, d, cap, gt, gd]) => window.renderScene(s, t, d, cap, gt, gd), [scene.scene, local, scene.dur, scene.text, scene.start + local, grossTotal]);
    return page.screenshot();
  });
  await page.close();
  return mp4;
}

async function renderOverlayFrames(scene, page) {
  await page.goto('file:///' + path.join(DIR2, 'overlay.html').replaceAll('\\', '/'));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => window.__ready && window.renderOverlay);
  const framesDir = path.join(BUILD, `ov-${scene.id}`);
  fs.mkdirSync(framesDir, { recursive: true });
  const OFPS = 15;
  const count = Math.ceil(scene.dur * OFPS);
  for (let f = 0; f < count; f++) {
    const local = f / OFPS;
    await page.evaluate(([s, t, d]) => window.renderOverlay(s, t, d), [scene.scene, local, scene.dur]);
    await page.screenshot({ path: path.join(framesDir, `f${String(f + 1).padStart(5, '0')}.png`), omitBackground: true });
  }
  return framesDir;
}

async function renderOverlayBeat(scene, page) {
  const plan = OVERLAY_PLANS[scene.id];
  const meta = TAKES_META[plan.take];
  const absStart = meta.offset + plan.startRel;
  const framesDir = await renderOverlayFrames(scene, page);
  const mp4 = path.join(BUILD, `${scene.id}.mp4`);
  const fc =
    `[0:v]trim=start=${f2(absStart)}:end=${f2(absStart + scene.dur * plan.speed)},setpts=(PTS-STARTPTS)/${plan.speed},` +
    `eq=brightness=-0.20:saturation=0.78,fps=30[bg];` +
    `[1:v]format=rgba,fade=in:st=0:d=0.8:alpha=1,fade=out:st=${f2(scene.dur - 0.8)}:d=0.8:alpha=1[ov];` +
    `[bg][ov]overlay=0:0:eof_action=pass,tpad=stop_mode=clone:stop_duration=${scene.dur.toFixed(2)},trim=end=${scene.dur.toFixed(2)},setpts=PTS-STARTPTS,format=yuv420p[v]`;
  await run('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-ss', '0', '-i', path.join(TAKES, meta.file).replaceAll('\\', '/'),
    '-framerate', '15', '-i', path.join(framesDir, 'f%05d.png').replaceAll('\\', '/'),
    '-filter_complex', fc, '-map', '[v]', '-t', scene.dur.toFixed(2),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', mp4.replaceAll('\\', '/'),
  ]);
  fs.rmSync(framesDir, { recursive: true, force: true });
  return mp4;
}

async function renderPhonePngs(scene) {
  const plan = CLIP_PLANS[scene.id];
  if (!plan || !plan.phones) return [];
  const page = await browser.newPage({ viewport: { width: 460, height: 900 }, deviceScaleFactor: 2 });
  await page.goto('file:///' + path.join(DIR2, 'phone.html').replaceAll('\\', '/'));
  await page.waitForFunction(() => window.__ready);
  const paths = [];
  for (let i = 0; i < plan.phones.length; i++) {
    const st = plan.phones[i].state;
    await page.evaluate((s) => window.setPhone(s), st);
    await page.waitForTimeout(60);
    const box = await page.locator('#phone').boundingBox();
    const png = path.join(BUILD, `phone-${scene.id}-${i}.png`);
    await page.screenshot({ path: png, clip: box, omitBackground: true });
    paths.push(png);
  }
  await page.close();
  return paths;
}

function zoomCrop(box, z) {
  const [bx, by, bw, bh] = box;
  const cx = bx + bw / 2;
  const cy = by + bh / 2;
  const cw = 1920 / z;
  const ch = 1080 / z;
  const x0 = Math.max(0, Math.min(1920 - cw, cx - cw / 2));
  const y0 = Math.max(0, Math.min(1080 - ch, cy - ch / 2));
  return { x0, y0 };
}
function drawboxFor(box, z, x0, y0, from, to) {
  const [bx, by, bw, bh] = box;
  const X = Math.max(0, Math.round((bx - x0) * z) - 10);
  const Y = Math.max(0, Math.round((by - y0) * z) - 10);
  const W = Math.min(1920 - X, Math.round(bw * z) + 20);
  const H = Math.min(1080 - Y, Math.round(bh * z) + 20);
  return `drawbox=x=${X}:y=${Y}:w=${W}:h=${H}:color=0xEC691F@1:t=6:enable='between(t,${from},${to})'`;
}

async function renderClipBeat(scene) {
  const plan = CLIP_PLANS[scene.id];
  const meta = TAKES_META[plan.take];
  const avail = meta.endRel - plan.startRel;
  const speed = avail < scene.dur ? f2(avail / scene.dur) : 1;
  const absStart = meta.offset + plan.startRel;
  const srcLen = scene.dur * speed;
  console.log(`  ${scene.id}: take=${plan.take} absStart=${f2(absStart)} speed=${speed} srcLen=${f2(srcLen)}`);

  // Sub-segments with zoom levels; boundaries in segment-local (output) time.
  const subs = [];
  let prev = 0;
  for (const s of plan.subs) {
    const until = s.until !== undefined ? s.until : scene.dur;
    subs.push({ from: prev, to: until, box: s.box || null, z: s.z || 1 });
    prev = until;
  }
  const phonePngs = await renderPhonePngs(scene);

  const filters = [];
  // base: trim take window, apply speed, 30fps
  filters.push(`[0:v]trim=start=${f2(absStart)}:end=${f2(absStart + srcLen)},setpts=(PTS-STARTPTS)/${speed},fps=30,format=yuv420p[base]`);
  // split into subs
  const labels = subs.map((_, i) => `s${i}`);
  filters.push(`[base]split=${subs.length}${labels.map((l) => `[${l}]`).join('')}`);
  subs.forEach((sub, i) => {
    let chain = `[${labels[i]}]trim=start=${f2(sub.from)}:end=${f2(sub.to)},setpts=PTS-STARTPTS`;
    if (sub.z > 1 && sub.box) {
      const { x0, y0 } = zoomCrop(sub.box, sub.z);
      chain += `,zoompan=z='${sub.z}':x='${Math.round(x0)}':y='${Math.round(y0)}':d=1:s=1920x1080:fps=30`;
      chain += `,${drawboxFor(sub.box, sub.z, x0, y0, 0.4, Math.max(0.5, sub.to - sub.from - 0.3))}`;
    } else if (sub.box) {
      chain += `,${drawboxFor(sub.box, 1, 0, 0, 0.4, Math.max(0.5, sub.to - sub.from - 0.3))}`;
    }
    chain += `[sub${i}]`;
    filters.push(chain);
  });
  // xfade subs together
  let cur = 'sub0';
  let accDur = subs[0].to - subs[0].from;
  subs.slice(1).forEach((sub, i) => {
    const idx = i + 1;
    const outLabel = idx === subs.length - 1 ? 'vjoin' : `j${idx}`;
    filters.push(`[${cur}][sub${idx}]xfade=transition=fade:duration=${XF2}:offset=${f2(accDur - XF2)}[ ${outLabel}]`.replace('[ ', '['));
    accDur = accDur + (sub.to - sub.from) - XF2;
    cur = outLabel;
  });
  let vLabel = cur;
  if (subs.length === 1) { filters.push(`[sub0]null[vjoin]`); vLabel = 'vjoin'; }

  // phone overlays (prep each PNG stream first, then overlay onto the chain)
  plan.phones.forEach((ph, i) => {
    const inIdx = i + 1;
    const outLabel = i === plan.phones.length - 1 ? 'vout' : `pv${i}`;
    const fadeOutSt = Math.max(ph.from + 0.41, ph.to - 0.4);
    filters.push(
      `[${inIdx}:v]format=rgba,scale=430:-1,fade=in:st=${ph.from}:d=0.4:alpha=1,fade=out:st=${f2(fadeOutSt)}:d=0.4:alpha=1[ph${i}];` +
      `[${vLabel}][ph${i}]overlay=x=W-w-56:y=64:enable='between(t,${ph.from},${ph.to})'[${outLabel}]`,
    );
    vLabel = outLabel;
  });
  filters.push(`[${vLabel}]tpad=stop_mode=clone:stop_duration=${scene.dur.toFixed(2)},trim=end=${scene.dur.toFixed(2)},setpts=PTS-STARTPTS,fps=30,format=yuv420p[v]`);

  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-ss', '0', '-i', path.join(TAKES, meta.file).replaceAll('\\', '/')];
  for (const p of phonePngs) args.push('-loop', '1', '-framerate', '30', '-i', p.replaceAll('\\', '/'));
  const mp4 = path.join(BUILD, `${scene.id}.mp4`);
  args.push('-filter_complex', filters.join(';'), '-map', '[v]', '-t', scene.dur.toFixed(2),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', mp4.replaceAll('\\', '/'));
  await run('ffmpeg', args);
  return mp4;
}

// --- Captions: clause cues shared by burned ASS + sidecar/embedded SRT ---
function splitClauses(text) {
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const s of sentences) {
    if (s.length <= 120) { out.push(s); continue; }
    // long sentence: break on comma boundaries into <=120-char chunks
    const parts = s.split(/,\s+/);
    let cur = '';
    for (const p of parts) {
      if (!cur) { cur = p; continue; }
      if ((cur + ', ' + p).length <= 120) cur += ', ' + p;
      else { out.push(cur); cur = p; }
    }
    if (cur) out.push(cur);
  }
  return out;
}
function clauseCues(scene, finalStart) {
  const clauses = splitClauses(scene.text);
  const a0 = finalStart + LEAD;
  const weights = clauses.map((c) => Math.max(1.1, c.length));
  const sum = weights.reduce((a, b) => a + b, 0);
  let t = a0;
  return clauses.map((c, i) => {
    const d = (scene.audioDur * weights[i]) / sum;
    const cue = { start: f2(t), end: f2(Math.min(a0 + scene.audioDur + 0.3, t + d)), text: c };
    t += d;
    return cue;
  });
}
const srtTime = (s) => {
  const ms = Math.round(s * 1000);
  const h = Math.floor(ms / 3600000); const m = Math.floor(ms % 3600000 / 60000);
  const sec = Math.floor(ms % 60000 / 1000); const rest = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(rest).padStart(3, '0')}`;
};
const assTime = (s) => {
  const cs = Math.round(s * 100);
  const h = Math.floor(cs / 360000); const m = Math.floor(cs % 360000 / 6000);
  const sec = Math.floor(cs % 6000 / 100); const rest = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(rest).padStart(2, '0')}`;
};

// --- Render beats ---
const overlayPage = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const beatMp4s = [];
for (const scene of scenes) {
  let mp4;
  const existing = path.join(BUILD, `${scene.id}.mp4`);
  if (process.env.REUSE === '1' && fs.existsSync(existing) && fs.statSync(existing).size > 100000) {
    console.log(`beat ${scene.id}: reusing ${existing}`);
    beatMp4s.push(existing);
    continue;
  }
  if (scene.kind === 'html') mp4 = await renderHtmlBeat(scene);
  else if (scene.kind.startsWith('overlay')) mp4 = await renderOverlayBeat(scene, overlayPage);
  else mp4 = await renderClipBeat(scene);
  beatMp4s.push(mp4);
  console.log(`beat ${scene.id} (${scene.kind}): ${scene.dur.toFixed(1)}s -> ${path.basename(mp4)}`);
}
await overlayPage.close();
await browser.close();
for (const f of fs.readdirSync(BUILD)) if (f.startsWith('phone-')) fs.rmSync(path.join(BUILD, f), { force: true });

// --- Final starts (after crossfade overlaps) + cues ---
let acc = 0;
const finalStarts = scenes.map((s) => { const v = f2(acc); acc += s.dur - XF; return v; });
// HTML beats carry their own clause caption bar in-stage; burned ASS covers the rest.
// The SRT (sidecar + embedded) carries every beat.
const allCues = scenes.flatMap((s, i) => clauseCues(s, finalStarts[i]));
const assCues = scenes.flatMap((s, i) => (s.kind === 'html' ? [] : clauseCues(s, finalStarts[i])));

// ASS (burned) + SRT (sidecar + embedded)
const assHeader = `[Script Info]\nTitle: AUreka demo v2\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,42,&H00FFFFFF,&H0000FFFF,&H90000000,&H90000000,0,0,0,0,100,100,0,0,3,2,0,2,60,60,40,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
const assBody = assCues.map((c) => `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Default,,0,0,0,,${c.text.replaceAll('\\', '\\\\').replaceAll('{', '\\{').replaceAll('}', '\\}')}`).join('\n');
const assPath = path.join(BUILD, 'captions.ass');
fs.writeFileSync(assPath, assHeader + assBody + '\n', 'utf8');
const srt = allCues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');
fs.writeFileSync(OUTSRT.replaceAll('\\', '/'), srt, 'utf8');

// --- Assemble: xfade chain + VO mix + burned captions + embedded subs ---
const filters = [];
scenes.forEach((s, i) => filters.push(`[${i}:v]format=yuv420p,fps=30,setpts=PTS-STARTPTS[v${i}]`));
let cur = 'v0';
let accDur = scenes[0].dur;
scenes.slice(1).forEach((s, i) => {
  const idx = i + 1;
  const outLabel = idx === scenes.length - 1 ? 'vx' : `x${idx}`;
  filters.push(`[${cur}][v${idx}]xfade=transition=fade:duration=${XF}:offset=${f2(accDur - XF)}[${outLabel}]`);
  accDur = accDur + s.dur - XF;
  cur = outLabel;
});
filters.push(`[${cur}]subtitles='${assPath.replaceAll('\\', '/').replaceAll("'", "\\'").replaceAll(':', '\\:')}'[vfinal]`);
const audioDelays = scenes.map((s, i) => {
  const dms = Math.round((finalStarts[i] + LEAD) * 1000);
  return `[${scenes.length + i}:a]adelay=${dms}|${dms}[a${i}]`;
});
const mixIn = scenes.map((_, i) => `[a${i}]`).join('');
filters.push(...audioDelays,
  `${mixIn}amix=inputs=${scenes.length}:normalize=0,alimiter=limit=0.95,aresample=48000,pan=stereo|c0=c0|c1=c0,apad=whole_dur=${finalTotal.toFixed(2)},afade=t=out:st=${f2(finalTotal - 1.2)}:d=1.2[aout]`);

const args = ['-y', '-hide_banner', '-loglevel', 'error'];
for (const mp4 of beatMp4s) args.push('-i', mp4.replaceAll('\\', '/'));
for (const s of scenes) args.push('-i', path.join(AUDIO, `${s.id}.mp3`).replaceAll('\\', '/'));
args.push('-i', OUTSRT.replaceAll('\\', '/'));
args.push('-filter_complex', filters.join(';'),
  '-map', '[vfinal]', '-map', '[aout]', '-map', `${scenes.length * 2}:s`,
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '19', '-preset', 'medium', '-r', '30',
  '-c:a', 'aac', '-b:a', '160k', '-c:s', 'mov_text', '-metadata:s:s:0', 'language=eng',
  '-movflags', '+faststart', '-t', finalTotal.toFixed(2), OUT.replaceAll('\\', '/'));
await run('ffmpeg', args);
console.log(`Built ${OUT} (${duration(OUT).toFixed(1)}s) + ${OUTSRT}`);
const appSecs = scenes.filter((s) => s.kind.startsWith('clip') || s.kind.startsWith('overlay')).reduce((a, s) => a + s.dur, 0);
console.log(`App-footage beats: ${f2(appSecs)}s of gross ${grossTotal}s = ${(100 * appSecs / grossTotal).toFixed(1)}% (final ${finalTotal}s after crossfades)`);
console.log('Beat starts (final):', scenes.map((s, i) => `${s.id}@${finalStarts[i]}+${s.dur}`).join(' '));
