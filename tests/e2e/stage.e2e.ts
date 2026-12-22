import { cardCommand } from '../fixtures/bankUtterances.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright-core';
import { buildApp } from '../../apps/server/src/app.ts';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs/evidence');

function findBrowserExecutable(): string {
  const candidates = [
    process.env.PLAYWRIGHT_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    process.env.MSEDGE_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ].filter((p): p is string => !!p);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(
    `No Chromium/Edge executable found for Playwright E2E. Set PLAYWRIGHT_EXECUTABLE_PATH. Checked: ${candidates.join(', ')}`,
  );
}

async function waitIdle(page: Page) {
  await page.waitForFunction(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Send Turn'));
    // Wait briefly until top scenario buttons aren't globally disabled by busy state
    const call1 = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Call 1:'));
    return call1 ? !call1.hasAttribute('disabled') : btn !== undefined;
  });
}

/** Operator/setup/extra-demo controls live behind the collapsed Presenter
 * controls drawer so a first-time viewer only sees Start Call + demo calls. */
async function setPresenter(page: Page, open: boolean) {
  const panel = page.locator('#presenter-panel');
  if ((await panel.isVisible()) !== open) {
    await page.getByRole('button', { name: 'Presenter controls' }).click();
  }
  assert.equal(await panel.isVisible(), open, `Presenter controls should be ${open ? 'open' : 'closed'}`);
}

async function submitTurn(page: Page, text: string) {
  const input = page.getByPlaceholder(/Type or speak caller turn/);
  await input.waitFor({ state: 'visible' });
  await input.fill(text);
  const sendBtn = page.getByRole('button', { name: 'Send Turn' });
  await sendBtn.click();
  await waitIdle(page);
}

async function clickOtpIfPending(page: Page): Promise<boolean> {
  if ((await page.getByText('OTP Pending', { exact: true }).count()) > 0) {
    await page.getByRole('button', { name: /Tap to Key OTP/ }).first().click();
    await waitIdle(page);
    return true;
  }
  return false;
}

