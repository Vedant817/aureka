import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { buildApp } from '../apps/server/src/app.ts';

/**
 * Live browser E2E (guarded, --confirm-live): real Chrome with a fake
 * microphone playing organizer speech (Rec1 segment + silence loop),
 * real Sarvam-backed server. Verifies the mic streaming path:
 * VAD -> PCM chunks over call WS -> Saaras partials in the Listening
 * indicator -> final turn_result lands in the transcript.
 * Run: node --no-warnings --no-experimental-websocket scripts/e2e-mic-stream-live.mjs --confirm-live
 */
if (!process.argv.includes('--confirm-live')) {
  console.log(JSON.stringify({ status: 'REFUSED', reason: 'pass --confirm-live to spend Sarvam budget' }));
  process.exit(0);
}
if (!process.env.SARVAM_API_KEY) {
  console.log(JSON.stringify({ status: 'BLOCKED', reason: 'SARVAM_API_KEY missing (presence checked only)' }));
  process.exit(3);
}
process.env.TTS_PROVIDER = 'sarvam';
process.env.SPEECH_PROVIDER = 'sarvam';

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-mice2e-'));
const wavPath = path.join(workDir, 'mic-speech.wav');
const rec1 = path.resolve('docs/research/packs/uc3-bharat-voice/recordings/Rec1.m4a');
// Chrome fake-audio-capture plays the file from browser/device start, not
// from getUserMedia — so pad 24s of leading silence: mic is enabled ~2s in,
// greeting TTS synthesis+playback can run to ~20s worst case, caller speech
// lands at ~24-30s, then trailing silence ends the utterance. (Earlier
// attempts proved the file timing: short pads overlapped speech with the
// greeting and barge-in fired, orphaning the stream — now also fixed in
// the controller by ending active streams on reset.)
const speechSeg = path.join(workDir, 'speech-seg.wav');
execFileSync('ffmpeg', ['-y', '-ss', '8.5', '-i', rec1, '-t', '6', '-ac', '1', '-ar', '48000', speechSeg], { stdio: 'ignore' });
const sil12 = path.join(workDir, 'sil24.wav');
const sil6 = path.join(workDir, 'sil6.wav');
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '24', sil12], { stdio: 'ignore' });
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '6', sil6], { stdio: 'ignore' });
const listPath = path.join(workDir, 'concat.txt');
fs.writeFileSync(listPath, `file '${sil12.replaceAll('\\', '/')}'\nfile '${speechSeg.replaceAll('\\', '/')}'\nfile '${sil6.replaceAll('\\', '/')}'\n`);
execFileSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-ac', '1', '-ar', '48000', wavPath], { stdio: 'ignore' });

