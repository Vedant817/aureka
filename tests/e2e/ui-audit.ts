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
      await page.keyboard.press('Tab');
      report.keyboard = await page.evaluate(() => ({ focusedElement: document.activeElement?.tagName, visibleFocusRule: getComputedStyle(document.activeElement!).outlineStyle }));
    }
    report.pageErrors = errors;
    report.seriousCritical = report.screens.reduce((n: number, s: any) => n + s.violations.filter((v: any) => ['serious', 'critical'].includes(v.impact)).length, 0);
    fs.writeFileSync(path.join(output, 'axe.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ phase, seriousCritical: report.seriousCritical, screens: report.screens.map((s: any) => ({ width: s.width, state: s.state, layout: s.layout, violations: s.violations.map((v: any) => ({ id: v.id, impact: v.impact })) })), pageErrors: errors }, null, 2));
    if (phase === 'after') { assert.equal(report.seriousCritical, 0); assert.equal(errors.length, 0); for (const screen of report.screens) if (screen.layout) assert.ok(screen.layout.document <= screen.layout.viewport, `Horizontal clipping at ${screen.width}`); }
  } finally { await browser.close(); await ctx.close(); fs.rmSync(temporary, { recursive: true, force: true }); }
}
