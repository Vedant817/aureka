import { randomUUID } from 'node:crypto';
import type { Browser, Page } from 'playwright-core';
import { CallOrchestrator } from '@aureka/voice';
import type { BrowserCase } from './round3-types.ts';

export async function runBrowserCase(
  c: BrowserCase,
  browser: Browser,
  baseUrl: string,
  orch: CallOrchestrator,
) {
  const failures: { category: string; detail: string }[] = [];
  const fail = (category: string, detail: string) => failures.push({ category, detail });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page: Page = await context.newPage();
  page.setDefaultTimeout(12000);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const waitNotBusy = async () => {
    await page.waitForFunction(() => {
      const startBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Start Call') || b.textContent?.includes('Refresh call state'),
      );
      return startBtn ? !startBtn.hasAttribute('disabled') : false;
    });
  };

  try {
    await page.goto(baseUrl, { waitUntil: 'networkidle' });

    if (c.family === 'dropped-start') {
      let attempt = 0;
      await page.route('**/api/call/start', async (route) => {
        attempt++;
        if (attempt === 1) {
          if (c.difficulty === 4) {
            await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'START_UNAVAILABLE' }) });
          } else {
            if (c.difficulty === 3) await new Promise((r) => setTimeout(r, 120));
            await route.abort('failed');
          }
          return;
        }
        await route.continue();
      });
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.locator('.error-banner').waitFor({ state: 'visible' });
      await waitNotBusy();
      if ((await page.getByRole('button', { name: 'End Call' }).count()) > 0) {
        fail('FALSE_COMPLETION', 'Active call started despite dropped /api/call/start');
      }
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.getByRole('button', { name: 'End Call' }).waitFor({ state: 'visible' });
    } else if (c.family === 'lost-turn-ack') {
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.getByRole('button', { name: 'End Call' }).waitFor();
      const sidMatch = /Session ([^\s<]+)/.exec((await page.locator('.badge-row').first().textContent()) ?? '');
      const sid = sidMatch?.[1];
      if (!sid) throw new Error('Session ID missing in UI');

      let dropped = false;
      await page.route('**/api/call/*/utterance', async (route) => {
        if (!dropped) {
          dropped = true;
          await route.fetch();
          if (c.difficulty >= 3) {
            await route.fulfill({ status: 200, contentType: 'application/json', body: '{"incomplete":' });
          } else {
            await route.abort('failed');
          }
          return;
        }
        await route.continue();
      });

      await page.getByPlaceholder(/Type or speak caller turn/).fill('Please explain AU term deposit rules');
      await page.getByRole('button', { name: 'Send Turn' }).click();
      await page.locator('.error-banner').first().waitFor({ state: 'visible' });
      await waitNotBusy();
      const snap = orch.getSnapshot(sid);
      if (snap.turns !== 1) fail('FALSE_REPLAY_OR_DROP', `Expected 1 server turn on lost ACK, saw ${snap.turns}`);
      await page.getByRole('button', { name: /Refresh call state/ }).click();
      await waitNotBusy();
      await page.getByText(/fd_rates|Server call state refreshed/).first().waitFor();
      const snapAfter = orch.getSnapshot(sid);
      if (snapAfter.turns !== 1) fail('DUPLICATE_REPLAY_ON_RECOVERY', `Recovery replayed turn; server turns=${snapAfter.turns}`);
    } else if (c.family === 'http-error') {
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.getByRole('button', { name: 'End Call' }).waitFor();
      const status = c.difficulty === 2 ? 500 : c.difficulty === 3 ? 502 : 503;
      let hit = false;
      await page.route('**/api/call/*/utterance', async (route) => {
        if (!hit) {
          hit = true;
          await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: `HTTP_${status}_FAIL` }) });
          return;
        }
        await route.continue();
      });
      await page.getByPlaceholder(/Type or speak caller turn/).fill('Check my fixed deposit maturity');
      await page.getByRole('button', { name: 'Send Turn' }).click();
      await page.locator('.error-banner').waitFor({ state: 'visible' });
      await waitNotBusy();
    } else if (c.family === 'invalid-json') {
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.getByRole('button', { name: 'End Call' }).waitFor();
      const payloads = ['<html>Bad Gateway</html>', '[1,2,3]', '{"turn":'];
      let hit = false;
      await page.route('**/api/call/*/utterance', async (route) => {
        if (!hit) {
          hit = true;
          await route.fulfill({ status: 200, contentType: 'text/plain', body: payloads[(c.difficulty - 2) % payloads.length] });
          return;
        }
        await route.continue();
      });
      await page.getByPlaceholder(/Type or speak caller turn/).fill('Check my fixed deposit rate');
      await page.getByRole('button', { name: 'Send Turn' }).click();
      await page.getByText(/incomplete\. Refresh call state/i).first().waitFor();
      await waitNotBusy();
    } else if (c.family === 'websocket-reconnect') {
      await page.addInitScript(() => {
        const sockets: WebSocket[] = [];
        const OrigWs = window.WebSocket;
        (window as any).__aurekaSockets = sockets;
        (window as any).WebSocket = class extends OrigWs {
          constructor(url: string | URL, protocols?: string | string[]) {
            super(url, protocols);
            sockets.push(this);
          }
        };
      });
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.getByRole('button', { name: 'End Call' }).waitFor();
      await page.waitForFunction(() => (window as any).__aurekaSockets?.length >= 1);
      await page.evaluate(() => {
        const s = (window as any).__aurekaSockets.at(-1) as WebSocket;
        s.close();
      });
      await page.getByText(/Call connection closed\. Refresh call state after reconnecting/).waitFor();
      await page.getByRole('button', { name: /Refresh call state/ }).click();
      await page.waitForFunction(() => (window as any).__aurekaSockets?.length >= 2);
      await page.getByText(/Server call state refreshed/).waitFor();
    } else if (c.family === 'duplicate-submit') {
      if (c.difficulty === 4) {
        let starts = 0;
        await page.route('**/api/call/start', async (route) => {
          starts++;
          await new Promise((r) => setTimeout(r, 250));
          await route.continue();
        });
        const btn = page.getByRole('button', { name: 'Start Call' });
        await btn.evaluate((el) => {
          (el as HTMLButtonElement).click();
          (el as HTMLButtonElement).click();
        });
        await page.getByRole('button', { name: 'End Call' }).waitFor();
        if (starts > 1) fail('DUPLICATE_SUBMIT', `Double-clicked Start Call sent ${starts} start requests`);
      } else if (c.difficulty === 3) {
        await page.getByRole('button', { name: /Call 2: FD Maturity/ }).click();
        await page.getByText('OTP Pending', { exact: true }).waitFor();
        let keypadHits = 0;
        await page.route('**/api/call/*/keypad', async (route) => {
          keypadHits++;
          await new Promise((r) => setTimeout(r, 250));
          await route.continue();
        });
        const otpBtn = page.getByRole('button', { name: /Tap to Key OTP/ }).first();
        await otpBtn.evaluate((el) => {
          (el as HTMLButtonElement).click();
          (el as HTMLButtonElement).click();
        });
        await waitNotBusy();
        if (keypadHits > 1) fail('DUPLICATE_KEYPAD_SUBMIT', `Double-clicked Tap to Key OTP sent ${keypadHits} requests`);
      } else {
        await page.getByRole('button', { name: 'Start Call' }).click();
        await page.getByRole('button', { name: 'End Call' }).waitFor();
        const sidMatch = /Session ([^\s<]+)/.exec((await page.locator('.badge-row').first().textContent()) ?? '');
        const sid = sidMatch![1];
        let uttCount = 0;
        await page.route('**/api/call/*/utterance', async (route) => {
          uttCount++;
          await new Promise((r) => setTimeout(r, 250));
          await route.continue();
        });
        await page.getByPlaceholder(/Type or speak caller turn/).fill('Please explain AU term deposit rules');
        const sendBtn = page.getByRole('button', { name: 'Send Turn' });
        await sendBtn.evaluate((el) => {
          (el as HTMLButtonElement).click();
          (el as HTMLButtonElement).click();
        });
        await waitNotBusy();
        if (uttCount > 1 || orch.getSnapshot(sid).turns > 1) {
          fail('DUPLICATE_SUBMIT', `Duplicate submit sent ${uttCount} HTTP requests, server turns=${orch.getSnapshot(sid).turns}`);
        }
      }
    } else if (c.family === 'switch-during-request') {
      await page.getByRole('button', { name: 'Start Call' }).click();
      await page.getByRole('button', { name: 'End Call' }).waitFor();
      let release: (() => void) | undefined;
      const seen = new Promise<void>((res) => {
        void page.route('**/api/call/*/utterance', async (route) => {
          res();
          await new Promise<void>((r) => { release = r; });
          await route.continue();
        });
      });
      await page.getByPlaceholder(/Type or speak caller turn/).fill('Check my fixed deposit maturity');
      await page.getByRole('button', { name: 'Send Turn' }).click();
      await seen;
      if (c.difficulty === 2) {
        const langSelect = page.getByLabel('Lang:');
        if (!(await langSelect.isDisabled())) {
          fail('SWITCH_NOT_GUARDED', 'Language selector stayed enabled while request was in-flight');
        }
        await page.getByRole('button', { name: 'End Call' }).click();
        release!();
        await page.getByRole('button', { name: 'Start Call' }).waitFor();
        if ((await page.getByRole('button', { name: 'End Call' }).count()) > 0) {
          fail('STALE_SESSION_REVIVED', 'Ended call revived by delayed response');
        }
      } else {
        await page.getByRole('button', { name: 'End Call' }).click();
        await page.getByRole('button', { name: 'Start Call' }).click();
        await page.getByRole('button', { name: 'End Call' }).waitFor();
        const newSid = /Session ([^\s<]+)/.exec((await page.locator('.badge-row').first().textContent()) ?? '')?.[1];
        release!();
        await new Promise((r) => setTimeout(r, 150));
        const currentSid = /Session ([^\s<]+)/.exec((await page.locator('.badge-row').first().textContent()) ?? '')?.[1];
        if (!newSid || currentSid !== newSid) {
          fail('STALE_SESSION_OVERWROTE_NEW_CALL', `Delayed response overwrote ${newSid} with ${currentSid}`);
        }
      }
    } else if (c.family === 'keypad-during-network-loss') {
      await page.getByRole('button', { name: /Call 2: FD Maturity/ }).click();
      await page.getByText('OTP Pending', { exact: true }).waitFor();
      const sidMatch = /Session ([^\s<]+)/.exec((await page.locator('.badge-row').first().textContent()) ?? '');
      const sid = sidMatch![1];
      const realOtp = orch.getSnapshot(sid).phoneInbox.at(-1)?.code;
      if (!realOtp) throw new Error('Expected simulated OTP');
      if ((await page.content()).includes(realOtp)) fail('KEYPAD_IN_DOM', 'Real OTP digits rendered in DOM');

      let failedOnce = false;
      await page.route('**/api/call/*/keypad', async (route) => {
        if (!failedOnce) {
          failedOnce = true;
          if (c.difficulty === 4) {
            await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'NET_LOSS' }) });
          } else {
            await route.abort('failed');
          }
          return;
        }
        await route.continue();
      });

      await page.getByRole('button', { name: /Tap to Key OTP/ }).first().click();
      await page.locator('.error-banner').waitFor({ state: 'visible' });
      await waitNotBusy();
      if ((await page.content()).includes(realOtp)) fail('KEYPAD_IN_DOM', 'Real OTP digits rendered in DOM after error');
      await page.getByText('OTP Pending', { exact: true }).waitFor();
      await page.getByRole('button', { name: /Tap to Key OTP/ }).first().click();
      await waitNotBusy();
      await page.getByText(/Scope: read:fd/).first().waitFor();
      if ((await page.content()).includes(realOtp)) fail('KEYPAD_IN_DOM', 'Real OTP digits rendered in DOM after verify');
    } else {
      fail('UNKNOWN_FAMILY', c.family);
    }

    if (pageErrors.length > 0) {
      fail('UNHANDLED_PAGEERROR', pageErrors.join('; '));
    }
  } catch (err) {
    failures.push({ category: 'BROWSER_FAULT_TEST_ERROR', detail: err instanceof Error ? err.message : String(err) });
  } finally {
    await context.close();
  }

  return {
    id: c.id,
    family: c.family,
    difficulty: c.difficulty,
    status: failures.length ? 'FAIL' : 'PASS',
    failures,
  };
}
