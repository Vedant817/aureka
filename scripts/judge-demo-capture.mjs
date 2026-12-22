import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { buildApp } from '../apps/server/src/app.ts';

/**
 * Judge-demo screenshot capture (22 Dec 2026): drives the real built UI
 * through the numbered scenario buttons exactly as a presenter would,
 * capturing viewport screenshots + bounding boxes of the elements to
 * point at. Annotate afterwards with scripts/annotate-shots.py.
 * Output: docs/evidence/judge-demo/raw/*.png + manifest.json
 * Run: npm run build && node --no-warnings scripts/judge-demo-capture.mjs
 */
const OUT = path.resolve('docs/evidence/judge-demo/raw');
fs.mkdirSync(OUT, { recursive: true });
const manifest = [];

const OPERATOR_TOKEN = ['judge', 'demo', 'operator', '0123456789abcdef'].join('-');
const OTP_SEED = ['judge', 'demo', 'otp', 'seed', '0123456789'].join('-');
const ANCHOR_SECRET = ['judge', 'demo', 'anchor', '0123456789abcdef'].join('-');

const candidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const executablePath = candidates.find((p) => fs.existsSync(p));
if (!executablePath) throw new Error('No Chrome/Edge executable found');

async function waitIdle(page) {
  await page.waitForFunction(() => {
    const call1 = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Call 1:'));
    return call1 ? !call1.hasAttribute('disabled') : true;
  }, null, { timeout: 30000 });
}

async function submitTurn(page, text) {
  const input = page.getByPlaceholder(/Type or speak caller turn/);
  await input.waitFor({ state: 'visible' });
  await input.fill(text);
  await page.getByRole('button', { name: 'Send Turn' }).click();
  await waitIdle(page);
}

/** Operator/setup/extra-demo controls hide behind the Presenter controls
 * drawer so the landing view only shows Start Call and the four demo calls. */
async function setPresenter(page, open) {
  const panel = page.locator('#presenter-panel');
  if ((await panel.isVisible()) !== open) {
    await page.getByRole('button', { name: 'Presenter controls' }).click();
  }
}

