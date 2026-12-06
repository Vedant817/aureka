import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { GroqLlmProposer } from '../src/llmProposers.ts';
import { GROQ_MODEL, requireGroqFreeAccount } from '../src/groqGuard.ts';
import { UsageLedger } from '../src/quotaClient.ts';

test('Groq HTTP FIXTURE uses the supported model and unchanged typed prompt, no tools or authority autofill', async () => {
  const apiKey = randomUUID(); // TEST_ONLY ephemeral fixture authentication.
  let fail = false, calls = 0;
  const privateSentinel = randomUUID();
  const server = http.createServer(async (req, res) => {
    calls++;
    assert.equal(req.url, '/openai/v1/chat/completions'); assert.equal(req.headers.authorization, `Bearer ${apiKey}`);
    let body = ''; for await (const chunk of req) body += chunk;
    const value = JSON.parse(body);
    assert.equal(value.model, GROQ_MODEL); assert.equal(value.max_completion_tokens, 1024);
    assert.equal(value.reasoning_effort, 'low'); assert.equal(value.response_format.type, 'json_object');
    assert.equal(value.tools, undefined); assert.equal(value.messages.length, 2);
    if (fail) { res.writeHead(400).end(privateSentinel); return; }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ intent: 'loan_read', slots: {}, subject: { holder: 'other' }, confidence: 0.8, lang: 'en' }) } }], usage: { total_tokens: 100 } }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const provider = new GroqLlmProposer({ apiKey, baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/openai/v1` });
    const ctx = { sessionId: 'fixture-groq', callerCustomerRef: 'fixture-customer', scrubbedText: 'Transport-only foreign holder inquiry', lang: 'en' as const, llmHistory: [], lastReferent: null, availableCardKinds: [], availableSavingsLast4s: [], hasPendingConfirmation: false, hasPendingOtp: false };
    const result = await provider.propose(ctx);
    assert.equal(result.modeLabel, 'FIXTURE'); assert.deepEqual(result.proposal?.subject, { holder: 'other' });
    assert.equal(result.proposal?.session_id, ctx.sessionId);
    fail = true;
    await assert.rejects(provider.propose(ctx), (error: Error) => error.message.includes('HTTP 400') && !error.message.includes(privateSentinel));
    assert.equal(calls, 2);
    assert.throws(() => new GroqLlmProposer({ apiKey, baseUrl: 'https://different.invalid/openai/v1' }), /BLOCKED_TRANSPORT/);
    assert.throws(() => new GroqLlmProposer({ apiKey, model: 'unverified-model' }), /BLOCKED_MODEL/);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
});

test('Groq token settlement preserves reservations, bounds actual usage and enforces a persistent minute window', () => {
  let seed = 0x731c5a29;
  for (let index = 0; index < 64; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const reserved = 2000 + seed % 3000, actual = 1 + seed % reserved;
    const ledger = new UsageLedger(':memory:');
    try {
      ledger.reserve('groq', reserved, 200000, 100, 0, 0, 8000);
      assert.throws(() => ledger.settleTokens('groq', reserved + 1), /BLOCKED_USAGE_METER/);
      assert.equal(ledger.summary()[0].units, reserved);
      ledger.settleTokens('groq', actual); ledger.finish('groq');
      assert.equal(ledger.summary()[0].units, actual);
      assert.ok(ledger.intervalDelayMs('groq', 2100) > 0);
      assert.ok(ledger.tokenDelayMs('groq', 8000, 8000) > 0);
      assert.throws(() => ledger.reserve('groq', 8000, 200000, 100, 0, 0, 8000), /BLOCKED_RATE/);
      assert.equal(ledger.summary()[0].calls, 1);
    } finally { ledger.close(); }
  }
});

test('Groq free confirmation must be recent, credential-bound and explicitly no paid billing (FIXTURE)', () => {
  const apiKey = randomUUID(), original = fs.readFileSync;
  const good = { recordedAt: new Date().toISOString(), status: 'VERIFIED_FREE', paidBillingEnabled: false, source: 'USER_CONFIRMED', credentialFingerprint: createHash('sha256').update(apiKey).digest('hex') };
  let proof: unknown = good;
  fs.readFileSync = ((file: unknown, ...args: unknown[]) => String(file).endsWith('groq-free-account.json') ? JSON.stringify(proof) : (original as Function)(file, ...args)) as typeof fs.readFileSync;
  try {
    requireGroqFreeAccount(apiKey);
    for (const variant of [{ ...good, paidBillingEnabled: true }, { ...good, source: 'UNKNOWN' }, { ...good, status: 'UNKNOWN' }, { ...good, credentialFingerprint: 'wrong' }, { ...good, recordedAt: new Date(Date.now() - 86401000).toISOString() }, { ...good, recordedAt: new Date(Date.now() + 60000).toISOString() }, {}]) {
      proof = variant; assert.throws(() => requireGroqFreeAccount(apiKey), /BLOCKED_BILLING/);
    }
  } finally { fs.readFileSync = original; }
});
