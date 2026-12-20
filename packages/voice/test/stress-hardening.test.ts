import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { MAX_LLM_CONTEXT_LINES, MAX_TRANSCRIPT_LINES, trimSessionArrays } from '@aureka/gateway';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator } from '../src/index.ts';

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tempDb(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-stress-'));
  dirs.push(dir);
  return path.join(dir, name);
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