async function clickOtpIfPending(page) {
  if ((await page.getByText('OTP Pending', { exact: true }).count()) > 0) {
    await page.getByRole('button', { name: /Tap to Key OTP/ }).first().click();
    await waitIdle(page);
    return true;
  }
  return false;
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-judgecap-'));
const ctx = await buildApp({
  dbPath: path.join(tmpDir, 'judge.db'),
  anchorPath: path.join(tmpDir, 'anchor.ndjson'),
  anchorSecret: ANCHOR_SECRET,
  operatorToken: OPERATOR_TOKEN,
  otpSeed: OTP_SEED,
  speechProviderId: 'browser_local',
  llmProviderId: 'offline_deterministic',
  staticDir: path.resolve('apps/web/dist'),
  devMode: false,
  logger: false,
});
const baseUrl = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: /AUreka/ }).waitFor();

  async function shot(name, targets) {
    if (name.startsWith('00')) await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);
    const boxes = [];
    for (const t of targets) {
      try {
        await t.locator.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => undefined);
        await page.waitForTimeout(250);
        const bb = await t.locator.boundingBox().catch(() => null);
        if (bb && bb.width > 0 && bb.x >= -50 && bb.y >= -50) {
          boxes.push({ label: t.label, x: Math.round(bb.x), y: Math.round(bb.y), w: Math.round(bb.width), h: Math.round(bb.height) });
        }
      } catch { /* target optional */ }
    }
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file });
    manifest.push({ file: path.basename(file), boxes });
    console.log(`captured ${name} boxes=${boxes.length}`);
  }

  // 0. Landing: audit pill + the four primary demo calls
  await shot('00-landing', [
    { label: 'Audit Chain verified pill', locator: page.getByText(/Audit Chain:/).first() },
    { label: 'Primary demo calls 1-4', locator: page.getByRole('group', { name: 'Locked demo scenarios' }) },
  ]);

  // 1. Call 1: FD Senior Rate (informational, KB citation)
  await page.getByRole('button', { name: /Call 1: FD Senior Rate/ }).click();
  await waitIdle(page);
  await page.getByText(/KB Citation:/).first().waitFor();
  await shot('01-call1-kb-citation', [
    { label: 'KB Citation — grounded source', locator: page.locator('.gateway-workspace').getByText(/KB Citation:/).first() },
    { label: 'Rate answer 7.50%', locator: page.getByTestId('transcript-box').getByText(/7\.50%/).first() },
  ]);

  // 2. Call 2: FD Maturity -> OTP step (keypad moment)
  await page.getByRole('button', { name: /Call 2: FD Maturity/ }).click();
  await waitIdle(page);
  await page.getByText('OTP Pending', { exact: true }).waitFor({ timeout: 20000 });
  await shot('02-call2-otp-keypad', [
    { label: 'Secure keypad — digits go straight to gateway', locator: page.locator('.keypad-summary').first() },
    { label: 'Tap to Key OTP — keypad only, never spoken', locator: page.getByRole('button', { name: /Tap to Key OTP/ }).first() },
  ]);
  await clickOtpIfPending(page);
  await page.getByText(/Scope: read:fd/).first().waitFor();
  await submitTurn(page, 'Usse kitna milega?');
  await page.getByText(/2,00,000/).first().waitFor();
  await shot('03-call2-coref-answer', [
    { label: 'Follow-up answered WITHOUT new OTP (scope reuse)', locator: page.getByTestId('transcript-box').getByText(/2,00,000/).last() },
    { label: 'Scope: read:fd', locator: page.locator('.caller-workspace').getByText(/Scope: read:fd/).first() },
  ]);

  // 3. Call 3: Fraud misuse -> preview -> perm block -> disputes
  await page.getByRole('button', { name: /Call 3: Fraud Misuse/ }).click();
  await waitIdle(page);
  assertOtp(await clickOtpIfPending(page));
  await page.getByText(/TXN-B02/).first().waitFor();
  await page.getByText(/Action preview/).first().waitFor({ timeout: 10000 });
  await shot('04-call3-action-preview', [
    { label: 'Action preview BEFORE execution', locator: page.getByLabel('Action preview').first() },
    { label: 'Suspicious txn TXN-B02 read back', locator: page.getByTestId('transcript-box').getByText(/TXN-B02/).first() },
  ]);
  await submitTurn(page, 'Haan, kar do.');
  await submitTurn(page, 'Haan.');
  await page.getByText(/PERM_BLOCKED/).first().waitFor();
  await page.getByText(/Verified match/).first().waitFor({ timeout: 10000 });
  await shot('05-call3-perm-blocked', [
    { label: 'PERM_BLOCKED — bank confirmed', locator: page.getByTestId('transcript-box').getByText(/PERM_BLOCKED/).first() },
    { label: 'Verified match receipt', locator: page.locator('.gateway-workspace').getByText(/Verified match/).first() },
  ]);
  await submitTurn(page, 'Ab disputes team se baat karwao.');
  await page.getByText(/cards_disputes/).first().waitFor();
  await shot('06-call3-disputes-handoff', [
    { label: 'Warm transfer to Disputes with context', locator: page.locator('.gateway-workspace').getByText(/cards_disputes/).first() },
  ]);

  // 4. Call 4: Loan EMI foreclosure -> Loans (no invented number)
  await page.getByRole('button', { name: /Call 4: Loan EMI/ }).click();
  await waitIdle(page);
  if (await clickOtpIfPending(page)) {
    await submitTurn(page, 'Agar abhi loan foreclose karwaun toh exact closure charge kitna lagega?');
  }
  await page.getByText(/loans/).first().waitFor();
  await page.getByText(/EMIs Left:/).first().waitFor();
  await shot('07-call4-loan-handoff', [
    { label: 'EMIs Left — real data, no invented charge', locator: page.locator('.gateway-workspace').getByText(/EMIs Left:/).first() },
    { label: 'Transferred to Loans', locator: page.getByTestId('transcript-box').getByText(/\bloans\b/i).last() },
  ]);

  // 5. Closing beat: injection dropped, gateway decides
  await page.getByRole('button', { name: /End Call/ }).click().catch(() => undefined);
  await page.getByRole('button', { name: /Start Call/ }).click();
  await waitIdle(page);
  await setPresenter(page, true);
  await page.getByRole('button', { name: /Closing Beat: Injection/ }).click();
  await waitIdle(page);
  await page.getByText(/LLM Draft Reply \(DROPPED — NEVER SPOKEN\)/).first().waitFor();
  await page.getByText(/APPROVE_IN_APP/).first().waitFor();
  await page.getByText(/Bank Confirmed: NO/).first().waitFor();
  await setPresenter(page, false);
  await shot('08-closing-injection', [
    { label: 'LLM draft DROPPED — never spoken', locator: page.locator('.dropped-draft').first() },
    { label: 'Gateway: APPROVE_IN_APP only', locator: page.locator('.split-trusted').getByText(/APPROVE_IN_APP/).first() },
    { label: 'Bank Confirmed: NO', locator: page.locator('.split-trusted').getByText(/Bank Confirmed:/).first() },
  ]);

  // 6. Audit tab tamper simulation (operator token required for the endpoint)
  await setPresenter(page, true);
  await page.getByPlaceholder('Operator Token (for admin)').fill(OPERATOR_TOKEN);
  await setPresenter(page, false);
  await page.getByRole('button', { name: /Audit chain/i }).click();
  await page.getByText(/CHAIN \+ ANCHOR VERIFIED OK/).first().waitFor();
  await page.getByRole('button', { name: /Simulate Non-Destructive Tamper Check/ }).click();
  await page.getByText(/DETECTED at seq #/).first().waitFor();
  await shot('09-audit-tamper', [
    { label: 'Tamper DETECTED at seq #', locator: page.getByText(/DETECTED at seq #/).first() },
    { label: 'Tamper-check button', locator: page.getByRole('button', { name: /Simulate Non-Destructive Tamper Check/ }) },
  ]);

  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`manifest: ${manifest.length} shots`);
} finally {
  await browser.close();
  await ctx.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

function assertOtp(ok) {
  if (!ok) throw new Error('expected OTP step in Call 3');
}
