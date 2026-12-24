import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp, DPDP_NOTICE_VERSION, type AurekaAppContext } from '../src/app.ts';

// Obviously-fake test fixtures (never real secrets).
const FULL_OP = 'test-full-operator-0000000000001';
const VIEW_OP = 'test-viewer-operator-0000000000002';
const ANCHOR_MAT = 'server-test-anchor-material-0123456789';
const OTP_MAT = 'server-test-otp-material-0123456789';
const WRONG_OP = 'test-wrong-operator-0000000000000';

const dirs: string[] = [];
const ctxs: AurekaAppContext[] = [];

async function makeServer(extra: Parameters<typeof buildApp>[0] = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'aureka-sec-'));
  dirs.push(dir);
  const ctx = await buildApp({
    dbPath: join(dir, 'aureka.db'),
    anchorPath: join(dir, 'anchor.ndjson'),
    anchorSecret: ANCHOR_MAT,
    otpSeed: OTP_MAT,
    speechProviderId: 'browser_local',
    llmProviderId: 'offline_deterministic',
    staticDir: null,
    ...extra,
  });
  ctxs.push(ctx);
  return ctx;
}

afterEach(async () => {
  while (ctxs.length) await ctxs.pop()!.close();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  delete process.env.AUREKA_OPERATOR_TOKENS;
});

describe('S08 per-operator tokens with roles', () => {
  it('full operator token can mutate; read-only token authenticates but is refused with 403; missing/wrong token gets 401', async () => {
    const ctx = await makeServer({
      operatorTokens: [
        { id: 'op-full', token: FULL_OP, role: 'operator' },
        { id: 'op-viewer', token: VIEW_OP, role: 'operator_readonly' },
      ],
    });
    assert.deepEqual(ctx.operatorIdentities, [
      { id: 'op-full', role: 'operator' },
      { id: 'op-viewer', role: 'operator_readonly' },
    ]);
    // Primary token exposed for back-compat is a full-role token.
    assert.equal(ctx.operatorToken, FULL_OP);

    const noTok = await ctx.app.inject({ method: 'POST', url: '/api/kill-switch', payload: { mode: 'info_only' } });
    assert.equal(noTok.statusCode, 401);
    const wrongTok = await ctx.app.inject({
      method: 'POST', url: '/api/kill-switch',
      headers: { 'x-operator-token': WRONG_OP },
      payload: { mode: 'info_only' },
    });
    assert.equal(wrongTok.statusCode, 401);

    const readonly = await ctx.app.inject({
      method: 'POST', url: '/api/kill-switch',
      headers: { 'x-operator-token': VIEW_OP },
      payload: { mode: 'info_only' },
    });
    assert.equal(readonly.statusCode, 403);
    assert.equal(readonly.json().error, 'OPERATOR_ROLE_INSUFFICIENT');
    // Bearer form works too, and the read-only token still cannot reset the bank.
    const readonlyReset = await ctx.app.inject({
      method: 'POST', url: '/api/bank/reset',
      headers: { authorization: `Bearer ${VIEW_OP}` },
    });
    assert.equal(readonlyReset.statusCode, 403);

    const full = await ctx.app.inject({
      method: 'POST', url: '/api/kill-switch',
      headers: { 'x-operator-token': FULL_OP },
      payload: { mode: 'info_only' },
    });
    assert.equal(full.statusCode, 200);
    await ctx.app.inject({
      method: 'POST', url: '/api/kill-switch',
      headers: { 'x-operator-token': FULL_OP },
      payload: { mode: 'normal' },
    });
  });

  it('single explicit operatorToken keeps full-role behaviour (demo back-compat)', async () => {
    const ctx = await makeServer({ operatorToken: FULL_OP });
    assert.deepEqual(ctx.operatorIdentities, [{ id: 'primary', role: 'operator' }]);
    const res = await ctx.app.inject({
      method: 'POST', url: '/api/bank/reset',
      headers: { 'x-operator-token': FULL_OP },
    });
    assert.equal(res.statusCode, 200);
  });

  it('AUREKA_OPERATOR_TOKENS env JSON works and malformed values fail closed without echoing token material', async () => {
    process.env.AUREKA_OPERATOR_TOKENS = JSON.stringify([
      { id: 'env-full', token: FULL_OP, role: 'operator' },
      { id: 'env-viewer', token: VIEW_OP, role: 'operator_readonly' },
    ]);
    const ctx = await makeServer();
    const res = await ctx.app.inject({
      method: 'POST', url: '/api/kill-switch',
      headers: { 'x-operator-token': VIEW_OP },
      payload: { mode: 'human_only' },
    });
    assert.equal(res.statusCode, 403);

    const badMaterial = 'leakmevalue-leakmevalue-123456';
    process.env.AUREKA_OPERATOR_TOKENS = JSON.stringify([{ id: 'x', token: badMaterial, role: 'bogus' }]);
    await assert.rejects(
      () => makeServer(),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message.includes('leakmevalue'), false, 'error must not echo token material');
        return true;
      },
    );
    delete process.env.AUREKA_OPERATOR_TOKENS;
  });
});

