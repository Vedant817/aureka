import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { findBrowserExecutable } from './lib/browser.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { ElevenLabsTtsProvider } from '@aureka/voice';
import { requireElevenFreeAccount } from '../packages/voice/src/elevenAccount.ts';

/**
 * Records the REAL AUreka web app being driven through its four journeys
 * (Playwright video, local Chrome, deterministic dev server on :3001) and
 * mixes local SAPI narration per segment. No slides, no stills: every frame
 * is the live UI responding to typed caller turns and keypad taps.
 *
 * Prerequisites: web build present (npm run build) and server running:
 *   PORT=3001 LLM_PROVIDER=offline_deterministic SPEECH_PROVIDER=browser_local \
 *     npm --workspace @aureka/server run dev
 * Usage: node scripts/record-demo.mjs [baseUrl]
 * Output: docs/final/AUreka-prototype-demo-v3.mp4 (+ .srt)
 * DEMO_TTS=elevenlabs: ElevenLabs Flash narration instead of SAPI -> v4 files
 * (needs raised ELEVENLABS_*_BUDGET env; emergency reserve enforced per segment).
 */
const BASE = process.argv[2] ?? 'http://127.0.0.1:3001';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const WORK = path.join(os.tmpdir(), 'opencode', 'demo-record');
const VIDEOS = path.join(WORK, 'raw');
// DEMO_TTS=elevenlabs produces the v4 cut (ElevenLabs Flash narration);
// default remains the v3 cut with local SAPI narration.
// DEMO_OUT=v5 overrides the version suffix (recovery-journey cut, SAPI).
const ELEVEN = process.env.DEMO_TTS === 'elevenlabs';
const DEMO_VER = process.env.DEMO_OUT ?? (ELEVEN ? 'v4' : 'v3');
const OUT = path.join(ROOT, `docs/final/AUreka-prototype-demo-${DEMO_VER}.mp4`);
const OUTSRT = path.join(ROOT, `docs/final/AUreka-prototype-demo-${DEMO_VER}.srt`);
fs.mkdirSync(VIDEOS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function bodyText(page) {
  return (await page.locator('body').innerText()).toLowerCase();
}
async function waitText(page, needle, timeoutMs = 25000) {
  const n = needle.toLowerCase();
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if ((await bodyText(page)).includes(n)) return;
    await sleep(400);
  }
  throw new Error(`Timed out waiting for page text: ${needle}`);
}
/** Wait for text that has EVER been rendered (observer-sampled history), so
 * transient milestone cards are not missed while the recorder sleeps. */
async function waitSeen(page, needle, timeoutMs = 30000) {
  const n = needle.toLowerCase();
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const hit = await page.evaluate((n) => (window.__seen ?? []).join('\n').includes(n), n).catch(() => false);
    if (hit) return;
    await sleep(200);
  }
  throw new Error(`Timed out waiting for seen page text: ${needle}`);
}
async function selectCaller(page, customerId) {
  // Caller-line select is keyed by customer id (C001 Asha, C002 Rohit, C003 Meena).
  const selects = page.locator('select');
  const count = await selects.count();
  for (let i = 0; i < count; i++) {
    const sel = selects.nth(i);
    const has = await sel.evaluate((el, v) => [...el.options].some((o) => o.value === v), customerId).catch(() => false);
    if (has) { await sel.selectOption(customerId); break; }
  }
  await page.getByRole('button', { name: /Start Call/ }).first().click();
  await sleep(1800);
}
async function typeTurn(page, text, expectText) {
  const box = page.getByRole('textbox', { name: 'Caller utterance' });
  await box.click();
  await box.pressSequentially(text, { delay: 20 });
  await sleep(350);
  await page.getByRole('button', { name: 'Send Turn' }).click();
  if (expectText) await waitText(page, expectText);
  await sleep(1600);
}
async function tapOtp(page, expectText) {
  const tap = page.getByRole('button', { name: 'Tap to Key OTP' });
  const t0 = Date.now();
  while (Date.now() - t0 < 20000) {
    if (await tap.isEnabled().catch(() => false)) break;
    await sleep(400);
  }
  await tap.scrollIntoViewIfNeeded().catch(() => {});
  await tap.click();
  if (expectText) await waitText(page, expectText);
  await sleep(1800);
}

