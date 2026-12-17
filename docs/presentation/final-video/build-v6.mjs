import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

/**
 * AUreka demo film v3 assembler.
 * Fixes vs v2 (independent 6/10 frame review):
 *  - Recording-mode app build (see recordingMode.ts) for all takes: no
 *    simulated-code hints or dev test controls on screen.
 *  - Phone mockup slides away before every highlight; builder geometrically
 *    verifies phone bbox ∩ highlight bbox = ∅ at 0.25s sampling.
 *  - Smooth camera zooms (1.8–2.5×, eased in/hold/eased out ~1.2s ramps) on
 *    every highlight, timed to drive-time marks; moment-title chips.
 *  - Intro = live unblurred app footage with small lower-third callouts
 *    (no modal, no blur/dim). Comparison/results shortened to ~35s total
 *    with live audit/dashboard footage behind semi-opaque panels.
 *  - Phone keypad touch ripples (desktop cursor kept off the phone lane);
 *    captions ≤2 lines × ~42 chars (ASS \N wrap), re-timed clauses.
 *  - Narration re-synthesized at +6% rate (Edge en-IN-PrabhatNeural, 0 spend).
 * Usage: node docs/presentation/final-video/build-v3.mjs   (REUSE=1 to reuse beat mp4s)
 */
const DIR2 = fileURLToPath(new URL('.', import.meta.url)).replace(/\\$/, '');
const ROOT = path.resolve(DIR2, '..', '..', '..');
const AUDIO = path.join(DIR2, 'audio3');
const TAKES = path.join(DIR2, 'takes');
const BUILD = path.join(DIR2, 'build6');
const OUT = path.join(ROOT, 'docs', 'final', 'AUreka-demo-final-v6.mp4');
const OUTSRT = path.join(ROOT, 'docs', 'final', 'AUreka-demo-final-v6.srt');
const FPS = 30;
const LEAD = 0.35; // v5: trimmed joins (was 0.9 -> ~2.2s silences)
const PAD = 0.7; // v5: trimmed joins (was 1.5)
const XF = 0.35;
const XF2 = 0.3;
const ZIN = 1.2;
const PHONE_W = 380;
const PHONE_H = 340; // v5: caption card (no phone frame/status bar; phone.html renders #phone at 380x340)
const PHONE_X = 44;
const PHONE_Y = 1080 - PHONE_H - 24;
const POLICY_RECT = [1000, 0, 920, 1080]; // gateway verdict/policy column (phone must never intersect)
fs.mkdirSync(BUILD, { recursive: true });

const spec = JSON.parse(fs.readFileSync(path.join(DIR2, 'narration-v3.json'), 'utf8'));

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
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => { const c = clamp01(x); return c * c * (3 - 2 * c); };

// --- Audio trim pre-pass: strip TTS head/tail silence so beat joins have no dead air ---
const TRIM_DIR = path.join(BUILD, 'audio-trim');
fs.mkdirSync(TRIM_DIR, { recursive: true });
for (const beat of spec.beats) {
  const src = path.join(AUDIO, `${beat.id}.mp3`);
  const dst = path.join(TRIM_DIR, `${beat.id}.wav`);
  if (!fs.existsSync(dst) || fs.statSync(dst).mtimeMs < fs.statSync(src).mtimeMs) {
    await run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', src.replaceAll('\\', '/'),
      '-af', 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse',
      '-ar', '44100', '-ac', '1', dst.replaceAll('\\', '/')]);
  }
}
const audioFile = (id) => path.join(TRIM_DIR, `${id}.wav`);

// --- Timeline (durations from trimmed audio) ---
let start = 0;
const scenes = spec.beats.map((beat) => {
  const audio = duration(audioFile(beat.id));
  const pad = { n01: 0.0, n05: 0.5, n10: 0.4 }[beat.id] ?? PAD;
  const dur = Math.max(beat.minSeconds, Math.ceil((audio + LEAD + pad) * 10) / 10);
  const scene = { ...beat, start: Math.round(start * 1000) / 1000, dur, audioDur: f2(audio) };
  start += dur;
  return scene;
});
const grossTotal = f2(start);
const finalTotal = f2(grossTotal - XF * (scenes.length - 1));
console.log(`Timeline: ${scenes.length} beats, gross ${grossTotal}s, after crossfades ${finalTotal}s`);
if (finalTotal < 170 || finalTotal > 210) console.log(`WARNING: final ${finalTotal}s outside 170-210 v5 target`);

