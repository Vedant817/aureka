import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import { buildApp } from '../../apps/server/src/app.ts';

const phase = process.argv.includes('--before') ? 'before' : 'after';
const output = path.resolve(`docs/evidence/ui-${phase}`);
if (phase === 'before' && !process.argv.includes('--serve') && fs.existsSync(path.join(output, 'axe.json'))) throw new Error('Before evidence already captured. Preserve it.');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-ui-audit-'));
// TEST_ONLY ephemeral fixture credentials: no admin token or OTP seed enters the browser.
const ctx = await buildApp({ dbPath: path.join(temporary, 'test.db'), anchorPath: path.join(temporary, 'anchor.ndjson'), anchorSecret: randomUUID(), operatorToken: randomUUID(), otpSeed: randomUUID(), speechProviderId: 'browser_local', llmProviderId: 'offline_deterministic', staticDir: path.resolve('apps/web/dist'), devMode: false, logger: false });
const baseUrl = await ctx.app.listen({ port: process.argv.includes('--serve') ? 4317 : 0, host: '127.0.0.1' });
if (process.argv.includes('--serve')) {
  console.log('OFFLINE_DEV UI preview at ' + baseUrl + '; SYNTHETIC bank; operator credential not exposed.');
  const stop = async () => { await ctx.close(); fs.rmSync(temporary, { recursive: true, force: true }); process.exit(0); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
} else {
  const executablePath = [process.env.PLAYWRIGHT_EXECUTABLE_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));
  if (!executablePath) throw new Error('Set PLAYWRIGHT_EXECUTABLE_PATH to an installed Chromium browser.');
  const browser = await chromium.launch({ executablePath, headless: true });
  const report: any = { phase, classification: 'LOCAL_EDGE_OFFLINE_DEV_SYNTHETIC_BANK', timestamp: new Date().toISOString(), screens: [] };
  const errors: string[] = [];
  try {
    fs.mkdirSync(output, { recursive: true });
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(15000);
    page.on('pageerror', (e) => errors.push(e.message));
    for (const width of [360, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 1080 });
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Closing Beat: Injection/ }).click();
      await page.getByText(/DROPPED — NEVER SPOKEN/).waitFor();
      await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.includes('Call 1:') && !b.disabled));
      await page.screenshot({ path: path.join(output, `${width}.png`), fullPage: true });
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      const layout = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
      report.screens.push({ width, state: 'proposal-versus-verdict', layout, violations: axe.violations, incomplete: axe.incomplete.map((v) => ({ id: v.id, impact: v.impact })) });
    }
    if (phase === 'after') {
      await page.setViewportSize({ width: 360, height: 900 });
      await page.getByRole('button', { name: /Call 2: FD Maturity/ }).click();
      await page.getByText('OTP Pending', { exact: true }).waitFor();
      // Read the gateway's simulated inbox server-side; only the boolean DOM assertion is saved.
      const sessionId = Array.from(ctx.orch['sessions'].keys()).at(-1);
      if (!sessionId) throw new Error('Expected a pending OTP session');
      const code = ctx.orch.getSnapshot(sessionId).phoneInbox.at(-1)?.code;
      assert.ok(code);
      assert.equal((await page.content()).includes(code), false, 'OTP digits must not be rendered into DOM/attributes');
      await page.getByRole('button', { name: /Tap to Key OTP/ }).click();
      await page.getByText(/Scope: read:fd/).waitFor();
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      report.screens.push({ width: 360, state: 'verified-keypad', otpDigitsInDom: false, violations: axe.violations });
      for (const name of [/Audit Hash Chain/, /Friction Analytics/, /KB Coverage/]) {
        await page.getByRole('button', { name }).click();
        if (name.source.includes('Audit')) await page.getByText(/CHAIN \+ ANCHOR VERIFIED OK/).waitFor();
        if (name.source.includes('Friction')) await page.getByText(/OFFLINE_DEV rows measure/).waitFor();
        if (name.source.includes('KB')) await page.getByText(/npm run bank:load/).first().waitFor();
        const inspected = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        report.screens.push({ width: 360, state: name.source, violations: inspected.violations });
      }
      // A separate fresh page completes this walkthrough solely with Tab, typing and Enter.
      const keyboard = await context.newPage(); keyboard.setDefaultTimeout(15000);
      await keyboard.setViewportSize({ width: 1280, height: 900 });
      await keyboard.goto(baseUrl, { waitUntil: 'networkidle' });
      const actions: string[] = []; let presses = 0;
      const activate = async (name: string | RegExp) => {
        const target = keyboard.getByRole('button', { name, exact: typeof name === 'string' });
        for (let i = 0; i < 150; i++) {
          await keyboard.keyboard.press('Tab'); presses++;
          if (await target.evaluate((el) => el === document.activeElement)) {
            assert.equal(await target.evaluate((el) => getComputedStyle(el).outlineStyle), 'solid');
            await keyboard.keyboard.press('Enter'); actions.push(String(name)); return;
          }
        }
        throw new Error('Keyboard target unreachable');
      };
      await activate('Start Call');
      await keyboard.getByRole('button', { name: 'End Call' }).waitFor();
      await activate(/Call 2: FD Maturity/);
      await keyboard.getByText('OTP Pending', { exact: true }).waitFor();
      await activate('Keypad 1');
      await activate('Clear keypad');
      await activate(/Tap to Key OTP/);
      await keyboard.getByText(/Scope: read:fd/).waitFor();
      await activate(/Audit Hash Chain/);
      await keyboard.getByText(/CHAIN \+ ANCHOR VERIFIED OK/).waitFor();
      await activate('Refresh Verification');
      report.keyboard = { classification: 'KEYBOARD_ONLY_TAB_ENTER', actions, tabPresses: presses, visibleFocusAtEveryAction: true };
      await keyboard.close();
      const race = await context.newPage(); race.setDefaultTimeout(15000);
      await race.goto(baseUrl, { waitUntil: 'networkidle' });
      let requests = 0, releaseOld: (() => void) | undefined, sawOld: (() => void) | undefined;
      const oldSeen = new Promise<void>((resolve) => { sawOld = resolve; });
      const oldWait = new Promise<void>((resolve) => { releaseOld = resolve; });
      const fixture = ctx.getHealth();
      await race.route('**/api/health', async (route) => {
        const order = ++requests;
        if (order === 1) { sawOld!(); await oldWait; }
        await route.fulfill({ json: { ...fixture, elevenLabsBudget: { cap: 2000, remaining: order === 1 ? 200 : 100, classification: 'HTTP_FIXTURE_NOT_ACTUAL_USAGE' } } });
      });
      const refresh = race.getByRole('button', { name: 'Refresh provider status', exact: true });
      await refresh.click(); await oldSeen; await refresh.click();
      await race.getByText('ElevenLabs budget: 100 / 2,000 credits remaining', { exact: true }).waitFor();
      releaseOld!(); await race.waitForLoadState('networkidle');
      assert.equal(await race.getByText('ElevenLabs budget: 100 / 2,000 credits remaining', { exact: true }).count(), 1);
      report.healthRace = { classification: 'HTTP_FIXTURE_NOT_ACTUAL_USAGE', latestResponseKept: true };
      await race.close();
    }
    report.pageErrors = errors;
    report.seriousCritical = report.screens.reduce((n: number, s: any) => n + s.violations.filter((v: any) => ['serious', 'critical'].includes(v.impact)).length, 0);
    fs.writeFileSync(path.join(output, 'axe.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ phase, seriousCritical: report.seriousCritical, screens: report.screens.map((s: any) => ({ width: s.width, state: s.state, layout: s.layout, violations: s.violations.map((v: any) => ({ id: v.id, impact: v.impact })) })), pageErrors: errors }, null, 2));
    if (phase === 'after') { assert.equal(report.seriousCritical, 0); assert.equal(errors.length, 0); for (const screen of report.screens) if (screen.layout) assert.ok(screen.layout.document <= screen.layout.viewport, `Horizontal clipping at ${screen.width}`); }
  } finally { await browser.close(); await ctx.close(); fs.rmSync(temporary, { recursive: true, force: true }); }
}
