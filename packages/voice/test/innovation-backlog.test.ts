import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { MemoryMockBank, SYNTHETIC_CUSTOMERS, SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import {
  CallOrchestrator,
  GroqLlmProposer,
  InMemorySpanExporter,
  OfflineDeterministicProposer,
  SIMPLE_TTS_RATE,
  SpanRecorder,
  TracingBankAdapter,
  asBankAdapter,
  isPureLanguageSwitch,
  languageSwitchGreeting,
  reconcileOnTimeout,
  shortenForSimpleMode,
  splitSentences,
  synthesizeSentenceChunks,
  type BankAdapter,
  type FullBankAdapter,
  type LlmProposer,
  type SttProvider,
} from '../src/index.ts';

const dirs: string[] = [];
const handles: { bank: SqliteMockBank; kb: SqliteKbStore; audit: SqliteAuditAndFrictionStore }[] = [];

function setupHarness(bankAdapterFor?: (bank: SqliteMockBank) => FullBankAdapter) {
  const dir = mkdtempSync(join(tmpdir(), 'aureka-innov-'));
  dirs.push(dir);
  const bank = new SqliteMockBank(join(dir, 'bank.db'));
  const kb = new SqliteKbStore(join(dir, 'kb.db'));
  const auditStore = new SqliteAuditAndFrictionStore(
    join(dir, 'audit.db'),
    join(dir, 'anchor.ndjson'),
    'test-voice-anchor-secret-0123456789',
  );
  handles.push({ bank, kb, audit: auditStore });
  const orch = new CallOrchestrator({
    bank,
    ...(bankAdapterFor ? { bankAdapter: bankAdapterFor(bank) } : {}),
    kb,
    auditStore,
    speechProviderId: 'browser_local',
    llmProviderId: 'offline_deterministic',
    otpSeed: 'voice-test-seed',
  });
  return { orch, bank };
}

afterEach(() => {
  while (handles.length) {
    const h = handles.pop()!;
    h.audit.close();
    h.bank.db.close();
    h.kb.db.close();
  }
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('I16 language switch keeps case and auth', () => {
  it('detects a pure Hindi-to-Marathi switch without a new proposal', () => {
    assert.equal(isPureLanguageSwitch('Aata Marathi madhe bola.'), true);
    assert.equal(isPureLanguageSwitch('Majha savings balance sanga'), false);
    assert.match(languageSwitchGreeting('mr'), /Marathi madhe/);
    assert.doesNotMatch(languageSwitchGreeting('mr'), /\d{4,}/);
  });

  it('keeps verified scope and case, re-greets in Marathi, and does not carry auth to another customer', async () => {
    const { orch } = setupHarness();
    const started = await orch.startCall({
      callerLine: '+919000000001',
      lang: 'hi',
      synthesizeGreeting: false,
    });
    const sid = started.snapshot.sessionId;
    const customerA = started.snapshot.customerId;
    assert.ok(customerA);

    const ask = await orch.handleTextTurn(sid, 'Mere savings khaate mein abhi kitna balance pada hai?', { synthesizeTts: false });
    assert.equal(ask.pendingStage, 'otp');
    const code = orch.phone.latest('+919000000001');
    assert.ok(code);
    const answered = await orch.handleKeypad(sid, code, { synthesizeTts: false });
    assert.equal(answered.outcomes[0]?.kind, 'answered');
    const before = orch.getSnapshot(sid);
    const caseRef = before.caseSummary?.caseRef;
    assert.ok(caseRef);
    assert.ok(before.verifiedReadScopes.includes('read:balance:savings'));
    const inboxBefore = before.phoneInbox.length;
    const signalsBefore = [...before.signals];

    const switched = await orch.handleTextTurn(sid, 'Aata Marathi madhe bola.', { synthesizeTts: false });
    const after = orch.getSnapshot(sid);
    assert.equal(after.callerLang, 'mr');
    assert.equal(after.customerId, customerA);
    assert.equal(after.caseSummary?.caseRef, caseRef);
    assert.ok(after.verifiedReadScopes.includes('read:balance:savings'));
    assert.deepEqual(after.signals, signalsBefore);
    assert.equal(after.phoneInbox.length, inboxBefore);
    assert.equal(after.pendingStage, 'none');
    assert.equal(switched.llmProposal, null);
    assert.match(switched.botSpeak, /Marathi madhe/);
    assert.equal(orch.isCustomerVerifiedInSession(sid, customerA), true);

    const continued = await orch.handleTextTurn(sid, 'Majha savings balance sanga', { synthesizeTts: false });
    assert.equal(continued.pendingStage, 'none');
    assert.equal(orch.getSnapshot(sid).callerLang, 'mr');
    assert.equal(orch.getSnapshot(sid).phoneInbox.length, inboxBefore);
    assert.ok(orch.getSnapshot(sid).verifiedReadScopes.includes('read:balance:savings'));
    assert.equal(orch.getSnapshot(sid).customerId, customerA);

    const other = await orch.startCall({ callerLine: '+919000000002', lang: 'hi', synthesizeGreeting: false });
    assert.notEqual(other.snapshot.customerId, customerA);
    assert.equal(other.snapshot.verifiedReadScopes.length, 0);
    assert.equal(orch.isCustomerVerifiedInSession(sid, other.snapshot.customerId ?? ''), false);
    const replay = await orch.handleKeypad(other.snapshot.sessionId, code, { synthesizeTts: false });
    assert.notEqual(replay.outcomes[0]?.kind, 'answered');
    assert.notEqual(replay.outcomes[0]?.kind, 'executed');
  });
});

describe('I06 simple mode, repeat, and trusted-person consent', () => {
  it('shortens long sentences, slows TTS, and repeats the last approved answer', async () => {
    const long = 'This sentence is deliberately long so simple mode can cut the trailing clause, and it should not keep the second half after the conjunction when the whole line exceeds the limit.';
    const short = shortenForSimpleMode(long);
    assert.ok(short.length < long.length);
    assert.equal(shortenForSimpleMode('Your savings balance is rupees 48 hazaar 250.'), 'Your savings balance is rupees 48 hazaar 250.');

    const { orch } = setupHarness();
    const started = await orch.startCall({
      callerLine: '+919000000001',
      lang: 'en',
      simpleLanguage: true,
    });
    assert.equal(started.tts?.rate, SIMPLE_TTS_RATE);

    const sid = started.snapshot.sessionId;
    const ask = await orch.handleTextTurn(sid, 'Mere savings khaate mein abhi kitna balance pada hai?', { synthesizeTts: false });
    const code = orch.phone.latest('+919000000001');
    assert.ok(code);
    const answered = await orch.handleKeypad(sid, code, { synthesizeTts: false });
    assert.match(answered.botSpeak, /48 hazaar 250/);
    const inbox = orch.getSnapshot(sid).phoneInbox.length;

    const repeated = await orch.handleTextTurn(sid, 'Please repeat that', { synthesizeTts: false });
    assert.equal(repeated.llmProposal, null);
    assert.equal(repeated.botSpeak, answered.botSpeak);
    assert.equal(orch.getSnapshot(sid).phoneInbox.length, inbox);
    assert.equal(repeated.pendingStage, 'none');
    void ask;
  });

  it('writes trusted-person consent onto the handoff packet only when consented', async () => {
    const { orch } = setupHarness();
    const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
    const sid = snapshot.sessionId;
    const transferred = await orch.handleTextTurn(sid, 'Mujhe agent se baat karni hai', { synthesizeTts: false });
    assert.equal(transferred.outcomes[0]?.kind, 'transferred');
    assert.equal(transferred.handoffs.at(-1)?.trusted_person, undefined);
    assert.equal(orch.recordTrustedPersonConsent(sid, { consented: false }).recorded, false);
    assert.equal(orch.getSnapshot(sid).handoffs.at(-1)?.trusted_person, undefined);

    assert.equal(orch.recordTrustedPersonConsent(sid, { consented: true, relationship: 'family' }).recorded, true);
    const packet = orch.getSnapshot(sid).handoffs.at(-1);
    const trusted = packet?.trusted_person as { consent?: boolean; relationship?: string } | undefined;
    assert.equal(trusted?.consent, true);
    assert.equal(trusted?.relationship, 'family');
    assert.doesNotMatch(JSON.stringify({ consent: trusted?.consent, relationship: trusted?.relationship }), /\d{3,}/);
  });
});

describe('I03 keypad IVR does not steal OTP scope or call ASR', () => {
  it('balance OTP cannot authorise a later temporary block, and digits stay on the keypad path', async () => {
    const { orch, bank } = setupHarness();
    let asrCalls = 0;
    const { snapshot } = await orch.startCall({
      callerLine: '+919000000001',
      lang: 'en',
      synthesizeGreeting: false,
      ivr: true,
    });
    const sid = snapshot.sessionId;
    const stt = (orch as unknown as { stt: SttProvider }).stt;
    const originalTranscribe = stt.transcribe.bind(stt);
    stt.transcribe = async (...args) => {
      asrCalls += 1;
      return originalTranscribe(...args);
    };
    const balance = await orch.handleKeypad(sid, '1', { synthesizeTts: false });
    assert.equal(balance.pendingStage, 'otp');
    assert.equal(balance.outcomes[0]?.ruleId, 'AUTH_READ_SCOPED_OTP');
    assert.equal(asrCalls, 0);

    const stray = await orch.handleKeypad(sid, '2', { synthesizeTts: false });
    assert.equal(stray.outcomes[0]?.ruleId, 'OTP_MISMATCH');
    assert.equal(orch.getSnapshot(sid).pendingPurposeLabel?.toLowerCase().includes('balance') ?? false, true);
    assert.equal(asrCalls, 0);

    const code = orch.phone.latest('+919000000001');
    assert.ok(code);
    const answered = await orch.handleKeypad(sid, code, { synthesizeTts: false });
    assert.equal(answered.outcomes[0]?.kind, 'answered');

    const menu = await orch.handleKeypad(sid, '2', { synthesizeTts: false });
    assert.match(menu.botSpeak, /last four/i);
    const block = await orch.handleKeypad(sid, '4821', { synthesizeTts: false });
    assert.equal(block.pendingStage, 'otp');
    assert.equal(block.outcomes[0]?.ruleId, 'AUTH_PROTECTIVE_SCOPED_OTP');
    const replay = await orch.handleKeypad(sid, code, { synthesizeTts: false });
    assert.notEqual(replay.outcomes[0]?.kind, 'executed');
    assert.equal(bank.getCustomerById('C001')?.cards.find((card) => card.id === 'A-debit')?.status, 'ACTIVE');
    assert.equal(asrCalls, 0);

    const callbackCall = await orch.startCall({
      callerLine: '+919000000001',
      lang: 'en',
      synthesizeGreeting: false,
      ivr: true,
    });
    const callback = await orch.handleKeypad(callbackCall.snapshot.sessionId, '5', { synthesizeTts: false });
    assert.equal(callback.outcomes[0]?.ruleId, 'IVR_CALLBACK_RECORDED');
    assert.equal(orch.getSnapshot(callbackCall.snapshot.sessionId).callbackRequests?.length, 1);
    assert.equal(orch.getSnapshot(callbackCall.snapshot.sessionId).callbackRequests?.[0]?.channel, 'ivr_keypad');
    assert.equal(asrCalls, 0);
  });
});

describe('I08 config swap and I14 bank adapter', () => {
  it('the same public journey passes under offline deterministic and fixture Groq', async () => {
    const utterance = 'Which processing fee applies for a new personal loan?';
    const offline = setupHarness();
    const a = await offline.orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
    const offlineTurn = await offline.orch.handleTextTurn(a.snapshot.sessionId, utterance, { synthesizeTts: false });

    const server = http.createServer((_req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        choices: [{
          finish_reason: 'stop',
          message: {
            content: JSON.stringify({
              intent: 'kb_answer',
              slots: { chunk_id: 'fd_rates', query: utterance },
              subject: { holder: 'unknown' },
              confidence: 0.9,
              lang: 'en',
            }),
          },
        }],
      }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const alt = setupHarness();
      const port = (server.address() as { port: number }).port;
      const groq = new GroqLlmProposer({
        apiKey: randomUUID(),
        baseUrl: `http://127.0.0.1:${port}/openai/v1`,
      });
      assert.equal(groq.modeLabel, 'FIXTURE');
      (alt.orch as unknown as { llm: LlmProposer }).llm = groq;
      const b = await alt.orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const groqTurn = await alt.orch.handleTextTurn(b.snapshot.sessionId, utterance, { synthesizeTts: false });
      assert.equal(offlineTurn.outcomes[0]?.ruleId, 'KB_GROUNDED_ANSWER');
      assert.equal(groqTurn.outcomes[0]?.ruleId, 'KB_GROUNDED_ANSWER');
      assert.notEqual(offlineTurn.pendingStage, 'otp');
      assert.notEqual(groqTurn.pendingStage, 'otp');
      assert.equal(offlineTurn.outcomes[0]?.bankConfirmed, groqTurn.outcomes[0]?.bankConfirmed);
      assert.equal(new OfflineDeterministicProposer().id, 'offline_deterministic');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('mock bank conforms to BankAdapter, replays idempotency, and records internal spans', async () => {
    const bank = new MemoryMockBank(SYNTHETIC_CUSTOMERS);
    assert.equal(typeof asBankAdapter(bank).card, 'function');
    const exporter = new InMemorySpanExporter();
    const spans = new SpanRecorder(exporter);
    const traced = new TracingBankAdapter(bank, spans, true);
    const req = {
      idemKey: 'idem-innov-1',
      op: 'block_temp' as const,
      cardId: 'A-debit',
      customerId: 'C001',
    };
    const first = await traced.card(req) as { status?: string };
    const second = await traced.card(req) as { status?: string };
    assert.equal(first.status, 'COMMITTED');
    assert.equal(second.status, 'ALREADY_APPLIED');
    assert.equal(bank.count('A-debit', 'block_temp'), 1);
    const reconciled = await reconcileOnTimeout(traced, req.idemKey, spans) as { status?: string };
    assert.equal(reconciled.status, 'ALREADY_APPLIED');
    assert.ok(exporter.batches.some((batch) => batch.some((span) => span.name === 'bank.card' && span.status === 'ok')));
    assert.ok(exporter.batches.some((batch) => batch.some((span) => span.name === 'bank.reconcile')));
    // No card/PIN-like digit sequences in span attributes. (Searching whole
    // span JSON flakes: trace ids/sequential counters legitimately contain
    // digit runs — observed as a CI-only failure on 25 Dec 2026.)
    const attrValues = exporter.batches.flat().flatMap((span) => Object.values(span.attributes));
    assert.equal(attrValues.some((v) => /\d{4}/.test(v)), false);
  });

  it('orchestrator balance flow runs through a caller-supplied BankAdapter only', async () => {
    const readOps: string[] = [];
    let recording!: FullBankAdapter;
    const { orch, bank } = setupHarness((b) => {
      recording = {
        card: (req) => b.card(req),
        read: (req) => { readOps.push(req.op); return b.read(req); },
        status: (idemKey) => b.status(idemKey),
        listCustomers: () => b.listCustomers(),
        getCustomerById: (id) => b.getCustomerById(id),
        getProvenance: () => b.getProvenance(),
        resetDemoState: () => b.resetDemoState(),
      };
      return recording;
    });
    assert.equal(orch.bankAdapter, recording);
    assert.notEqual(orch.bankAdapter, bank);
    const started = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
    const turn = await orch.handleTextTurn(started.snapshot.sessionId, 'Mere jama wale savings khaate mein balance dikhaiye.', { synthesizeTts: false });
    assert.equal(turn.pendingStage, 'otp');
    const verified = await orch.handleLatestSmsKeypad(started.snapshot.sessionId, { synthesizeTts: false });
    assert.equal(verified.outcomes[0]?.ruleId, 'SCOPED_READ_BALANCE');
    assert.match(verified.botSpeak, /48,250/);
    assert.ok(readOps.includes('read_balance'));
  });
});

describe('I01 sentence TTS chunking', () => {
  it('splits sentences and reports first-byte time from the first chunk only', async () => {
    assert.deepEqual(splitSentences('Hello there. Next line!'), ['Hello there.', 'Next line!']);
    const calls: string[] = [];
    const result = await synthesizeSentenceChunks({
      async synthesize(text) {
        calls.push(text);
        return {
          audioBase64: '',
          mimeType: 'audio/wav',
          latencyMs: 12,
          firstByteMs: 4,
          modeLabel: 'OFFLINE_DEV',
        };
      },
    }, 'First sentence. Second sentence.', { lang: 'en-IN' });
    assert.equal(result.sentenceCount, 2);
    assert.deepEqual(calls, ['First sentence.', 'Second sentence.']);
    assert.equal(result.firstByteMs, 4);
    assert.ok((result.timings[1]?.firstByteMs ?? 0) >= result.firstByteMs);
  });
});

describe('I14 contract split: adapter-only orchestrator construction', () => {
  it('a FullBankAdapter with no SqliteMockBank drives the live balance path through the ports', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aureka-i14split-'));
    let mem = new MemoryMockBank(SYNTHETIC_CUSTOMERS);
    let resets = 0;
    const fake: FullBankAdapter = {
      card: (req) => mem.card(req),
      read: (req) => mem.read(req),
      status: (idemKey) => mem.status(idemKey),
      listCustomers: () => mem.customers,
      getCustomerById: (id) => mem.getCustomerById(id),
      getProvenance: () => mem.provenance,
      resetDemoState: () => { resets++; mem = new MemoryMockBank(SYNTHETIC_CUSTOMERS); },
    };
    const kb = new SqliteKbStore(join(dir, 'kb.db'));
    const auditStore = new SqliteAuditAndFrictionStore(
      join(dir, 'audit.db'),
      join(dir, 'anchor.ndjson'),
      'test-voice-anchor-secret-0123456789',
    );
    try {
      const orch = new CallOrchestrator({
        bankAdapter: fake,
        kb,
        auditStore,
        speechProviderId: 'browser_local',
        llmProviderId: 'offline_deterministic',
        otpSeed: 'voice-test-seed',
      });
      assert.equal(orch.bank, undefined);
      assert.equal(orch.bankAdapter, fake);

      const started = await orch.startCall({ callerLine: '+919000000001', lang: 'en', synthesizeGreeting: false });
      const turn = await orch.handleTextTurn(started.snapshot.sessionId, 'Mere jama wale savings khaate mein balance dikhaiye.', { synthesizeTts: false });
      assert.equal(turn.pendingStage, 'otp');
      const code = orch.phone.latest('+919000000001');
      assert.ok(code);
      const verified = await orch.handleKeypad(started.snapshot.sessionId, code, { synthesizeTts: false });
      assert.equal(verified.outcomes[0]?.ruleId, 'SCOPED_READ_BALANCE');
      assert.match(verified.botSpeak, /48,250/);

      orch.resetDemoWorld();
      assert.equal(resets, 1);

      assert.throws(
        () => new CallOrchestrator({ kb, auditStore, speechProviderId: 'browser_local', llmProviderId: 'offline_deterministic' } as never),
        /FullBankAdapter/,
      );
    } finally {
      auditStore.close();
      kb.db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
