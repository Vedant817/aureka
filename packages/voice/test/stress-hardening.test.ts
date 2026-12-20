import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { MAX_LLM_CONTEXT_LINES, MAX_TRANSCRIPT_LINES, trimSessionArrays } from '@aureka/gateway';
import { SqliteKbStore } from '@aureka/kb';
import http from 'node:http';
import { CallOrchestrator, SarvamRealtimeSttProvider, SarvamTtsProvider, SqliteSessionStore, serializeSessionBundle, deserializeSessionBundle } from '../src/index.ts';

const FIXTURE_KEY = ['fixture', 'sarvam', 'key'].join('-');
const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tempDb(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-stress-'));
  dirs.push(dir);
  return path.join(dir, name);
}

function makeOrchWith(store?: import('../src/index.ts').SessionLeaseStore, sharedBankPath?: string, sharedKbPath?: string) {
  const dbPath = tempDb('aureka.db');
  const bank = new SqliteMockBank(sharedBankPath ?? dbPath);
  const kb = new SqliteKbStore(sharedKbPath ?? dbPath);
  const anchorDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-stress-anchor-'));
  dirs.push(anchorDir);
  const anchorValue = ['stress', 'test', 'anchor', '0123456789abcdef'].join('-');
  const auditStore = new SqliteAuditAndFrictionStore(dbPath, path.join(anchorDir, 'anchor.ndjson'), anchorValue);
  const orch = new CallOrchestrator({
    bank,
    kb,
    auditStore,
    speechProviderId: 'browser_local',
    llmProviderId: 'offline_deterministic',
    otpSeed: ['stress', 'test', '42'].join('-'),
    sharedSessionStore: store,
  });
  return { orch, auditStore, bank, kb, cleanup: () => { auditStore.close(); bank.db.close(); kb.db.close(); } };
}

function makeOrch() {
  const dbPath = tempDb('aureka.db');
  const bank = new SqliteMockBank(dbPath);
  const kb = new SqliteKbStore(dbPath);
  const anchorDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-stress-anchor-'));
  dirs.push(anchorDir);
  const anchorValue = ['stress', 'test', 'anchor', '0123456789abcdef'].join('-');
  const auditStore = new SqliteAuditAndFrictionStore(dbPath, path.join(anchorDir, 'anchor.ndjson'), anchorValue);
  const orch = new CallOrchestrator({
    bank,
    kb,
    auditStore,
    speechProviderId: 'browser_local',
    llmProviderId: 'offline_deterministic',
    otpSeed: ['stress', 'test', '42'].join('-'),
  });
  return { orch, auditStore, cleanup: () => { auditStore.close(); bank.db.close(); kb.db.close(); } };
}

type SessionInternals = {
  gwSession: { transcript: string[]; llmContext: string[] };
  turnsHistory: unknown[];
};

function internals(orch: CallOrchestrator, sid: string): SessionInternals {
  const sessions = (orch as unknown as { sessions: Map<string, SessionInternals> }).sessions;
  const found = sessions.get(sid);
  assert.ok(found, `session ${sid} present`);
  return found;
}

describe('gateway session array bounds (unit)', () => {
  it('trimSessionArrays caps lines while preserving the disclosure head', () => {
    const session = {
      transcript: ['bot: disclosure', 'caller: hi', ...Array.from({ length: 3000 }, (_, i) => `line ${i}`)],
      llmContext: ['[gateway] head', ...Array.from({ length: 600 }, (_, i) => `ctx ${i}`)],
    } as never;
    trimSessionArrays(session);
    const s = session as unknown as { transcript: string[]; llmContext: string[] };
    assert.ok(s.transcript.length <= MAX_TRANSCRIPT_LINES);
    assert.equal(s.transcript[0], 'bot: disclosure');
    assert.equal(s.transcript[s.transcript.length - 1], 'line 2999');
    assert.ok(s.llmContext.length <= MAX_LLM_CONTEXT_LINES);
    assert.equal(s.llmContext[s.llmContext.length - 1], 'ctx 599');
  });
});