const chromeCandidates = [
  process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const executablePath = chromeCandidates.find((p) => fs.existsSync(p));
if (!executablePath) {
  console.log(JSON.stringify({ status: 'BLOCKED', reason: 'No Chrome/Edge executable found' }));
  process.exit(3);
}

const ctx = await buildApp({
  dbPath: path.join(workDir, 'aureka.db'),
  anchorPath: path.join(workDir, 'anchor.ndjson'),
  devMode: true,
  speechProviderId: 'sarvam',
  llmProviderId: 'offline_deterministic',
  staticDir: path.resolve('apps/web/dist'),
  logger: false,
});
let browser = null;
try {
  const address = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
  const health = await (await fetch(`${address}/api/health`)).json();
  const asr = health.providerSummary?.asr;
  if (asr?.id !== 'sarvam' || asr?.runtimeState !== 'LIVE') {
    console.log(JSON.stringify({ status: 'BLOCKED', reason: `ASR not LIVE sarvam: ${JSON.stringify(asr)}` }, null, 2));
    await ctx.close();
    process.exit(3);
  }

  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-gpu',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      // Headless RAF throttling starves the VAD tick (~1Hz): unthrottle.
      '--disable-frame-rate-limit',
      '--disable-gpu-vsync',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      `--use-file-for-fake-audio-capture=${wavPath.replaceAll('\\', '/')}`,
    ],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const consoleErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  const wsTx = [];
  const wsRx = [];
  page.on('websocket', (ws) => {
    ws.on('framesent', (frame) => {
      try {
        const msg = JSON.parse(frame.payload);
        wsTx.push(msg.type ?? '?');
      } catch { wsTx.push('raw'); }
    });
    ws.on('framereceived', (frame) => {
      try {
        const msg = JSON.parse(frame.payload);
        wsRx.push(msg.type + (msg.type === 'error' ? ':' + String(msg.error ?? msg.code ?? '').slice(0, 120) : msg.type === 'asr_partial' ? ':' + String(msg.text ?? '').slice(0, 40) : ''));
      } catch { wsRx.push('raw'); }
    });
  });

  await page.goto(address, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Start Call/ }).click();
  await page.getByRole('button', { name: /Enable Mic/ }).waitFor({ timeout: 30000 });
  // Enable immediately: the fake capture file starts at browser start and
  // its 12s silence pad covers greeting synthesis+playback (a speech
  // overlap there would barge-in and interrupt the greeting instead).
  await page.getByRole('button', { name: /Enable Mic/ }).click();
  await page.getByRole('button', { name: /Mic Live \(VAD\)/ }).waitFor({ timeout: 20000 });

  let partialSeen = '';
  const startedAt = Date.now();
  let turnLanded = false;
  const vadSamples = [];
  let lastSampleAt = 0;
  while (Date.now() - startedAt < 60000) {
    const text = await page.evaluate(() => document.body.innerText);
    const m = text.match(/Listening:\s*(.+)/);
    if (m && m[1].trim()) partialSeen = m[1].trim();
    if (/OTP Pending|Tap to Key OTP|code bheja|code bhej|registered mobile/.test(text)) {
      turnLanded = true;
      break;
    }
    if (Date.now() - lastSampleAt > 2000) {
      lastSampleAt = Date.now();
      const vadWidth = await page.evaluate(() => {
        const el = document.querySelector('.vad-meter-fill');
        return el ? (el.getAttribute('style') || '') : 'none';
      }).catch(() => 'err');
      vadSamples.push(vadWidth);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  const snapJson = await page.evaluate(() => document.body.innerText.length);
  void snapJson;
  let serverTranscriptTail = '';
  let serverAuditTail = '';
  try {
    const sid = await page.evaluate(() => {
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && /session/i.test(k)) return sessionStorage.getItem(k);
      }
      return '';
    });
    if (sid) {
      const snap = ctx.orch.getSnapshot(sid);
      serverTranscriptTail = (snap.transcript ?? []).slice(-4).join(' | ').slice(0, 300);
    }
    const entries = ctx.auditStore.listAuditEntries();
    serverAuditTail = entries.slice(-8).map((e) => e.event ?? e.kind ?? e.action ?? '?').join(',');
  } catch { /* diagnostics only */ }
  const finalText = await page.evaluate(() => document.body.innerText);
  const bannerText = await page.evaluate(() => document.querySelector('[role="alert"]')?.textContent ?? '');
  const screenshotPath = path.resolve('docs/evidence/mic-stream-e2e.png');
  await page.screenshot({ path: screenshotPath, fullPage: false }).catch(() => undefined);
  console.log(JSON.stringify({
    status: partialSeen && turnLanded ? 'OK' : 'ERROR',
    asr: `${asr.id}/${asr.runtimeState}`,
    partialSeen: partialSeen.slice(0, 160),
    turnLanded,
    otpStageVisible: /OTP Pending|Tap to Key OTP/.test(finalText),
    bannerText: bannerText.slice(0, 160),
    vadSamples: vadSamples.slice(0, 24),
    serverTranscriptTail,
    serverAuditTail,
    wsTxCounts: wsTx.reduce((m, t) => ((m[t] = (m[t] ?? 0) + 1), m), {}),
    wsRx: wsRx.slice(0, 20),
    consoleErrors: consoleErrors.slice(0, 5),
    screenshotPath,
    elapsedMs: Date.now() - startedAt,
  }, null, 2));
} finally {
  await browser?.close().catch(() => undefined);
  await ctx.close();
  fs.rmSync(workDir, { recursive: true, force: true });
}