// --- Kernel take calibration (sweep-end absolute offsets from contact sheets) ---
const TAKES_META = {
  bg: { file: 'take-bg.mp4', offset: 24.3, endRel: 26.1 },
  info: { file: 'take-info.mp4', offset: 15.9, endRel: 13.4 },
  pers: { file: 'take-pers.mp4', offset: 20.4, endRel: 17.4 },
  transfer: { file: 'take-transfer.mp4', offset: 17.4, endRel: 16.9 },
  action: { file: 'take-action.mp4', offset: 28.0, endRel: 71.5 } // v6 manual take v4; offset calibrated vs banner/verdict/case frames // calibrated vs card/verdict/case frames // v6 manual take; offset calibrated vs reqChanged/committed/case frames // v6 manual paced take (dwells); marks in sync-v6.md,
};
// v4 re-record marks (rel T0/sweepEnd, live-poll drives):
// bg: typingQ 3.9, clarifySeen 5.4, answerSeen 7.1, workspaceView 10.0, auditStart 10.0,
//   auditEnd 14.0, frictionStart 15.5, frictionEnd 19.5, backLive 20.9, end 25.3
// info: typingQ 3.9, clarifySeen 5.4, answerSeen 7.0, whyView 8.2, end 12.7
// pers: typingQ 3.0, otpPending 4.4, tapOtp 5.1, maturitySeen 6.6, payoutSeen 8.6, payoutScroll 11.1, end 16.6
// action: scrollSettled 0.4, requestChanged 8.1, wapas 15.5, dashboard 27.1, end 32.9
// transfer: typingQ 3.3, otpPending 4.8, tapOtp 5.4, emiSeen 8.4, packetSeen 10.3, packetView 11.6, end 16.2

const CLIP_PLANS = {
  n04: {
    take: 'info', startRel: 0.0, speed: 0.6, chip: 'Moment 1 · Informational — Hindi FD rates',
    subs: [
      { until: 13.8 },
      { box: [64, 649, 875, 151], z: 2.0, driftX: -14 }, // window x[21,981] in column gaps; Why border rect from take frame
    ],
    phones: [
      { from: 3.0, to: 10.4, state: { caption: 'Varisht nagrik ke liye FD par byaj rate kya hai?', gloss: 'Asking: senior-citizen FD rates?', state: 'Agent clarifying tenure…', lang: 'hi', ripple: true } },
      { from: 10.5, outAt: 13.2, state: { caption: 'Do saal · senior citizen slab', gloss: 'Answer: 2-year senior slab', state: 'Answered from approved slab ✓', lang: 'hi' } },
    ],
  },
  n05: {
    take: 'pers', startRel: 0.0, speed: 0.87, chip: 'Moment 2 · Personalised — FD maturity',
    subs: [
      { until: 6.9 },
      { until: 10.2, box: [81, 218, 777, 97], z: 1.95, driftY: 12 }, // window x[0,985] keeps Send Turn whole; maturity border rect
      { until: 15.8 },
      { box: [81, 218, 777, 97], z: 1 }, // box-only tail after scroll-back (bubble stationary again; no crop)
    ],
    phones: [
      { from: 4.6, outAt: 6.2, state: { caption: 'Maturity date ke liye ek code pathaya gaya', gloss: 'Code sent — enter it on the keypad', state: 'Secure keypad — digits never spoken', dots: '••••', lang: 'hi', ripple: true } },
      { from: 12.6, outAt: 14.6, state: { caption: 'Usse kitna milega?', gloss: 'Same FD — indicative payout?', state: 'Same scoped context · indicative payout + tax caveat', lang: 'hi' } },
    ],
  },
  n06: {
    take: 'action', startRel: 0.3, speed: 1.5, chip: 'Moment 3 · Controlled action — recovery',
    subs: [
      { until: 5.0 },
      { until: 11.3, box: [64, 701, 875, 379], z: 2.0, driftX: -14 }, // keypad visible-portion step zoom, preview OTP pending
      { until: 14.2, box: [64, 35, 875, 125], z: 2.0, driftX: -14 }, // DOM rect: Request changed banner
      { until: 18.4, box: [64, 701, 875, 379], z: 2.0, driftX: -14 }, // keypad step zoom, fresh code pending
      { until: 24.2, box: [1424, 465, 424, 218], z: 2.0, driftX: -10 }, // green TRUSTED GATEWAY VERDICT card (Verified match receipt)
      { until: 30.9, box: [1020, 517, 828, 255], z: 1.96, driftX: -10 }, // DOM rect: bank state TEMP_BLOCKED
      { until: 35.5 },
      { until: 41.0, box: [64, 35, 875, 125], z: 2.0, driftX: -14 }, // DOM rect: Case card (earlier verification does not carry over)
      {},
    ],
    phones: [
      { from: 1.2, outAt: 4.3, state: { caption: 'Kisi ne mera card use karke payment kiya hai', gloss: 'Card misused — preview first', state: 'Preview shown before any action', lang: 'hi', ripple: true } },
      { from: 11.2, outAt: 12.9, state: { caption: 'Nahi nahi — sirf temporary block karo', gloss: 'Changed mind: temporary only', state: 'Permanent request cancelled · old code dead', warn: true, lang: 'hi' } },
      { from: 17.8, outAt: 21.8, state: { caption: 'Temporary block confirm ho gaya', gloss: 'Temp block committed — receipt verified', state: 'Bank confirmed ✓ audit hash chained', lang: 'hi' } },
      { from: 29.4, outAt: 36.9, state: { caption: 'Call disconnect · caller calls back (Hindi)', gloss: 'Welcome back — same case resumes', state: 'Case resumed after fresh verification ✓', lang: 'hi' } },
      { from: 39.5, state: { caption: 'Balance padha gaya — fresh code par', gloss: 'Balance read under the fresh code', state: 'Same case · scoped read confirmed ✓', lang: 'hi' } },
    ],
  },
  n07: {
    take: 'transfer', startRel: 0.3, speed: 0.72, chip: 'Moment 4 · Human transfer — Loans desk',
    subs: [
      { until: 15.9 },
      { box: [1020, 468, 828, 148], z: 1.95, driftX: -10 }, // packet card border rect measured from take frame
    ],
    phones: [
      { from: 1.5, outAt: 11.8, state: { caption: 'Mera loan balance aur bache hue EMIs batao?', gloss: 'Loan balance + pending EMIs?', state: 'Verifying before any read · scoped OTP', lang: 'hi', ripple: true } },
      { from: 12.9, outAt: 16.3, state: { caption: 'Foreclosure closure fee kitni padegi?', gloss: 'Foreclosure fee — not in approved data', state: 'Not in approved data → warmed to Loans desk', lang: 'hi' } },
      { from: 17.3, state: { caption: 'Masked packet taiyaar hai', gloss: 'Masked packet — loans team queue', state: 'Dept loans · masked fields only ✓', lang: 'hi' } },
    ],
  },
};
const OVERLAY_PLANS = {
  n02: { take: 'bg', startRel: 0.2, html: 'overlay3.html' },
  n03: { take: 'bg', startRel: 8.8, html: 'overlay3.html' },
  n08: { take: 'bg', startRel: 10.2, html: 'scenes3.html' },
  n09: { take: 'bg', startRel: 15.3, html: 'scenes3.html' }, // v6: friction/dashboard segment of bg take (action take now ends on dashboard rel51.9+; bg segment has more motion)
};