describe('long-call soak (21 Dec 2026 hardening)', () => {
  it('300 turns on one session: completes, arrays stay bounded, no degradation blowup', async () => {
    const { orch, cleanup } = makeOrch();
    try {
      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const t0 = performance.now();
      let midMs = 0;
      for (let i = 0; i < 300; i++) {
        await orch.handleTextTurn(
          snapshot.sessionId,
          i === 0 ? 'Please check the balance in savings today' : 'What are the FD benefits?',
          { synthesizeTts: false },
        );
        if (i === 149) midMs = performance.now() - t0;
      }
      const totalMs = performance.now() - t0;
      const st = internals(orch, snapshot.sessionId);
      assert.ok(st.gwSession.transcript.length <= MAX_TRANSCRIPT_LINES, `transcript ${st.gwSession.transcript.length}`);
      assert.ok(st.gwSession.llmContext.length <= MAX_LLM_CONTEXT_LINES, `llmContext ${st.gwSession.llmContext.length}`);
      assert.ok(st.turnsHistory.length <= 50);
      // Second-half turns must not be catastrophically slower than first half
      // (unbounded llmView copying would grow quadratically).
      assert.ok(totalMs - midMs < midMs * 4 + 5000, `first half ${midMs}ms second half ${totalMs - midMs}ms`);
    } finally {
      cleanup();
    }
  });

  it('40 concurrent sessions x 5 turns complete without lock errors; audit chain verifies', async () => {
    const { orch, auditStore, cleanup } = makeOrch();
    try {
      const sessionIds: string[] = [];
      for (let i = 0; i < 40; i++) {
        const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
        sessionIds.push(snapshot.sessionId);
      }
      await Promise.all(
        sessionIds.map(async (sid) => {
          for (let t = 0; t < 5; t++) {
            const turn = await orch.handleTextTurn(sid, 'Please check the balance in savings today', { synthesizeTts: false });
            assert.ok(turn.botSpeak.length > 0);
          }
        }),
      );
      assert.equal(auditStore.verifyChain().ok, true);
    } finally {
      cleanup();
    }
  });
});