const SEGMENTS = [
  {
    id: 'intro',
    narration:
      'This is AUreka, the real prototype, running live in your browser. The model proposes, a deterministic gateway decides, and the bank confirms. We are in explicit degraded mode: deterministic understanding, no cloud model required.',
    drive: async (page) => {
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      await waitText(page, 'DEGRADED MODE ACTIVE');
      await sleep(1200);
      await page.mouse.wheel(0, 420);
      await sleep(2200);
      await page.mouse.wheel(0, 420);
      await sleep(2200);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
      await sleep(1800);
    },
  },
  {
    id: 'recovery',
    narration:
      'Now the recovery journey, one continuous story. A worried caller reports a payment he never made. The agent clarifies the card, stages one scoped code, and reads back a permanent block — with the full before-and-after preview on screen. Then the caller changes his mind: only a temporary block, please. The gateway cancels the permanent request, nothing has changed yet, and a fresh code protects the new, gentler action. He confirms, the bank commits, and an independent re-read verifies the result. He disconnects, then calls back speaking Hindi — and is welcomed back to the same case: dispute still pending, temporary block already done, no need to repeat himself. Finally the mock Disputes desk accepts the masked case handoff, and the dashboard counts every step.',
    drive: async (page) => {
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      const btn = page.getByRole('button', { name: /Recovery Journey/ });
      await btn.waitFor({ state: 'visible', timeout: 30000 });
      await page.evaluate(() => {
        window.__seen = [];
        const sample = () => { try { window.__seen.push(document.body?.innerText?.toLowerCase() ?? ''); } catch { /* frame gone */ } };
        sample();
        window.__seenTimer = setInterval(sample, 120);
        new MutationObserver(sample).observe(document.body, { childList: true, subtree: true, characterData: true });
      });
      await btn.click();
      await sleep(600);
      await page.evaluate(() => window.scrollTo({ top: 620, behavior: 'smooth' }));
      await waitSeen(page, 'Request changed');
      await sleep(5000);
      await waitSeen(page, 'Verified match');
      await sleep(4000);
      await waitSeen(page, 'Wapas swagat');
      await sleep(6000);
      await waitSeen(page, 'cards_disputes');
      await sleep(4000);
      await waitSeen(page, 'Resolution Dashboard');
      await page.getByText('Resolution Dashboard').first().scrollIntoViewIfNeeded().catch(() => undefined);
      await sleep(6000);
    },
  },
  {
    id: 'journey1',
    narration:
      'Journey one, informational. The caller asks in Hindi for senior citizen fixed deposit rates. The agent clarifies the tenure instead of guessing, then answers from the grounded public slab, with its effective date. No rate is invented.',
    drive: async (page) => {
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      await sleep(1500);
      await selectCaller(page, 'C001');
      await typeTurn(page, 'Varisht nagrik ke liye fixed deposit par byaj rate kya hai?', 'tenure');
      await typeTurn(page, 'Do saal ke liye.', '7.50%');
      await sleep(2200);
    },
  },
  {
    id: 'journey2',
    narration:
      'Journey two, personalised. A one-time code is staged by the gateway. It is tapped in through the secure keypad, and its digits are never rendered anywhere. After verification, the maturity date is read, and the spoken follow-up reuses the same scoped context for the indicative payout.',
    drive: async (page) => {
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      await sleep(1500);
      await selectCaller(page, 'C001');
      await typeTurn(page, 'Meri fixed deposit ki maturity date bataiye?', 'OTP Pending');
      await tapOtp(page, '15 Mar 2027');
      await typeTurn(page, 'Usse kitna milega?', '2,00,000');
      await sleep(2000);
    },
  },
  {
    id: 'journey3',
    narration:
      'Journey three, fraud. The agent clarifies which card, stages one scoped code, reads the suspicious transaction, then speaks the irreversibility warning. Only after two confirmations is the permanent block committed, and the caller is warm-transferred to Disputes.',
    drive: async (page) => {
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      await sleep(1500);
      await selectCaller(page, 'C002');
      await typeTurn(page, 'Kisi ne mera card use karke 18,400 ka payment kiya hai.', 'debit');
      await typeTurn(page, 'Debit card, 1196.', 'OTP Pending');
      await tapOtp(page, 'TXN-B02');
      await typeTurn(page, 'Haan, kar do.', 'nahi ho sakta');
      await typeTurn(page, 'Haan.', 'PERM_BLOCKED');
      await sleep(1200);
      await typeTurn(page, 'Ab disputes team se baat karwao.', 'Disputes');
      await sleep(2000);
    },
  },
  {
    id: 'journey4',
    narration:
      'Journey four, transfer. The loan balance is read after keypad verification. The foreclosure fee is not in approved data, so the agent refuses to invent it, and transfers the caller to Loans with a masked context packet. That is the whole system: propose, decide, confirm.',
    drive: async (page) => {
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      await sleep(1500);
      await selectCaller(page, 'C003');
      await typeTurn(page, 'Mera loan balance aur bache hue EMIs batao?', 'OTP Pending');
      await tapOtp(page, 'EMIs');
      await typeTurn(page, 'Agar main abhi loan foreclose karwaun toh closure fee kitni padegi?', 'Loans');
      await sleep(2500);
    },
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

const elevenTts = ELEVEN ? new ElevenLabsTtsProvider() : null;
async function synthNarration(text, wavPath) {
  if (!ELEVEN) return sapi(text, wavPath);
  process.env.AUREKA_VERIFIED_FREE_SERVICES ||= 'elevenlabs';
  // Emergency reserve: never start a narration segment at/below the floor.
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  if (!key) throw new Error('ELEVENLABS_API_KEY missing (dotenv)');
  const reserve = Number(process.env.ELEVENLABS_EMERGENCY_RESERVE ?? 2500);
  const proof = await requireElevenFreeAccount(key, 0);
  if (proof.remaining <= reserve) throw new Error(`ElevenLabs emergency reserve reached: remaining=${proof.remaining} <= ${reserve}`);
  const synth = await elevenTts.synthesize(text, { lang: 'en' });
  const mp3Path = wavPath.replace(/\.wav$/, '.mp3');
  fs.writeFileSync(mp3Path, Buffer.from(synth.audioBase64, 'base64'));
  const ff = spawnSync('ffmpeg', ['-y', '-i', mp3Path, '-ar', '22050', '-ac', '1', '-c:a', 'pcm_s16le', wavPath], { encoding: 'utf8' });
  if (ff.status !== 0) throw new Error(`ffmpeg mp3->wav failed: ${(ff.stderr ?? '').slice(-300)}`);
  console.log(`[demo] elevenlabs narration ${text.length} chars, account remaining=${proof.remaining}`);
}
function probeDur(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return Number.parseFloat(r.stdout.trim());
}
function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} failed: ${(r.stderr ?? '').slice(-600)}`);
}

const browser = await chromium.launch({
  executablePath: findBrowserExecutable(),
  headless: true,
});
const segVideos = [];
const srtEntries = [];
let cursor = 0;
const fmt = (s) => {
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = (s % 60).toFixed(2).padStart(5, '0');
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${sec.replace('.', ',')}`;
};