// --- Geometry helpers (overlap verification) ---
function cropOffsetFor(box, z) {
  const [bx, by, bw, bh] = box;
  if (bw > 1920 / z + 0.5 || bh > 1080 / z + 0.5) {
    throw new Error(`Zoom window slices element: box ${bw}x${bh} exceeds ${Math.round(1920 / z)}x${Math.round(1080 / z)} at z=${z}`);
  }
  const cx = bx + bw / 2;
  const cy = by + bh / 2;
  const cw = 1920 / z;
  const ch = 1080 / z;
  return {
    x0: Math.max(0, Math.min(1920 - cw, cx - cw / 2)),
    y0: Math.max(0, Math.min(1080 - ch, cy - ch / 2)),
  };
}
function paddedBox(box) {
  const [bx, by, bw, bh] = box;
  return [Math.max(0, bx - 12), Math.max(0, by - 12), bw + 24, bh + 24];
}
function transformedBox(box, z) {
  const pb = paddedBox(box);
  const { x0, y0 } = cropOffsetFor(pb, z);
  const [bx, by, bw, bh] = pb;
  return [(bx - x0) * z, (by - y0) * z, bw * z, bh * z];
}
function subList(plan, dur) {
  const subs = [];
  let prev = 0;
  plan.subs.forEach((s, idx) => {
    const until = s.until !== undefined ? s.until : dur;
    subs.push({ from: prev, to: until, box: s.box || null, z: s.z || 1, driftX: s.driftX || 0, driftY: s.driftY || 0, idx });
    prev = until;
  });
  // Extend the last sub's source by the xfade overlaps so the joined chain
  // ends exactly at dur (no padded static tail).
  if (subs.length > 1) subs[subs.length - 1].to += XF2 * (subs.length - 1);
  return subs;
}
function effFrom(sub) {
  return sub.from - XF2 * sub.idx;
}
function effTo(sub) {
  return sub.to - XF2 * sub.idx;
}
function zAt(sub, t) {
  const D = sub.to - sub.from;
  const lt = t - effFrom(sub);
  if (lt < 0 || lt > D) return 1;
  const effD = effTo(sub) - effFrom(sub);
  const localT = Math.min(lt, effD);
  return sub.z; // v5.2 step zoom (constant per sub)
}
function phoneEnd(ph) {
  return ph.outAt !== undefined ? ph.outAt + 0.5 : (ph.to !== undefined ? ph.to : Infinity);
}
function phoneSlideX(ph, t) {
  let x = -(PHONE_W + 20) + (PHONE_W + PHONE_X + 20) * clamp01((t - ph.from) / 0.5);
  if (ph.outAt !== undefined && t >= ph.outAt) x = PHONE_X - (PHONE_W + 24) * clamp01((t - ph.outAt) / 0.5);
  return x;
}
function phoneRectAt(ph, t) {
  const end = phoneEnd(ph);
  if (t < ph.from || t > end) return null;
  const x = phoneSlideX(ph, t);
  if (x + PHONE_W <= 0) return null;
  return [x, PHONE_Y, PHONE_W, PHONE_H];
}
function verifyOverlaps(scene, plan, dur) {
  const subs = subList(plan, dur);
  const violations = [];
  for (let t = 0; t <= dur; t += 0.25) {
    const sub = subs.find((s) => t >= effFrom(s) && t < effTo(s)) || subs[subs.length - 1];
    if (!sub || !sub.box) continue;
    const rect = transformedBox(sub.box, zAt(sub, t));
    for (const ph of plan.phones || []) {
      const pr = phoneRectAt(ph, t);
      if (!pr) continue;
      const pix = Math.min(pr[0] + pr[2], POLICY_RECT[0] + POLICY_RECT[2]) - Math.max(pr[0], POLICY_RECT[0]);
      const piy = Math.min(pr[1] + pr[3], POLICY_RECT[1] + POLICY_RECT[3]) - Math.max(pr[1], POLICY_RECT[1]);
      if (pix > 4 && piy > 4) violations.push(`${scene.id} t=${t.toFixed(2)} PHONE∩POLICY ix=${Math.round(pix)} iy=${Math.round(piy)}`);
      const ix = Math.min(rect[0] + rect[2], pr[0] + pr[2]) - Math.max(rect[0], pr[0]);
      const iy = Math.min(rect[1] + rect[3], pr[1] + pr[3]) - Math.max(rect[1], pr[1]);
      if (ix > 4 && iy > 4) violations.push(`${scene.id} t=${t.toFixed(2)} sub[${sub.from}-${sub.to}] ix=${Math.round(ix)} iy=${Math.round(iy)}`);
    }
  }
  if (violations.length) {
    console.log(`OVERLAP VIOLATIONS ${scene.id}:\n  ${violations.slice(0, 12).join('\n  ')}`);
    throw new Error(`Phone/highlight overlap in ${scene.id} (${violations.length} samples)`);
  }
  console.log(`  overlap check ${scene.id}: PASS (phone ∩ highlight = ∅ at 0.25s sampling)`);
}

