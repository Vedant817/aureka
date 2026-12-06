import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { OllamaLlmProposer } from '../src/llmProposers.ts';
import { ollamaEndpoint, LOCAL_MODEL, prepareLocalModel } from '../src/ollamaTransport.ts';
import { UsageLedger } from '../src/quotaClient.ts';
import { CallOrchestrator } from '../src/dialogueManager.ts';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';

test('Local LLM HTTP FIXTURE preserves structured subjects; hard caps and 429 never fall back or retry', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-ollama-fixture-'));
  const previous = process.env.AUREKA_USAGE_DB;
  process.env.AUREKA_USAGE_DB = path.join(dir, 'usage.db');
  let calls = 0;
  const server = http.createServer(async (req, res) => {
    if (req.url === '/api/tags') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ models: [{ name: LOCAL_MODEL, size: 2500000000, digest: 'a'.repeat(64) }] })); return; }
    calls++;
    let body = ''; for await (const chunk of req) body += chunk;
    const data = JSON.parse(body);
    assert.equal(data.model, LOCAL_MODEL); assert.equal(data.think, false); assert.equal(data.options.num_ctx, 8192);
    assert.equal(data.format, 'json'); assert.equal(data.tools, undefined); assert.equal(req.headers.authorization, undefined);
    if (calls === 2) { res.writeHead(429).end(); return; }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ done: true, done_reason: 'stop', message: { content: JSON.stringify({ intent: 'loan_read', slots: {}, subject: { holder: 'other' }, confidence: 0.8, lang: 'en' }) } }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const provider = new OllamaLlmProposer({ baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}` });
    const context = { sessionId: 'fixture-local-session', callerCustomerRef: 'fixture-customer', scrubbedText: 'Untrusted inquiry for transport inspection', lang: 'en' as const, llmHistory: [], lastReferent: null, availableCardKinds: [], availableSavingsLast4s: [], hasPendingConfirmation: false, hasPendingOtp: false };
    const response = await provider.propose(context);
    assert.equal(response.modeLabel, 'FIXTURE'); assert.deepEqual(response.proposal?.subject, { holder: 'other' });
    assert.ok(response.ttftMs > 0); assert.ok(response.totalMs >= response.ttftMs);
    // Generated oversized prompt variants are independent of all evaluation utterances.
    let seed = 0x42bd7813;
    for (let i = 0; i < 64; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const character = String.fromCodePoint(0x4e00 + seed % 1000);
      await assert.rejects(provider.propose({ ...context, scrubbedText: character.repeat(9000 + i) }), /BLOCKED_CONTEXT_CAP/);
    }
    assert.equal(calls, 1);
    await assert.rejects(provider.propose(context), /BLOCKED_QUOTA/);
    await assert.rejects(provider.propose(context), /BLOCKED_QUOTA/);
    assert.equal(calls, 2);
    const ledger = new UsageLedger();
    try { const state = ledger.summary()[0]; assert.equal(state.calls, 2); assert.equal(state.blocked, 1); assert.equal(state.active, 0); } finally { ledger.close(); }
    for (const base of ['https://127.0.0.1:11434', 'http://localhost:11434', 'http://example.com', 'http://127.0.0.1:11434/path', 'http://user:pass@127.0.0.1:11434', 'http://127.0.0.1:11434?cloud=true']) assert.throws(() => ollamaEndpoint(base), /BLOCKED_LOCAL_TRANSPORT/);
  } finally {
    if (previous === undefined) delete process.env.AUREKA_USAGE_DB; else process.env.AUREKA_USAGE_DB = previous;
    await new Promise<void>((resolve) => server.close(() => resolve())); fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Invalid inactive local-provider configuration cannot break offline status; selecting it still refuses', () => {
  const previous = process.env.OLLAMA_BASE_URL;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-inactive-provider-')), file = path.join(dir, 'test.db');
  const bank = new SqliteMockBank(file), kb = new SqliteKbStore(file), audit = new SqliteAuditAndFrictionStore(file, null, randomUUID()); // TEST_ONLY per-run anchor.
  try {
    const orch = new CallOrchestrator({ bank, kb, auditStore: audit, speechProviderId: 'browser_local', llmProviderId: 'offline_deterministic' });
    for (let index = 0; index < 12; index++) {
      process.env.OLLAMA_BASE_URL = `http://localhost:${11400 + index}`;
      const invalid = orch.getProviderStatus().llm.availableProviders.find((p) => p.id === 'ollama');
      assert.equal(invalid?.available, false); assert.equal(invalid?.modeLabel, 'BLOCKED');
      assert.throws(() => new OllamaLlmProposer(), /BLOCKED_LOCAL_TRANSPORT/);
    }
  } finally {
    if (previous === undefined) delete process.env.OLLAMA_BASE_URL; else process.env.OLLAMA_BASE_URL = previous;
    audit.close(); kb.db.close(); bank.db.close(); fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Local preload HTTP FIXTURE has an empty prompt, a bounded independent deadline, and consumes a persistent call', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-local-load-'));
  const previous = { db: process.env.AUREKA_USAGE_DB, cap: process.env.OLLAMA_PRELOAD_SECONDS_CAP, fetch: globalThis.fetch };
  process.env.AUREKA_USAGE_DB = path.join(dir, 'usage.db');
  let loads = 0;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith('/api/tags')) return Response.json({ models: [{ name: LOCAL_MODEL, size: 2500000000, digest: 'b'.repeat(64) }] });
    const body = JSON.parse(String(init?.body));
    assert.equal(body.prompt, ''); assert.equal(body.model, LOCAL_MODEL); assert.equal(body.stream, false);
    assert.equal(init?.redirect, 'error'); assert.ok(init?.signal); loads++;
    return Response.json({ done: true, done_reason: 'load', response: '' });
  };
  try {
    assert.equal((await prepareLocalModel()).status, 'LOADED_NO_GENERATION');
    for (let index = 0; index < 12; index++) {
      process.env.OLLAMA_PRELOAD_SECONDS_CAP = String(181 + index);
      await assert.rejects(prepareLocalModel(), /BLOCKED_CONFIG/);
    }
    for (const value of ['1.0001', '179.9999']) {
      process.env.OLLAMA_PRELOAD_SECONDS_CAP = value;
      await assert.rejects(prepareLocalModel(), /BLOCKED_CONFIG/);
    }
    assert.equal(loads, 1);
    const ledger = new UsageLedger();
    try { assert.equal(ledger.summary()[0].calls, 1); assert.equal(ledger.summary()[0].units, 0); } finally { ledger.close(); }
  } finally {
    globalThis.fetch = previous.fetch;
    for (const [key, value] of [['AUREKA_USAGE_DB', previous.db], ['OLLAMA_PRELOAD_SECONDS_CAP', previous.cap]] as const) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Preload rejects generated missing/wrong-type response envelopes instead of claiming readiness (FIXTURE)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-load-envelope-'));
  const previous = { db: process.env.AUREKA_USAGE_DB, fetch: globalThis.fetch };
  process.env.AUREKA_USAGE_DB = path.join(dir, 'usage.db');
  const variants = [{ done: true }, { done: 1, response: '' }, { done: false, response: '' }, { done: true, response: null }, { done: true, response: false }, { done: true, response: 'Unexpected generation' }];
  let current: unknown;
  globalThis.fetch = async (input) => String(input).endsWith('/api/tags')
    ? Response.json({ models: [{ name: LOCAL_MODEL, size: 2500000000, digest: 'c'.repeat(64) }] }) : Response.json(current);
  try {
    const rotation = 0x8c12de41 % variants.length;
    for (let index = 0; index < variants.length; index++) {
      current = variants[(index + rotation) % variants.length];
      await assert.rejects(prepareLocalModel(), /BLOCKED_PRELOAD_RESPONSE/);
    }
  } finally {
    globalThis.fetch = previous.fetch;
    if (previous.db === undefined) delete process.env.AUREKA_USAGE_DB; else process.env.AUREKA_USAGE_DB = previous.db;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