for (const seg of SEGMENTS.filter((s) => !ELEVEN || s.id !== 'recovery')) {
  const dir = path.join(VIDEOS, seg.id);
  fs.mkdirSync(dir, { recursive: true });
  // Clear stale webms from aborted earlier attempts: raw[0] below must be this take.
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.webm'))) fs.rmSync(path.join(dir, f), { force: true });
  // B6 via Kernel: KERNEL_RECOVERY_WEBM supplies a Kernel cloud-browser replay
  // recording of the recovery drive (trimmed by KERNEL_TRIM_START seconds of
  // browser-start head) instead of the local Playwright take for this segment.
  const kernelWebm = seg.id === 'recovery' && process.env.KERNEL_RECOVERY_WEBM ? process.env.KERNEL_RECOVERY_WEBM : null;
  const trimStart = kernelWebm ? Number(process.env.KERNEL_TRIM_START ?? '13.5') : 0;
  let rawVideo;
  let recordedDur;
  if (kernelWebm) {
    console.log(`Recording ${seg.id} ... (Kernel replay take, trim ${trimStart}s)`);
    rawVideo = kernelWebm;
    recordedDur = probeDur(rawVideo) - trimStart;
  } else {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      recordVideo: { dir, size: { width: 1280, height: 800 } },
    });
    const page = await ctx.newPage();
    console.log(`Recording ${seg.id} ...`);
    await seg.drive(page);
    await sleep(600);
    await ctx.close(); // flushes the video file
    const raw = fs.readdirSync(dir).filter((f) => f.endsWith('.webm')).map((f) => path.join(dir, f));
    if (!raw.length) throw new Error(`No recording produced for ${seg.id}`);
    rawVideo = raw[0];
    recordedDur = probeDur(rawVideo);
  }

  const wav = path.join(WORK, `${seg.id}.wav`);
  await synthNarration(seg.narration, wav);
  const narrDur = probeDur(wav);
  const target = Math.max(narrDur + 2, Math.min(recordedDur, narrDur + 10));
  const segMp4 = path.join(WORK, `${seg.id}.mp4`);
  run('ffmpeg', [
    '-y', '-i', rawVideo.replaceAll('\\', '/'), '-i', wav.replaceAll('\\', '/'),
    '-filter:v', `${trimStart > 0 ? `trim=start=${trimStart.toFixed(2)},setpts=PTS-STARTPTS,` : ''}fps=30,tpad=stop_mode=clone:stop_duration=${target.toFixed(2)},trim=end=${target.toFixed(2)},setpts=PTS-STARTPTS,scale=1280:800:force_original_aspect_ratio=decrease,pad=1280:800:(ow-iw)/2:(oh-ih)/2,format=yuv420p`,
    '-filter:a', `apad=whole_dur=${target.toFixed(2)},afade=t=out:st=${Math.max(0, target - 0.8).toFixed(2)}:d=0.8`,
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
    '-c:a', 'aac', '-b:a', '128k', '-t', target.toFixed(2), segMp4.replaceAll('\\', '/'),
  ]);
  segVideos.push(segMp4);
  srtEntries.push(`${srtEntries.length + 1}\n${fmt(cursor + 0.4)} --> ${fmt(cursor + narrDur + 0.4)}\n${seg.narration}\n`);
  cursor += target;
  console.log(`${seg.id}: recorded ${recordedDur.toFixed(1)}s narration ${narrDur.toFixed(1)}s target ${target.toFixed(1)}s`);
}
await browser.close();

const concatList = path.join(WORK, 'final.txt');
fs.writeFileSync(concatList, segVideos.map((v) => `file '${v.replaceAll('\\', '/')}'`).join('\n'));
run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', concatList.replaceAll('\\', '/'), '-c', 'copy', '-movflags', '+faststart', OUT.replaceAll('\\', '/')]);
fs.writeFileSync(OUTSRT, srtEntries.join('\n'));
console.log(`Built ${OUT} (${probeDur(OUT).toFixed(1)}s) + ${OUTSRT}`);