// --- Browser ---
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

async function renderOverlayBeat(scene, page) {
  const plan = OVERLAY_PLANS[scene.id];
  const meta = TAKES_META[plan.take];
  const avail = meta.endRel - plan.startRel;
  const speed = plan.speed !== undefined ? plan.speed : (avail < scene.dur ? f2(avail / scene.dur) : 1);
  const absStart = meta.offset + plan.startRel;
  const srcLen = scene.dur * speed;
  await page.goto('file:///' + path.join(DIR2, plan.html).replaceAll('\\', '/'));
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
  const mp4 = path.join(BUILD, `${scene.id}.mp4`);
  const bgTotalF = Math.max(1, Math.round(scene.dur * FPS));
  const zBg = `(1+0.12*on/${bgTotalF})`;
  const fc =
    `[0:v]trim=start=${f2(absStart)}:end=${f2(absStart + srcLen)},setpts=(PTS-STARTPTS)/${speed},fps=30,eq=brightness=-0.18:saturation=0.8,boxblur=2:1,` +
    `zoompan=z='1':x='0':y='0':d=1:s=1920x1080:fps=30[bg];` + // v5.1: any z>1 crops edge UI
    `[1:v]format=rgba,fade=in:st=0:d=0.8:alpha=1,fade=out:st=${f2(scene.dur - 0.8)}:d=0.8:alpha=1[ov];` +
    `[bg][ov]overlay=0:0:eof_action=pass,tpad=stop_mode=clone:stop_duration=${scene.dur.toFixed(2)},trim=end=${scene.dur.toFixed(2)},setpts=PTS-STARTPTS,format=yuv420p[v]`;
  await run('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error', '-ss', '0', '-i', path.join(TAKES, meta.file).replaceAll('\\', '/'),
    '-framerate', '15', '-i', path.join(framesDir, 'f%05d.png').replaceAll('\\', '/'),
    '-filter_complex', fc, '-map', '[v]', '-t', scene.dur.toFixed(2),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', mp4.replaceAll('\\', '/'),
  ]);
  fs.rmSync(framesDir, { recursive: true, force: true });
  console.log(`  ${scene.id}: overlay over ${plan.take} absStart=${f2(absStart)} speed=${speed}`);
  return mp4;
}

// Phone ripple frame sequence (10fps) for one beat.
async function renderPhoneFrames(scene, plan) {
  const phDir = path.join(BUILD, `phone3-${scene.id}`);
  fs.mkdirSync(phDir, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 460, height: 900 }, deviceScaleFactor: 2 });
  await page.goto('file:///' + path.join(DIR2, 'phone.html').replaceAll('\\', '/'));
  await page.waitForFunction(() => window.__ready);
  const box = await page.locator('#phone').boundingBox();
  const PFPS = 10;
  const count = Math.ceil(scene.dur * PFPS);
  const empty = { caption: '', state: '', dots: '', lang: 'hi' };
  for (let f = 0; f < count; f++) {
    const t = f / PFPS;
    const ph = (plan.phones || []).find((p) => t >= p.from && t <= phoneEnd(p));
    const st = ph ? { ...ph.state } : empty;
    await page.evaluate(([s, tt]) => window.setPhone(s, tt), [st, t]);
    await page.screenshot({ path: path.join(phDir, `f${String(f + 1).padStart(4, '0')}.png`), clip: box, omitBackground: true });
  }
  await page.close();
  return phDir;
}