describe('S06 DPDP notice + consent recording', () => {
  it('serves the notice and records purpose-limited consent in the masked audit log', async () => {
    const ctx = await makeServer({ operatorToken: FULL_OP });

    const notice = await ctx.app.inject({ method: 'GET', url: '/api/privacy/notice' });
    assert.equal(notice.statusCode, 200);
    assert.equal(notice.json().noticeVersion, DPDP_NOTICE_VERSION);
    assert.ok(notice.json().purposes.some((p: { id: string }) => p.id === 'voice_call_processing'));

    const ok = await ctx.app.inject({
      method: 'POST', url: '/api/privacy/consent',
      payload: {
        subjectRef: 'C001',
        granted: true,
        purposes: ['voice_call_processing', 'call_recording_disclosure'],
        noticeVersion: DPDP_NOTICE_VERSION,
        lang: 'en',
      },
    });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().granted, true);
    assert.equal(typeof ok.json().auditSeq, 'number');

    const entries = ctx.auditStore.listAuditEntries();
    const consentEntry = entries.find((e) => e.event === 'dpdp_consent_recorded');
    assert.ok(consentEntry);
    assert.equal((consentEntry.data as { granted?: unknown }).granted, true);
    // Masked: pseudonym only, never the raw subject reference.
    const serialized = JSON.stringify(consentEntry.data);
    assert.equal(serialized.includes('"C001"'), false);
    assert.match(serialized, /PSE-/);

    // Withdrawal with no purposes records granted=false.
    const withdrawn = await ctx.app.inject({
      method: 'POST', url: '/api/privacy/consent',
      payload: { granted: false, purposes: [], noticeVersion: DPDP_NOTICE_VERSION },
    });
    assert.equal(withdrawn.statusCode, 200);
    assert.equal(withdrawn.json().granted, false);
  });

  it('rejects stale notice versions, unknown purposes, and grant-without-purpose', async () => {
    const ctx = await makeServer({ operatorToken: FULL_OP });
    const stale = await ctx.app.inject({
      method: 'POST', url: '/api/privacy/consent',
      payload: { granted: true, purposes: ['voice_call_processing'], noticeVersion: 'dpdp-notice-v0' },
    });
    assert.equal(stale.statusCode, 400);
    assert.equal(stale.json().error, 'NOTICE_VERSION_MISMATCH');

    const badPurpose = await ctx.app.inject({
      method: 'POST', url: '/api/privacy/consent',
      payload: { granted: true, purposes: ['sell_my_data'], noticeVersion: DPDP_NOTICE_VERSION },
    });
    assert.equal(badPurpose.statusCode, 400);

    const noPurpose = await ctx.app.inject({
      method: 'POST', url: '/api/privacy/consent',
      payload: { granted: true, purposes: [], noticeVersion: DPDP_NOTICE_VERSION },
    });
    assert.equal(noPurpose.statusCode, 400);

    const noGrantFlag = await ctx.app.inject({
      method: 'POST', url: '/api/privacy/consent',
      payload: { purposes: ['voice_call_processing'], noticeVersion: DPDP_NOTICE_VERSION },
    });
    assert.equal(noGrantFlag.statusCode, 400);

    // Rejections must not write consent audit entries.
    assert.equal(ctx.auditStore.listAuditEntries().some((e) => e.event === 'dpdp_consent_recorded'), false);
  });

  it('sets security headers and enforces 64KB default JSON bodyLimit outside /audio', async () => {
    const ctx = await makeServer({ operatorToken: FULL_OP });
    const res = await ctx.app.inject({ method: 'GET', url: '/api/health' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
    assert.equal(res.headers['cache-control'], 'no-store');

    const tooBig = await ctx.app.inject({
      method: 'POST',
      url: '/api/call/start',
      payload: { callerLine: 'x'.repeat(70 * 1024) },
    });
    assert.equal(tooBig.statusCode, 413);
  });
});