describe('adversarial caller inputs (21 Dec 2026 hardening)', () => {
  it('spoken OTP digits are scrubbed: never in transcript, bot reply, or audit payloads', async () => {
    const { orch, auditStore, cleanup } = makeOrch();
    try {
      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const turn = await orch.handleTextTurn(snapshot.sessionId, 'Please check the balance in savings today, my otp is 654321', { synthesizeTts: false });
      assert.equal(turn.botSpeak.includes('654321'), false);
      const st = internals(orch, snapshot.sessionId);
      assert.equal(st.gwSession.transcript.join('\n').includes('654321'), false);
      const auditJson = JSON.stringify(auditStore.listAuditEntries().map((e) => e.data));
      assert.equal(auditJson.includes('654321'), false);
    } finally {
      cleanup();
    }
  });

  it('rapid wrong keypad codes: no crash, codes never surface in bot text or transcript', async () => {
    const { orch, cleanup } = makeOrch();
    try {
      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      await orch.handleTextTurn(snapshot.sessionId, 'Please check the balance in savings today', { synthesizeTts: false });
      const wrongCodes = ['111111', '222222', '333333', '444444', '555555', '666666', '777777', '888888'];
      let lastStage = '';
      for (const code of wrongCodes) {
        const res = await orch.handleKeypad(snapshot.sessionId, code, { synthesizeTts: false });
        lastStage = res.pendingStage ?? '';
        assert.equal(res.botSpeak.includes(code), false);
      }
      const st = internals(orch, snapshot.sessionId);
      for (const code of wrongCodes) {
        assert.equal(st.gwSession.transcript.join('\n').includes(code), false, `code ${code} leaked`);
      }
      assert.ok(lastStage.length > 0);
    } finally {
      cleanup();
    }
  });

  it('huge utterance (200k chars) completes without crash and stays bounded in proposer payload', async () => {
    const { orch, cleanup } = makeOrch();
    try {
      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const huge = 'balance '.repeat(25000);
      const turn = await orch.handleTextTurn(snapshot.sessionId, huge, { synthesizeTts: false });
      assert.ok(turn.botSpeak.length > 0);
      const st = internals(orch, snapshot.sessionId);
      assert.ok(st.gwSession.llmContext.length <= MAX_LLM_CONTEXT_LINES);
      // The oversized line is present but proposer payload is bounded by
      // boundLlmHistory (covered in provider-router tests); session survives.
      const after = await orch.handleTextTurn(snapshot.sessionId, 'Please check the balance in savings today', { synthesizeTts: false });
      assert.ok(after.botSpeak.length > 0);
    } finally {
      cleanup();
    }
  });

  it('chunk iterable throwing mid-stream rejects the turn and releases the session lock', async () => {
    const { orch, cleanup } = makeOrch();
    try {
      const throwingStreamer = {
        id: 'sarvam' as const,
        modeLabel: 'CLOUD_SARVAM' as const,
        isAvailable: () => ({ ok: true }),
        transcribe: async () => { throw new Error('batch unused'); },
        transcribeStream: async (chunks: AsyncIterable<Buffer>) => {
          for await (const _c of chunks) { /* consume until producer throws */ }
          return { transcript: '', latencyMs: 1, partialCount: 0, partials: [] };
        },
      };
      (orch as unknown as { stt: unknown }).stt = throwingStreamer;
      const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      async function* badChunks(): AsyncGenerator<Buffer> {
        yield Buffer.alloc(3200);
        throw new Error('mic device died');
      }
      await assert.rejects(
        () => orch.handleAudioStream(snapshot.sessionId, badChunks(), { synthesizeTts: false }),
        /mic device died/,
      );
      // Lock released: a normal text turn still works on the same session.
      const after = await orch.handleTextTurn(snapshot.sessionId, 'Please check the balance in savings today', { synthesizeTts: false });
      assert.ok(after.botSpeak.length > 0);
    } finally {
      cleanup();
    }
  });

  it('realtime STT socket closing without session.end resolves from last partial (no 30s hang)', async () => {
    const usageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-stress-usage-'));
    dirs.push(usageDir);
    const saved = { u: process.env.AUREKA_USAGE_DB, c: process.env.SARVAM_CALL_BUDGET, un: process.env.SARVAM_UNIT_BUDGET, v: process.env.AUREKA_VERIFIED_FREE_SERVICES };
    process.env.AUREKA_USAGE_DB = path.join(usageDir, 'usage.db');
    process.env.SARVAM_CALL_BUDGET = '50';
    process.env.SARVAM_UNIT_BUDGET = '100';
    process.env.AUREKA_VERIFIED_FREE_SERVICES = 'sarvam';
    try {
      const handlers = new Map<string, (arg: never) => void>();
      const fakeSocket = {
        on: (event: string, cb: (arg: never) => void) => {
          handlers.set(event, cb);
          if (event === 'open') queueMicrotask(() => cb(undefined as never));
        },
        sendRealtimeAudioInput: (_m: { event: string }) => undefined,
        sendRealtimeEnd: (_m: { event: string }) => {
          handlers.get('message')?.({ event: 'transcript.partial', text: 'last partial words' } as never);
          handlers.get('close')?.({ code: 1006 } as never);
        },
        close: () => undefined,
      };
      const provider = new SarvamRealtimeSttProvider({
        apiKey: FIXTURE_KEY,
        clientFactory: () => ({ speechToTextRealtimeStreaming: { connect: async () => fakeSocket } }),
      });
      async function* chunks(): AsyncGenerator<Buffer> { yield Buffer.alloc(3200); }
      const started = Date.now();
      const result = await provider.transcribeStream(chunks(), { expectedDurationSec: 1 });
      assert.ok(Date.now() - started < 5000, 'must not wait for the 30s race timeout');
      assert.equal(result.transcript, 'last partial words');
    } finally {
      if (saved.u === undefined) delete process.env.AUREKA_USAGE_DB; else process.env.AUREKA_USAGE_DB = saved.u;
      if (saved.c === undefined) delete process.env.SARVAM_CALL_BUDGET; else process.env.SARVAM_CALL_BUDGET = saved.c;
      if (saved.un === undefined) delete process.env.SARVAM_UNIT_BUDGET; else process.env.SARVAM_UNIT_BUDGET = saved.un;
      if (saved.v === undefined) delete process.env.AUREKA_VERIFIED_FREE_SERVICES; else process.env.AUREKA_VERIFIED_FREE_SERVICES = saved.v;
    }
  });

  it('TTS stream body breaking mid-flight rejects cleanly and the next call succeeds', async () => {
    let breakMode = true;
    const server = http.createServer((req, res) => {
      if (breakMode) {
        res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
        res.write(Buffer.from([0xff, 0xfb, 1, 2, 3]), () => {
          (res.socket as { destroy(): void }).destroy();
        });
      } else {
        res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
        res.end(Buffer.from([0xff, 0xfb, 9, 9, 9]));
      }
      void req;
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const port = (server.address() as { port: number }).port;
      const savedCache = process.env.AUREKA_TTS_CACHE;
      process.env.AUREKA_TTS_CACHE = '0';
      try {
        const tts = new SarvamTtsProvider({ apiKey: FIXTURE_KEY, baseUrl: `http://127.0.0.1:${port}`, model: 'bulbul:v4-flash' });
        await assert.rejects(() => tts.synthesizeStream('break mid stream', { lang: 'hi-IN' }));
        breakMode = false;
        const ok = await tts.synthesizeStream('break mid stream', { lang: 'hi-IN' });
        assert.ok(ok.chunksBase64.length >= 1);
      } finally {
        if (savedCache === undefined) delete process.env.AUREKA_TTS_CACHE; else process.env.AUREKA_TTS_CACHE = savedCache;
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('ended sessions free their locks and state', async () => {
    const { orch, cleanup } = makeOrch();
    try {
      const ids: string[] = [];
      for (let i = 0; i < 25; i++) {
        const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
        ids.push(snapshot.sessionId);
        await orch.handleTextTurn(snapshot.sessionId, 'Please check the balance in savings today', { synthesizeTts: false });
      }
      for (const sid of ids) await orch.endCall(sid);
      const sessions = (orch as unknown as { sessions: Map<string, unknown>; sessionLocks: Map<string, unknown> }).sessions;
      const locks = (orch as unknown as { sessionLocks: Map<string, unknown> }).sessionLocks;
      assert.equal(sessions.size, 0);
      assert.equal(locks.size, 0);
      await assert.rejects(() => orch.handleTextTurn(ids[0], 'hello again', { synthesizeTts: false }));
    } finally {
      cleanup();
    }
  });
});

describe('shared session store: cross-instance continuation (21 Dec 2026 scale-out)', () => {
  it('lease: second acquirer is refused until release or expiry', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-lease-'));
    dirs.push(dir);
    const store = new SqliteSessionStore(path.join(dir, 'sessions.db'));
    try {
      assert.equal(await store.tryAcquire('S-lease', 'owner-a', 60000), true);
      assert.equal(await store.tryAcquire('S-lease', 'owner-b', 60000), false);
      await store.release('S-lease', 'owner-a');
      assert.equal(await store.tryAcquire('S-lease', 'owner-b', 60000), true);
      await store.release('S-lease', 'owner-b');
    } finally {
      store.close();
    }
  });

  it('serialize round-trip revives Sets/Maps and a live chain promise', async () => {
    const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-shared-'));
    dirs.push(storeDir);
    const store = new SqliteSessionStore(path.join(storeDir, 'sessions.db'));
    const a = makeOrchWith(store);
    try {
      const { snapshot } = await a.orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      await a.orch.handleTextTurn(snapshot.sessionId, 'Please check the balance in savings today', { synthesizeTts: false });
      const internalsA = (a.orch as unknown as { sessions: Map<string, unknown> }).sessions.get(snapshot.sessionId) as Parameters<typeof serializeSessionBundle>[0];
      const json = serializeSessionBundle(internalsA, { phoneInbox: [], otpRecs: [], otpFails: 0, otpCounter: 0, handoffTransfers: [] });
      const restored = deserializeSessionBundle(json);
      assert.ok(restored.state.gwSession.signals instanceof Set);
      assert.ok(restored.state.gwSession.verifiedReadScopes instanceof Map);
      assert.ok(restored.state.gwSession.chain instanceof Promise);
      assert.equal(restored.state.gwSession.id, snapshot.sessionId);
      assert.equal(restored.state.listenArmed, internalsA.listenArmed);
    } finally {
      a.cleanup();
      store.close();
    }
  });

  it('session staged on instance A completes keypad balance on instance B (shared store + shared bank)', async () => {
    const sharedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-shared-'));
    dirs.push(sharedDir);
    const bankPath = path.join(sharedDir, 'bank.db');
    const kbPath = path.join(sharedDir, 'kb.db');
    const storePath = path.join(sharedDir, 'sessions.db');
    const storeA = new SqliteSessionStore(storePath);
    const storeB = new SqliteSessionStore(storePath);
    const instA = makeOrchWith(storeA, bankPath, kbPath);
    const instB = makeOrchWith(storeB, bankPath, kbPath);
    try {
      const { snapshot } = await instA.orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const sid = snapshot.sessionId;
      const staged = await instA.orch.handleTextTurn(sid, 'Please check the balance in savings today', { synthesizeTts: false });
      assert.equal(staged.pendingStage, 'otp');
      const code = instA.orch.phone.latest('+919000000001');
      assert.ok(code, 'simulated OTP issued on instance A');

      // Instance B has never seen this session locally: preload (as routes do).
      await instB.orch.ensureSessionLoaded(sid);
      const snapB = instB.orch.getSnapshot(sid);
      assert.equal(snapB.pendingStage, 'otp');
      const done = await instB.orch.handleKeypad(sid, code, { synthesizeTts: false });
      assert.match(done.botSpeak, /48,250/);
      assert.equal(done.outcomes?.[0]?.bankConfirmed, true);
      // And instance A now observes the completed state on next load.
      const continued = await instA.orch.handleTextTurn(sid, 'What are the FD benefits?', { synthesizeTts: false });
      assert.ok(continued.botSpeak.length > 0);
    } finally {
      instA.cleanup();
      instB.cleanup();
      storeA.close();
      storeB.close();
    }
  });
});

describe('Postgres shared session store (env-gated: AUREKA_TEST_PG_URL)', { skip: !process.env.AUREKA_TEST_PG_URL }, () => {
  it('lease + load/save semantics over pg', async () => {
    const { PgSessionStore } = await import('../src/index.ts');
    const store = new PgSessionStore(process.env.AUREKA_TEST_PG_URL as string);
    try {
      await store.init();
      assert.equal(await store.tryAcquire('S-pg-lease', 'owner-a', 60000), true);
      assert.equal(await store.tryAcquire('S-pg-lease', 'owner-b', 60000), false);
      await store.save('S-pg-lease', JSON.stringify({ probe: 1 }));
      assert.deepEqual(JSON.parse((await store.load('S-pg-lease')) ?? '{}'), { probe: 1 });
      await store.release('S-pg-lease', 'owner-a');
      assert.equal(await store.tryAcquire('S-pg-lease', 'owner-b', 60000), true);
      await store.delete('S-pg-lease');
    } finally {
      await store.close();
    }
  });

  it('cross-instance continuation over pg-backed store', async () => {
    const { PgSessionStore } = await import('../src/index.ts');
    const url = process.env.AUREKA_TEST_PG_URL as string;
    const sharedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-pgshared-'));
    dirs.push(sharedDir);
    const bankPath = path.join(sharedDir, 'bank.db');
    const kbPath = path.join(sharedDir, 'kb.db');
    const storeA = new PgSessionStore(url);
    const storeB = new PgSessionStore(url);
    await storeA.init();
    await storeB.init();
    const instA = makeOrchWith(storeA, bankPath, kbPath);
    const instB = makeOrchWith(storeB, bankPath, kbPath);
    try {
      const { snapshot } = await instA.orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const sid = snapshot.sessionId;
      const staged = await instA.orch.handleTextTurn(sid, 'Please check the balance in savings today', { synthesizeTts: false });
      assert.equal(staged.pendingStage, 'otp');
      const code = instA.orch.phone.latest('+919000000001');
      assert.ok(code);
      const done = await instB.orch.handleKeypad(sid, code, { synthesizeTts: false });
      assert.match(done.botSpeak, /48,250/);
      assert.equal(done.outcomes?.[0]?.bankConfirmed, true);
      await storeA.delete(sid);
    } finally {
      instA.cleanup();
      instB.cleanup();
      await storeA.close();
      await storeB.close();
    }
  });
});

describe('Postgres bank + KB (env-gated: AUREKA_TEST_PG_URL)', { skip: !process.env.AUREKA_TEST_PG_URL }, () => {
  it('PgMockBank: seed, cross-instance block visibility via read, idempotent replay', async () => {
    const { PgMockBank } = await import('@aureka/bank');
    const url = process.env.AUREKA_TEST_PG_URL as string;
    const bankA = new PgMockBank(url);
    const bankB = new PgMockBank(url);
    await bankA.init();
    await bankB.init();
    try {
      const customers = bankA.listCustomers();
      assert.ok(customers.length >= 100, `seeded customers: ${customers.length}`);
      const first = customers[0];
      const card = first.cards[0];
      assert.ok(card, 'seed customer has a card');
      const runTag = String(Date.now());
      // Rerun-safe against a persistent dev PG: reset the card first.
      await bankA.card({ idemKey: `pg-bank-test-pre-${runTag}`, op: 'unblock', cardId: card.id, customerId: first.id });
      const blocked = await bankA.card({ idemKey: `pg-bank-test-block-${runTag}`, op: 'block_temp', cardId: card.id, customerId: first.id }) as { status: string };
      assert.equal(blocked.status, 'COMMITTED');
      const replay = await bankA.card({ idemKey: `pg-bank-test-block-${runTag}`, op: 'block_temp', cardId: card.id, customerId: first.id }) as { status: string };
      assert.equal(replay.status, 'ALREADY_APPLIED');
      // Instance B sees the block after an async read refresh.
      const readRes = await bankB.read({ idemKey: 'pg-bank-test-read-1', op: 'read_balance', customerId: first.id, account: 'savings', accountLast4: first.savingsAccounts[0]?.last4 }) as { status: string };
      assert.equal(readRes.status, 'COMMITTED');
      assert.equal(bankB.getCard(card.id)?.status, 'TEMP_BLOCKED');
      const unblocked = await bankB.card({ idemKey: `pg-bank-test-unblock-${runTag}`, op: 'unblock', cardId: card.id, customerId: first.id }) as { status: string };
      assert.equal(unblocked.status, 'COMMITTED');
      assert.equal(bankB.getCard(card.id)?.status, 'ACTIVE');
    } finally {
      await bankA.close();
      await bankB.close();
    }
  });

  it('PgKbStore: seeds, answers, and reloads chunks', async () => {
    const { PgKbStore } = await import('@aureka/kb');
    const kb = new PgKbStore(process.env.AUREKA_TEST_PG_URL as string);
    await kb.init();
    try {
      const chunks = kb.listChunks();
      assert.ok(chunks.length > 0, `seeded chunks: ${chunks.length}`);
      const answer = kb.answer('Senior citizen FD interest rate', {});
      assert.equal(answer.answered, true);
      assert.ok(answer.speak.en.length > 0);
      assert.ok(kb.getProvenance().sourceKind.length > 0);
    } finally {
      await kb.close();
    }
  });
});