function smoothZoomChain(sub, i) {
  const D = sub.to - sub.from;
  let chain = `trim=start=${f2(sub.from)}:end=${f2(sub.to)},setpts=PTS-STARTPTS`;
  if (sub.box && sub.z > 1) {
    const [bx, by, bw, bh] = paddedBox(sub.box);
    const cx = bx + bw / 2;
    const cy = by + bh / 2;
    const totalF = Math.round(D * 30);
    // v5.2: STEP zoom (constant z for the whole sub; the sub-to-sub xfade is
    // the transition). Eased/creep zooms sweep the crop rect across
    // neighbouring UI and slice text mid-transition — removed.
    const z = `${sub.z}`;
    const prog = `clip(on/${totalF},0,1)`;
    const dx = sub.driftX ? `+(${sub.driftX}*sin(3.14159*${prog}))` : '';
    const dy = sub.driftY ? `+(${sub.driftY}*sin(3.14159*${prog}))` : '';
    const x = `clip(${Math.round(cx)}-1920/(2*${z})${dx},0,1920-1920/${z})`;
    const y = `clip(${Math.round(cy)}-1080/(2*${z})${dy},0,1080-1080/${z})`;
    chain += `,zoompan=z='${z}':x='${x}':y='${y}':d=1:s=1920x1080:fps=30`;
    const { x0, y0 } = cropOffsetFor([bx, by, bw, bh], sub.z);
    const X = Math.max(0, Math.round((bx - x0) * sub.z));
    const Y = Math.max(0, Math.round((by - y0) * sub.z));
    const W = Math.min(1920 - X, Math.round(bw * sub.z));
    const H = Math.min(1080 - Y, Math.round(bh * sub.z));
    chain += `,drawbox=x=${X}:y=${Y}:w=${W}:h=${H}:color=0xEC691F@1:t=6:enable='between(t,0.15,${f2(Math.max(0.2, D - 0.15))})'`; // v5.2 step zoom: box valid whole sub
  } else if (sub.box) {
    const [bx, by, bw, bh] = paddedBox(sub.box);
    const X = Math.max(0, bx);
    const Y = Math.max(0, by);
    const W = Math.min(1920 - X, bw);
    const H = Math.min(1080 - Y, bh);
    chain += `,drawbox=x=${X}:y=${Y}:w=${W}:h=${H}:color=0xEC691F@1:t=6:enable='between(t,0.4,${f2(Math.max(0.5, D - 0.3))})'`;
  }
  return `${chain}[sub${i}]`;
}