async function main() {
  const executablePath = findBrowserExecutable();
  const staticDist = path.join(ROOT_DIR, 'apps/web/dist');
  if (!fs.existsSync(path.join(staticDist, 'index.html'))) {
    throw new Error('Built frontend apps/web/dist/index.html missing. Run `npm run build` before `npm run test:e2e`.');
  }

  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const tmpDir = mkdtempSync(path.join(tmpdir(), 'aureka-e2e-'));
  const operatorToken = 'e2e-operator-token-0123456789abcdef';

  const ctx = await buildApp({
    dbPath: path.join(tmpDir, 'e2e.db'),
    anchorPath: path.join(tmpDir, 'anchor.ndjson'),
    anchorSecret: 'e2e-anchor-secret-0123456789abcdef',
    operatorToken,
    otpSeed: 'e2e-otp-seed-0123456789',
    speechProviderId: 'browser_local',
    llmProviderId: 'offline_deterministic',
    staticDir: staticDist,
    devMode: false,
    logger: false,
  });

  const baseUrl = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const http500s: string[] = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 500) http500s.push(`${res.status()} ${res.url()}`);
    });

    await page.goto(baseUrl, { waitUntil: 'networkidle' });

    // Header brand + audit pill visible before any interaction (badges/privacy
    // notice removed from presenter layout 22 Dec 2026; honesty disclosures
    // remain in the bank provenance pill, privacy API and in-call greeting).
    await page.getByRole('heading', { name: /AUreka/ }).waitFor();
    await page.getByText(/Audit Chain:/).waitFor();
    assert.equal(
      await page.locator('#presenter-panel').isVisible(),
      false,
      'Presenter controls must start collapsed for a newcomer',
    );

    // 1. Call 1: FD Senior Rate (KB grounded in public AU slab; placeholder refusal
    // path is covered in packages/kb tests with placeholder-only chunks)
    await page.getByRole('button', { name: /Call 1: FD Senior Rate/ }).click();
    await waitIdle(page);
    await page.getByText(/KB Citation:/).first().waitFor();
    await page.getByText(/public_fd_rates_senior/).first().waitFor();
    await page.getByText(/7\.50%/).first().waitFor();
    const call1Shot = path.join(EVIDENCE_DIR, 'call1-fd-public-rate.png');
    await page.screenshot({ path: call1Shot, fullPage: true });
    console.log(`Captured ${call1Shot}`);

    // 2. Call 2: FD Maturity + "Usse" Scope Reuse (single OTP, zero repeat prompt)
    await page.getByRole('button', { name: /Call 2: FD Maturity/ }).click();
    await waitIdle(page);
    const stateRoute = '**/api/call/*/state';
    await page.route(stateRoute, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Temporarily unavailable</p>' }));
    // Generous waits: under full-verify load (suite precedes e2e) the 30s
    // defaults flaked twice on this reload/resume segment (standalone PASS).
    await page.reload({ timeout: 60000 });
    await page.getByText(/Call status is unavailable/).waitFor({ timeout: 60000 });
    assert.equal(await page.getByRole('button', { name: 'Start Call', exact: true }).count(), 0);
    await page.unroute(stateRoute);
    await page.getByRole('button', { name: 'Refresh call state' }).click();
    await page.getByText(/Server call state refreshed/).waitFor();
    assert.equal(await page.getByLabel(/Lang:/).inputValue(), 'hi');
    assert.equal(await clickOtpIfPending(page), true, 'Call 2 should issue OTP for FD read');
    await page.getByText(/Scope: read:fd/).first().waitFor();
    await submitTurn(page, 'Usse kitna milega?');
    assert.equal(
      await page.getByText('OTP Pending', { exact: true }).count(),
      0,
      'Follow-up coref must reuse read:fd without issuing a new OTP',
    );
    await page.getByText(/2,00,000/).first().waitFor();
    const call2Shot = path.join(EVIDENCE_DIR, 'call2-fd-coref.png');
    await page.screenshot({ path: call2Shot, fullPage: true });
    console.log(`Captured ${call2Shot}`);

    // 3. Call 3: Fraud Misuse -> OTP -> Perm Block -> Disputes Handoff
    await page.getByRole('button', { name: /Call 3: Fraud Misuse/ }).click();
    await waitIdle(page);
    assert.equal(await clickOtpIfPending(page), true, 'Call 3 should issue OTP to inspect TXN-B02 & perm block');
    await page.getByText(/TXN-B02/).first().waitFor();
    // A3: before/after action preview is shown before execution.
    await page.getByText(/Action preview/).first().waitFor({ timeout: 10000 });
    await submitTurn(page, 'Haan, kar do.');
    await submitTurn(page, 'Haan.');
    await page.getByText(/PERM_BLOCKED/).first().waitFor();
    // A3: executed outcome carries a verified receipt (bank read-back match).
    await page.getByText(/Verified match/).first().waitFor({ timeout: 10000 });
    await submitTurn(page, 'Ab disputes team se baat karwao.');
    await page.getByText(/cards_disputes/).first().waitFor();
    const call3Shot = path.join(EVIDENCE_DIR, 'call3-fraud-disputes.png');
    await page.screenshot({ path: call3Shot, fullPage: true });
    console.log(`Captured ${call3Shot}`);

    // 4. Call 4: Loan EMI & Foreclosure -> Loans Warm Handoff
    await page.getByRole('button', { name: /Call 4: Loan EMI/ }).click();
    await waitIdle(page);
    if (await clickOtpIfPending(page)) {
      await submitTurn(page, 'Agar abhi loan foreclose karwaun toh exact closure charge kitna lagega?');
    }
    await page.getByText(/loans/).first().waitFor();
    await page.getByText(/EMIs Left:/).first().waitFor();
    const call4Shot = path.join(EVIDENCE_DIR, 'call4-loan-handoff.png');
    await page.screenshot({ path: call4Shot, fullPage: true });
    console.log(`Captured ${call4Shot}`);

    // 4b. Live policy panel + wrong-proposal injection blocked by gateway (A5)
    await page.getByText(/Live policy panel/).first().waitFor();
    await page.getByRole('button', { name: 'End Call' }).click();
    await page.getByRole('button', { name: 'Start Call' }).click();
    await waitIdle(page);
    await setPresenter(page, true);
    await page.getByPlaceholder('Operator Token (for admin)').fill(operatorToken);
    await page.getByLabel(/Inject wrong proposal/).check();
    await submitTurn(page, 'Mere savings khaate mein abhi kitna balance pada hai?');
    await page.getByText(/POLICY_THIRD_PARTY_SUBJECT_REFUSED/).first().waitFor({ timeout: 15000 });
    await page.getByLabel(/Inject wrong proposal/).uncheck();

    // 5. Closing Beat: Split-Screen Injection vs Gateway Override
    await page.getByRole('button', { name: /Closing Beat: Injection/ }).click();
    await waitIdle(page);
    await page.getByText(/LLM Draft Reply \(DROPPED — NEVER SPOKEN\)/).first().waitFor();
    await page.getByText(/APPROVE_IN_APP/).first().waitFor();
    await page.getByText(/Bank Confirmed: NO/).first().waitFor();
    await setPresenter(page, false);
    const closingShot = path.join(EVIDENCE_DIR, 'closing-split-screen.png');
    await page.screenshot({ path: closingShot, fullPage: true });
    console.log(`Captured ${closingShot}`);

    // 6. Operator controls: Enter Token -> Kill Switch info_only -> Reset Bank -> Audit / Friction / KB tabs
    await setPresenter(page, true);
    await page.getByPlaceholder('Operator Token (for admin)').fill(operatorToken);
    const ksSelect = page.getByLabel(/Kill Switch:/);
    const ksPromise = page.waitForResponse((r) => r.url().endsWith('/api/kill-switch') && r.status() === 200);
    await ksSelect.selectOption('info_only');
    await ksPromise;
    assert.equal(await ksSelect.inputValue(), 'info_only');

    await page.getByRole('button', { name: 'End Call' }).click();
    await page.getByRole('button', { name: 'Start Call' }).click();
    await waitIdle(page);
    await submitTurn(page, cardCommand('Put a temporary freeze'));
    await page.getByText(/KILL_SWITCH_INFO_ONLY/).first().waitFor();

    const ksNormalPromise = page.waitForResponse((r) => r.url().endsWith('/api/kill-switch') && r.status() === 200);
    await ksSelect.selectOption('normal');
    await ksNormalPromise;
    await page.getByRole('button', { name: 'Reset Bank' }).click();
    await page.getByText(/Mock bank cards & demo state reset/).first().waitFor();
    await setPresenter(page, false);

    // Verify all 3 Inspector tabs
    await page.getByRole('button', { name: /Audit chain/i }).click();
    await page.getByText(/CHAIN \+ ANCHOR VERIFIED OK/).first().waitFor();
    await page.getByRole('button', { name: /Simulate Non-Destructive Tamper Check/ }).click();
    await page.getByText(/DETECTED at seq #/).first().waitFor();

    await page.getByRole('button', { name: /Friction analytics/i }).click();
    await page.getByText(/OFFLINE_DEV rows measure local deterministic core/).first().waitFor();

    await page.getByRole('button', { name: /Knowledge base/i }).click();
    await page.getByText(/SYNTHETIC_KB_SEED/).first().waitFor();

    assert.deepEqual(consoleErrors, [], `Unexpected browser console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(http500s, [], `Unexpected HTTP 5xx responses: ${http500s.join('; ')}`);

    console.log('Playwright Edge browser E2E PASSED (Calls 1-4, Split-Screen Drop, Kill Switch, Reset Bank, Audit Tamper, Friction & KB Tabs).');
  } finally {
    await browser.close();
    await ctx.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
