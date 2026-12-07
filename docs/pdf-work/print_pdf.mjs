// Print the idea document's generated HTML. No application server or providers are used.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const workDir = path.dirname(fileURLToPath(import.meta.url));
const candidates = [
  process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].filter(Boolean);
const executablePath = candidates.find(p => fs.existsSync(p));
if (!executablePath) throw new Error('Set PLAYWRIGHT_EXECUTABLE_PATH to a Chromium browser.');

const browser = await chromium.launch({ executablePath, headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(pathToFileURL(path.join(workDir, 'AUreka-idea-doc.html')).href);
  await page.waitForFunction(() => document.body.dataset.done === '1');
  await page.evaluate(() => document.fonts.ready);
  if (errors.length) throw new Error(errors.join('\n'));
  await page.pdf({
    path: path.resolve(workDir, '../final/AUreka-idea-doc.pdf'),
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate: '<div style="font:8px Arial;width:100%;text-align:center;color:#666">AUreka | Idea revision 7 Dec 2026 | <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
  });
  console.log('Printed docs/final/AUreka-idea-doc.pdf');
} finally {
  await browser.close();
}