async function renderClipBeat(scene) {
  const plan = CLIP_PLANS[scene.id];
  const meta = TAKES_META[plan.take];
  const avail = meta.endRel - plan.startRel;
  const speed = plan.speed !== undefined ? plan.speed : (avail < scene.dur ? f2(avail / scene.dur) : 1);
  const absStart = meta.offset + plan.startRel;
  const subsPre = subList(plan, scene.dur);
  const ext = XF2 * (subsPre.length - 1);
  // Extend the take window by the xfade overlaps so the joined chain ends
  // exactly at dur with real frames (capped at the drive end; tpad covers <1s).
  const srcLen = Math.min((scene.dur + ext) * speed, avail);
  verifyOverlaps(scene, plan, scene.dur);
  console.log(`  ${scene.id}: take=${plan.take} absStart=${f2(absStart)} speed=${speed} srcLen=${f2(srcLen)}`);

  const subs = subList(plan, scene.dur);
  const filters = [];
  filters.push(`[0:v]trim=start=${f2(absStart)}:end=${f2(absStart + srcLen)},setpts=(PTS-STARTPTS)/${speed},fps=30,format=yuv420p[base]`);
  const labels = subs.map((_, i) => `s${i}`);
  filters.push(`[base]split=${subs.length}${labels.map((l) => `[${l}]`).join('')}`);
  subs.forEach((sub, i) => {
    let chain = `[${labels[i]}]${smoothZoomChain(sub, i)}`;
    filters.push(chain);
  });
  let cur = 'sub0';
  let accDur = subs[0].to - subs[0].from;
  subs.slice(1).forEach((sub, i) => {
    const idx = i + 1;
    const outLabel = idx === subs.length - 1 ? 'vjoin' : `j${idx}`;
    filters.push(`[${cur}][sub${idx}]xfade=transition=fade:duration=${XF2}:offset=${f2(accDur - XF2)}[${outLabel}]`);
    accDur = accDur + (sub.to - sub.from) - XF2;
    cur = outLabel;
  });
  let vLabel = cur;
  if (subs.length === 1) { filters.push(`[sub0]null[vjoin]`); vLabel = 'vjoin'; }

  // Moment-title chip (fade in/out via drawtext alpha)
  if (plan.chip) {
    filters.push(
      `[${vLabel}]drawtext=fontfile='C\\:/Windows/Fonts/arial.ttf':text='${plan.chip.replaceAll("'", "\\'")}':fontsize=34:fontcolor=white:x=48:y=84:box=1:boxcolor=0x39123E@0.85:boxborderw=12:enable='between(t,0.25,3.5)'[vchip]`,
    );
    vLabel = 'vchip';
  }

  // Phone ripple sequence overlay with per-window fade/slide
  const phDir = await renderPhoneFrames(scene, plan);
  const phCount = plan.phones ? plan.phones.length : 0;
  (plan.phones || []).forEach((ph, i) => {
    const outLabel = i === phCount - 1 ? 'vout' : `pv${i}`;
    const endEff = phoneEnd(ph) === Infinity ? scene.dur : phoneEnd(ph);
    const enterX = `-${PHONE_W + 20}+${PHONE_W + PHONE_X + 20}*clip((t-${f2(ph.from)})/0.5,0,1)`;
    const xExpr = ph.outAt !== undefined
      ? `'if(lt(t,${f2(ph.outAt)}),${enterX},${PHONE_X}-${PHONE_W + 24}*clip((t-${f2(ph.outAt)})/0.5,0,1))'`
      : `'${enterX}'`;
    filters.push(
      `[1:v]format=rgba,scale=${PHONE_W}:-1[ph${i}];` +
      `[${vLabel}][ph${i}]overlay=x=${xExpr}:y=${PHONE_Y}:enable='between(t,${ph.from},${f2(endEff)})'[${outLabel}]`,
    );
    vLabel = outLabel;
  });
  filters.push(`[${vLabel}]tpad=stop_mode=clone:stop_duration=${scene.dur.toFixed(2)},trim=end=${scene.dur.toFixed(2)},setpts=PTS-STARTPTS,fps=30,format=yuv420p[v]`);

  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-ss', '0', '-i', path.join(TAKES, meta.file).replaceAll('\\', '/')];
  args.push('-framerate', '10', '-i', path.join(phDir, 'f%04d.png').replaceAll('\\', '/'));
  const mp4 = path.join(BUILD, `${scene.id}.mp4`);
  args.push('-filter_complex', filters.join(';'), '-map', '[v]', '-t', scene.dur.toFixed(2),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', mp4.replaceAll('\\', '/'));
  await run('ffmpeg', args);
  fs.rmSync(phDir, { recursive: true, force: true });
  return mp4;
}

// --- Captions: ≤84-char clauses; ASS wrapped at ~42 chars/line ---
function splitClauses(text) {
  // v5: segment at sentence/clause boundaries only (;.!? and commas), then pack
  // whole segments into <=84-char cues; a lone >84 segment is word-split last.
  const segs = [];
  for (const s of text.split(/(?<=[.!?;:])\s+/)) {
    const parts = s.split(/,\s+/);
    parts.forEach((pt, i) => {
      const seg = (i < parts.length - 1 ? pt + ',' : pt).trim();
      if (seg) segs.push(seg);
    });
  }
  const cues = [];
  let cur = '';
  const flush = () => { if (cur) { cues.push(cur); cur = ''; } };
  const pushLong = (seg) => {
    // balanced split near the middle (no dangling tail fragments)
    const words = seg.split(/\s+/);
    let best = null;
    let left = '';
    for (let i = 0; i < words.length - 1; i++) {
      left = (left ? left + ' ' : '') + words[i];
      const right = words.slice(i + 1).join(' ');
      if (left.length > 62 || right.length > 84) continue;
      const score = Math.abs(left.length - right.length);
      if (!best || score < best.score) best = { score, left, right };
    }
    if (best && best.left.length >= 24 && best.right.length >= 24) { cues.push(best.left, best.right); return; }
    let c = '';
    for (const w of words) {
      if (c && (c + ' ' + w).length > 84) { cues.push(c); c = w; }
      else c = c ? c + ' ' + w : w;
    }
    if (c) cues.push(c);
  };
  for (const seg of segs) {
    if (seg.length > 84) { flush(); pushLong(seg); continue; }
    if (!cur) { cur = seg; continue; }
    if ((cur + ' ' + seg).length <= 84) cur += ' ' + seg;
    else { flush(); cur = seg; }
  }
  flush();
  return cues;
}
function clauseCues(scene, finalStart) {
  let clauses = splitClauses(scene.text);
  const a0 = finalStart + LEAD;
  // v5: merge cues that would flash <1.1s into a neighbour (<=84 chars kept)
  let merged = true;
  while (merged && clauses.length > 1) {
    merged = false;
    const sum = clauses.reduce((a, c) => a + Math.max(1.1, c.length), 0);
    const durs = clauses.map((c) => (scene.audioDur * Math.max(1.1, c.length)) / sum);
    const i = durs.findIndex((d) => d < 1.1);
    if (i < 0) break;
    if (i + 1 < clauses.length && (clauses[i] + ' ' + clauses[i + 1]).length <= 84) {
      clauses.splice(i, 2, clauses[i] + ' ' + clauses[i + 1]); merged = true;
    } else if (i > 0 && (clauses[i - 1] + ' ' + clauses[i]).length <= 84) {
      clauses.splice(i - 1, 2, clauses[i - 1] + ' ' + clauses[i]); merged = true;
    } else break;
  }
  const weights = clauses.map((c) => Math.max(1.1, c.length));
  const sum = weights.reduce((a, b) => a + b, 0);
  let t = a0;
  return clauses.map((c, idx) => {
    const d = (scene.audioDur * weights[idx]) / sum;
    const cue = { start: f2(t), end: f2(Math.min(a0 + scene.audioDur + 0.3, t + d)), text: c };
    t += d;
    return cue;
  });
}
function wrapLines(text) {
  if (text.length <= 42) return [text];
  // single balanced split: two lines, never truncated
  const words = text.split(' ');
  let best = null;
  let left = '';
  for (let i = 0; i < words.length - 1; i++) {
    left = (left ? left + ' ' : '') + words[i];
    const right = words.slice(i + 1).join(' ');
    const score = Math.max(left.length, right.length);
    if (!best || score < best.score) best = { score, left, right };
  }
  return best ? [best.left, best.right] : [text];
}
function wrap42(text) {
  return wrapLines(text).join('\\N');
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
for (const f of fs.readdirSync(BUILD)) if (f.startsWith('phone3-')) fs.rmSync(path.join(BUILD, f), { recursive: true, force: true });

// --- Final starts + cues ---
let acc = 0;
const finalStarts = scenes.map((s) => { const v = f2(acc); acc += s.dur - XF; return v; });
const allCues = scenes.flatMap((s, i) => clauseCues(s, finalStarts[i]));
const assCues = scenes.flatMap((s, i) => (s.kind === 'html' ? [] : clauseCues(s, finalStarts[i])));

const assHeader = `[Script Info]\nTitle: AUreka demo v3\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,36,&H00FFFFFF,&H0000FFFF,&H1A000000,&H1A000000,0,0,0,0,100,100,0,0,3,2,0,2,60,60,40,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
const assBody = assCues.map((c) => `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Default,,0,0,0,,${wrap42(c.text.replaceAll('\\', '\\\\').replaceAll('{', '\\{').replaceAll('}', '\\}'))}`).join('\n');
const assPath = path.join(BUILD, 'captions.ass');
fs.writeFileSync(assPath, assHeader + assBody + '\n', 'utf8');
const srt = allCues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${wrapLines(c.text).join('\n')}\n`).join('\n');
fs.writeFileSync(OUTSRT.replaceAll('\\', '/'), srt, 'utf8');

// --- Assemble ---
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
const stripWin = [];
for (const c of assCues) {
  const a = f2(Math.max(0, c.start - 0.05));
  const b = f2(c.end + 0.05);
  const last = stripWin[stripWin.length - 1];
  if (last && a - last[1] < 0.25) last[1] = Math.max(last[1], b);
  else stripWin.push([a, b]);
}
const stripEnable = stripWin.map(([a, b]) => `between(t,${f2(a)},${f2(b)})`).join('+');
filters.push(`[${cur}]drawbox=x=0:y=940:w=1920:h=140:color=black@0.82:t=fill:enable='${stripEnable}'[vstrip]`);
filters.push(`[vstrip]subtitles='${assPath.replaceAll('\\', '/').replaceAll("'", "\\'").replaceAll(':', '\\:')}'[vfinal]`);
const audioDelays = scenes.map((s, i) => {
  const dms = Math.round((finalStarts[i] + LEAD) * 1000);
  return `[${scenes.length + i}:a]adelay=${dms}|${dms}[a${i}]`;
});
// Agent-voice turns (Neerja, distinct from narrator Prabhat): placed at
// reply-appearance marks and FOREGROUNDED by sidechain-ducking narration.
const AGENT_CLIPS = [
  { file: 'a06a.mp3', beat: 'n06', at: 0.5, maxDur: 11.9, text: 'Namaste! Main AUreka hoon, AU Small Finance Bank ka voice assistant. Aapki suraksha ke liye yeh call record aur audit ki jaati hai.' },
  { file: 'a04b.mp3', beat: 'n04', at: 11.9, maxDur: 8.2, text: 'Senior citizen FD interest rates per annum. Do saal ke liye saat point paanch zero percent.' },
  { file: 'a05a.mp3', beat: 'n05', at: 4.6, maxDur: 7.6, tempo: 1.35, text: 'Maine aapke registered mobile par ek code bheja hai. Kripya use keypad par type kijiye. Bolkar mat bataiye.' },
  { file: 'a05c.mp3', beat: 'n05', at: 12.4, maxDur: 7.0, tempo: 1.35, text: 'Usse aapko lagbhag do lakh rupaye milenge. Koi bhi payout figure sirf indicative hoga, aur TDS lag sakta hai.' },
  { file: 'a07b.mp3', beat: 'n07', at: 11.0, maxDur: 9.4, tempo: 1.4, text: 'Aapke loan ending 8420 ka balance rupaye chalis hazaar hai. EMI rupaye do hazaar do sau, chhah EMIs paid aur atharah EMIs baaki hain.' },
];
// Synthesize any missing agent clips (Edge en-IN-NeerjaNeural, free; PYTHONPATH
// expected at %TEMP%/opencode/edge-tts-lib per v1 builder convention).
for (const c of AGENT_CLIPS) {
  const dst = path.join(AUDIO, 'agent', c.file);
  if (!fs.existsSync(dst)) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const txt = dst.replace(/\.mp3$/, '.txt');
    fs.writeFileSync(txt, c.text, 'utf8');
    await run('python', ['-m', 'edge_tts', '--voice', 'en-IN-NeerjaNeural', '--file', txt.replaceAll('\\', '/'), '--write-media', dst.replaceAll('\\', '/')], { env: { ...process.env, PYTHONPATH: path.join(os.tmpdir(), 'opencode', 'edge-tts-lib') } });
  }
}
const beatIndex = Object.fromEntries(scenes.map((s, i) => [s.id, i]));
const agentDelays = AGENT_CLIPS.map((c, i) => {
  const startAt = finalStarts[beatIndex[c.beat]] + c.at;
  const dms = Math.round(startAt * 1000);
  const inIdx = scenes.length * 2 + i;
  return `[${inIdx}:a]${c.tempo ? `atempo=${c.tempo},` : ''}atrim=end=${c.maxDur},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.3,afade=t=out:st=${f2(c.maxDur - 1.2)}:d=1.2,volume=0.85,adelay=${dms}|${dms},aresample=48000[g${i}]`;
});
const narrMix = scenes.map((_, i) => `[a${i}]`).join('');
const agentMix = AGENT_CLIPS.map((_, i) => `[g${i}]`).join('');
// Manual gain rides: duck narration by up to 78% inside each agent-clip window
// (trapezoid ramps 0.3s). Avoids sidechaincompress EOF/deadlock behaviour.
const duckTerms = AGENT_CLIPS.map((c) => {
  const s = finalStarts[beatIndex[c.beat]] + c.at;
  const e = s + c.maxDur;
  return `clip((t-${f2(s)})/0.3,0,1)*clip((${f2(e)}-t)/0.3,0,1)`;
}).join('+');
const duckExpr = `max(0.22,1-0.78*(${duckTerms}))`;
filters.push(...audioDelays, ...agentDelays,
  `${narrMix}amix=inputs=${scenes.length}:normalize=0[narrbus]`,
  `${agentMix}amix=inputs=${AGENT_CLIPS.length}:normalize=0[agentbus]`,
  `[narrbus]volume='${duckExpr}':eval=frame[narrduck]`,
  `[narrduck][agentbus]amix=inputs=2:normalize=0,volume=-3.10dB,alimiter=limit=0.84,aresample=48000,pan=stereo|c0=c0|c1=c0,apad=whole_dur=${finalTotal.toFixed(2)},afade=t=out:st=${f2(finalTotal - 1.2)}:d=1.2[aout]`); // v5 loudness: -3.10dB linear (v5 mix measured -14.86 LUFS / -1.77 TP at -1.96 applied -> -16.0 / ~-2.9)

