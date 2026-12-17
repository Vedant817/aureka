import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp, type AurekaAppContext } from '../src/app.ts';

// Obviously-fake test fixtures (never real secrets).
const FULL_OP = 'test-full-operator-0000000000001';
const VIEW_OP = 'test-viewer-operator-0000000000002';
const ANCHOR_MAT = 'server-test-anchor-material-0123456789';
const OTP_MAT = 'server-test-otp-material-0123456789';

const dirs: string[] = [];
const ctxs: AurekaAppContext[] = [];

async function makeServer() {
  const dir = mkdtempSync(join(tmpdir(), 'aureka-assist-'));
  dirs.push(dir);
  const ctx = await buildApp({
    dbPath: join(dir, 'aureka.db'),
    anchorPath: join(dir, 'anchor.ndjson'),
    anchorSecret: ANCHOR_MAT,
    otpSeed: OTP_MAT,
    speechProviderId: 'browser_local',
    llmProviderId: 'offline_deterministic',
    staticDir: null,
    operatorTokens: [
      { id: 'op-full', token: FULL_OP, role: 'operator' },
      { id: 'op-viewer', token: VIEW_OP, role: 'operator_readonly' },
    ],
  });
  ctxs.push(ctx);
  return ctx;
}

afterEach(async () => {
  while (ctxs.length) await ctxs.pop()!.close();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('I07 handoff disposition endpoint', () => {
  it('records a disposition under the full operator role; read-only gets 403, missing token 401, bad payloads 400', async () => {
    const ctx = await makeServer();

    const ok = await ctx.app.inject({
      method: 'POST', url: '/api/handoffs/disposition',
      headers: { 'x-operator-token': FULL_OP },
      payload: { ticket: 'HO-1003', disposition: 'callback_booked' },
    });
    assert.equal(ok.statusCode, 200);
    const okBody = ok.json() as { ok: boolean; ticket: string; disposition: string; auditSeq: number };
    assert.equal(okBody.ok, true);
    assert.equal(okBody.ticket, 'HO-1003');
    assert.ok(Number.isInteger(okBody.auditSeq) && okBody.auditSeq >= 0);

    const ro = await ctx.app.inject({
      method: 'POST', url: '/api/handoffs/disposition',
      headers: { 'x-operator-token': VIEW_OP },
      payload: { ticket: 'HO-1003', disposition: 'resolved' },
    });
    assert.equal(ro.statusCode, 403);

    const noTok = await ctx.app.inject({
      method: 'POST', url: '/api/handoffs/disposition',
      payload: { ticket: 'HO-1003', disposition: 'resolved' },
    });
    assert.equal(noTok.statusCode, 401);

    const badTicket = await ctx.app.inject({
      method: 'POST', url: '/api/handoffs/disposition',
      headers: { 'x-operator-token': FULL_OP },
      payload: { ticket: 'not-a-ticket', disposition: 'resolved' },
    });
    assert.equal(badTicket.statusCode, 400);

    const badDisp = await ctx.app.inject({
      method: 'POST', url: '/api/handoffs/disposition',
      headers: { 'x-operator-token': FULL_OP },
      payload: { ticket: 'HO-1004', disposition: 'whatever' },
    });
    assert.equal(badDisp.statusCode, 400);
  });
});