const args = ['-y', '-hide_banner', '-loglevel', 'error'];
for (const mp4 of beatMp4s) args.push('-i', mp4.replaceAll('\\', '/'));
for (const s of scenes) args.push('-i', audioFile(s.id).replaceAll('\\', '/'));
for (const c of AGENT_CLIPS) args.push('-i', path.join(AUDIO, 'agent', c.file).replaceAll('\\', '/'));
args.push('-i', OUTSRT.replaceAll('\\', '/'));
args.push('-filter_complex', filters.join(';'),
  '-map', '[vfinal]', '-map', '[aout]', '-map', `${scenes.length * 2 + AGENT_CLIPS.length}:s`,
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '19', '-preset', 'medium', '-r', '30',
  '-c:a', 'aac', '-b:a', '160k', '-c:s', 'mov_text', '-metadata:s:s:0', 'language=eng',
  '-movflags', '+faststart', '-t', finalTotal.toFixed(2), OUT.replaceAll('\\', '/'));
await run('ffmpeg', args);
console.log(`Built ${OUT} (${duration(OUT).toFixed(1)}s) + ${OUTSRT}`);
const appSecs = scenes.filter((s) => s.kind.startsWith('clip') || s.kind.startsWith('overlay')).reduce((a, s) => a + s.dur, 0);
console.log(`App-behind beats: ${f2(appSecs)}s of gross ${grossTotal}s = ${(100 * appSecs / grossTotal).toFixed(1)}% (final ${finalTotal}s after crossfades; frame-measured % measured separately)`);
console.log('Beat starts (final):', scenes.map((s, i) => `${s.id}@${finalStarts[i]}+${s.dur}`).join(' '));
