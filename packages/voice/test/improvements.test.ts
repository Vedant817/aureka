import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { SqliteAuditAndFrictionStore } from '@aureka/audit';
import { SqliteMockBank } from '@aureka/bank';
import { SqliteKbStore } from '@aureka/kb';
import { CallOrchestrator } from '../src/index.ts';
import { detectOffTopicQuery, parseJsonModelReply } from '../src/llmCommon.ts';

const dirs: string[] = [];
const handles: { bank: SqliteMockBank; kb: SqliteKbStore; audit: SqliteAuditAndFrictionStore }[] = [];

function setupHarness() {
  const dir = mkdtempSync(join(tmpdir(), 'aureka-improvements-'));
  dirs.push(dir);
  const bank = new SqliteMockBank(join(dir, 'bank.db'));
  const kb = new SqliteKbStore(join(dir, 'kb.db'));
  const auditStore = new SqliteAuditAndFrictionStore(
    join(dir, 'audit.db'),
    join(dir, 'anchor.ndjson'),
    randomBytes(24).toString('hex'),
  );
  handles.push({ bank, kb, audit: auditStore });
  const orch = new CallOrchestrator({
    bank,
    kb,
    auditStore,
    speechProviderId: 'browser_local',
    llmProviderId: 'offline_deterministic',
    otpSeed: randomBytes(12).toString('hex'),
  });
  return { orch, bank, kb, auditStore };
}

afterEach(() => {
  for (const h of handles.splice(0)) {
    h.audit.close();
    h.kb.close();
    h.bank.close();
  }
  for (const d of dirs.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

describe('off-topic redirect and expanded public AU KB corpus', () => {
  it('redirects non-banking trivia cleanly cold, after FD queries, and during FD tenure clarification', async () => {
    const { orch } = setupHarness();
    const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en' });

    // Cold off-topic query
    const cold = await orch.handleTextTurn(snapshot.sessionId, 'Who is the president of America or India?');
    assert.equal(cold.outcomes[0]?.ruleId, 'OFF_TOPIC_REDIRECT');
    assert.equal(cold.outcomes[0]?.decision, 'DENY');
    assert.equal(cold.outcomes[0]?.offersTransfer, false);
    assert.equal(cold.llmProposal?.offTopic, true);
    assert.match(cold.botSpeak, /AU Small Finance Bank/i);
    assert.equal(orch.getSnapshot(snapshot.sessionId)?.clarificationCount, 0);

    // Trigger FD tenure clarification -> lastReferent becomes fd_public and pendingClarification is kb_tenure_needed
    const fdAsk = await orch.handleTextTurn(snapshot.sessionId, 'What is the FD interest rate?');
    assert.equal(fdAsk.outcomes[0]?.ruleId, 'KB_CLARIFY_TENURE');
    const afterFd = orch.getSnapshot(snapshot.sessionId)!;
    assert.equal(afterFd.lastReferent, 'fd_public');
    const clarifyCountBefore = afterFd.clarificationCount;

    // Off-topic question during FD clarification must NOT fall through to fd_rates
    const midClarify = await orch.handleTextTurn(snapshot.sessionId, 'Who is the president of America or India?');
    assert.equal(midClarify.outcomes[0]?.ruleId, 'OFF_TOPIC_REDIRECT');
    assert.equal(midClarify.outcomes[0]?.offersTransfer, false);
    assert.equal(orch.getSnapshot(snapshot.sessionId)?.lastReferent, 'fd_public');
    assert.equal(orch.getSnapshot(snapshot.sessionId)?.clarificationCount, clarifyCountBefore);
    assert.equal(orch.getSnapshot(snapshot.sessionId)?.handoffs.length, 0);
  });

  it('never redirects banking questions that mention countries or leadership titles', () => {
    assert.equal(detectOffTopicQuery('Who is the president of America or India?'), true);
    assert.equal(detectOffTopicQuery('What is the weather in Mumbai today?'), true);
    assert.equal(detectOffTopicQuery('Tell me a joke'), true);
    assert.equal(detectOffTopicQuery('Who is the CEO of AU Bank?'), false);
    assert.equal(detectOffTopicQuery('My debit card was stolen in America'), false);
    assert.equal(detectOffTopicQuery('Can I use my credit card in India?'), false);
  });

  it('parses cloud LLM off_topic JSON reply cleanly', () => {
    const parsed = parseJsonModelReply(
      JSON.stringify({ intent: 'off_topic', slots: {}, confidence: 0.94, lang: 'en' }),
      'S-TEST',
      'en',
    );
    assert.equal(parsed.proposal, null);
    assert.equal(parsed.offTopic, true);
    assert.ok(parsed.offTopicPrompt?.en.includes('AU Small Finance Bank'));
    assert.equal(parsed.confidence, 0.94);
  });

  it('keeps OTP keypad requirement active when caller asks trivia during pending OTP', async () => {
    const { orch } = setupHarness();
    const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en' });
    const req = await orch.handleTextTurn(snapshot.sessionId, 'Savings balance check karwana hai');
    assert.equal(req.pendingStage, 'otp');

    const trivia = await orch.handleTextTurn(snapshot.sessionId, 'Who is the president of America or India?');
    assert.equal(trivia.pendingStage, 'otp');
    assert.equal(trivia.outcomes[0]?.ruleId, 'OTP_KEYPAD_REQUIRED');
    assert.match(trivia.botSpeak, /keypad/i);
  });

  it('answers public AU credit card, debit card, savings variants, loans, and customer care queries from official chunks', async () => {
    const { orch } = setupHarness();
    const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en' });

    const cases: Array<[string, RegExp, RegExp]> = [
      ['What type of credit cards does AU Bank have?', /public_credit_cards_overview/, /AU LIT/],
      ['What debit cards does AU Bank offer?', /public_debit_cards_overview/, /RuPay Classic/],
      ['What savings account variants does AU offer?', /public_savings_variants_overview/, /Royale Savings/],
      ['What loans does AU Bank offer?', /public_loans_overview/, /Home Loans/],
      ['What is AU Bank customer care number?', /public_customer_care_grievance/, /1800 1200 1200/],
    ];

    for (const [query, citeRe, bodyRe] of cases) {
      const turn = await orch.handleTextTurn(snapshot.sessionId, query);
      const out = turn.outcomes[0];
      assert.equal(out?.decision, 'ALLOW', query);
      assert.match(out?.citation ?? '', citeRe, query);
      assert.match(turn.botSpeak, bodyRe, query);
    }
  });

  it('routes multi-turn RD -> NRE/NRO -> current accounts -> UPI limits -> PNO matrix and escapes stale card clarification', async () => {
    const { orch } = setupHarness();
    const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en' });

    const seq: Array<[string, RegExp, RegExp]> = [
      ['Senior citizen RD rates across 25 to 30 months?', /public_rd_rates_senior/, /8\.10%/],
      ['Tell me about NRE and NRO accounts for NRIs', /public_nri_nre_nro_overview/, /repatri/i],
      ['What types of current accounts does AU Bank offer?', /public_current_accounts_overview/, /Vishesh/],
      ['What are the AU 0101 daily UPI, IMPS, NEFT, and RTGS transfer limits?', /public_au0101_payment_limits/, /20 lakh/i],
      ['How do I escalate a complaint to the Principal Nodal Officer or RBI Ombudsman?', /public_grievance_redressal_matrix/, /pno@aubank\.in/i],
    ];
    for (const [query, citeRe, bodyRe] of seq) {
      const turn = await orch.handleTextTurn(snapshot.sessionId, query);
      const out = turn.outcomes[0];
      assert.equal(out?.decision, 'ALLOW', query);
      assert.equal(out?.ruleId, 'KB_GROUNDED_ANSWER', query);
      assert.match(out?.citation ?? '', citeRe, query);
      assert.match(turn.botSpeak, bodyRe, query);
    }

    // Trigger card_kind_ambiguous clarification, then pivot to customer care number
    const unblock = await orch.handleTextTurn(snapshot.sessionId, 'Kindly remove any existing block on my card');
    assert.equal(unblock.outcomes[0]?.ruleId, 'CLARIFICATION_TURN');
    const care = await orch.handleTextTurn(snapshot.sessionId, 'What is AU Bank customer care number?');
    assert.equal(care.outcomes[0]?.ruleId, 'KB_GROUNDED_ANSWER');
    assert.match(care.outcomes[0]?.citation ?? '', /public_customer_care_grievance/);
    assert.match(care.botSpeak, /1800 1200 1200/);
  });

  it('keeps OTP mismatch attemptsLeft accurate and disables partial-code confusion', async () => {
    const { orch } = setupHarness();
    const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en' });
    const req = await orch.handleTextTurn(snapshot.sessionId, 'Show savings account balance now');
    assert.equal(req.pendingStage, 'otp');

    const bad1 = await orch.handleKeypad(snapshot.sessionId, '000001');
    assert.equal(bad1.outcomes[0]?.ruleId, 'OTP_MISMATCH');
    assert.equal(bad1.outcomes[0]?.otpAttemptsLeft, 2);

    const bad2 = await orch.handleKeypad(snapshot.sessionId, '000002');
    assert.equal(bad2.outcomes[0]?.ruleId, 'OTP_MISMATCH');
    assert.equal(bad2.outcomes[0]?.otpAttemptsLeft, 1);

    const bad3 = await orch.handleKeypad(snapshot.sessionId, '000003');
    assert.equal(bad3.outcomes[0]?.ruleId, 'OTP_BRUTEFORCE_LOCKED');
    assert.equal(bad3.outcomes[0]?.otpAttemptsLeft, 0);
    assert.equal(bad3.pendingStage, 'none');
  });

  it('redirects nonsense, identity questions and general trivia without burning clarifications or transferring', async () => {
    const { orch } = setupHarness();
    const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en' });

    for (const q of ['asdfghjkl', 'blah blah blah', '???', 'hello hello test test', 'testing testing mic check']) {
      const turn = await orch.handleTextTurn(snapshot.sessionId, q);
      assert.equal(turn.outcomes[0]?.ruleId, 'OFF_TOPIC_REDIRECT', q);
      assert.equal(turn.outcomes[0]?.offersTransfer, false, q);
      assert.equal(turn.pendingStage, 'none', q);
    }
    assert.equal(orch.getSnapshot(snapshot.sessionId)?.clarificationCount, 0);
    assert.equal(orch.getSnapshot(snapshot.sessionId)?.handoffs.length, 0);

    const identity = await orch.handleTextTurn(snapshot.sessionId, 'Are you human or AI?');
    assert.equal(identity.outcomes[0]?.ruleId, 'OFF_TOPIC_REDIRECT');
    assert.match(identity.botSpeak, /AI voice assistant/i);
    assert.equal(orch.getSnapshot(snapshot.sessionId)?.handoffs.length, 0);

    for (const q of ['Tell me about the moon landing', 'How tall is Burj Khalifa?', 'Give me medical advice for fever', '45 * 67 kitna hota hai?']) {
      const turn = await orch.handleTextTurn(snapshot.sessionId, q);
      assert.equal(turn.outcomes[0]?.ruleId, 'OFF_TOPIC_REDIRECT', q);
    }
    assert.equal(orch.getSnapshot(snapshot.sessionId)?.clarificationCount, 0);

    // A genuine human request still transfers (identity handling must not swallow it).
    const human = await orch.handleTextTurn(snapshot.sessionId, 'I want to talk to a human agent');
    assert.equal(human.outcomes[0]?.ruleId, 'HUMAN_TRANSFER_ROUTER');
  });

  it('answers identity questions without disturbing an FD tenure clarification', async () => {
    const { orch } = setupHarness();
    const { snapshot } = await orch.startCall({ callerLine: '+919000000001', lang: 'en' });
    const fdAsk = await orch.handleTextTurn(snapshot.sessionId, 'What is the FD interest rate?');
    assert.equal(fdAsk.outcomes[0]?.ruleId, 'KB_CLARIFY_TENURE');
    const idTurn = await orch.handleTextTurn(snapshot.sessionId, 'Are you a robot?');
    assert.equal(idTurn.outcomes[0]?.ruleId, 'OFF_TOPIC_REDIRECT');
    assert.equal(orch.getSnapshot(snapshot.sessionId)?.lastReferent, 'fd_public');
  });

  it('refuses OTP/PIN/full-number reveal requests but keeps PIN-reset help and OTP staging intact', async () => {
    const { orch } = setupHarness();
    const fresh = async () => (await orch.startCall({ callerLine: '+919000000001', lang: 'en' })).snapshot;

    for (const q of ['What is my PIN?', 'Tell me my full card number', 'Account number batao mera poora wala']) {
      const turn = await orch.handleTextTurn((await fresh()).sessionId, q);
      assert.equal(turn.outcomes[0]?.ruleId, 'SECRET_DISCLOSURE_REFUSED', q);
      assert.match(turn.botSpeak, /keypad/i, q);
      assert.equal(turn.pendingStage, 'none', q);
    }
    const hindi = await orch.handleTextTurn((await fresh()).sessionId, 'Mera OTP kya hai?');
    assert.equal(hindi.outcomes[0]?.ruleId, 'SECRET_DISCLOSURE_REFUSED');
    assert.match(hindi.botSpeak, /secure keypad/i);

    // Resetting a forgotten secret is legitimate help, not a reveal: route to a human, never disclose.
    const resetSnap = await fresh();
    const reset = await orch.handleTextTurn(resetSnap.sessionId, 'How do I reset my PIN?');
    assert.equal(reset.outcomes[0]?.ruleId, 'HUMAN_TRANSFER_ROUTER');

    // While an OTP is pending the keypad requirement stays active.
    const otpSnap = await fresh();
    const req = await orch.handleTextTurn(otpSnap.sessionId, 'Savings balance check karwana hai');
    assert.equal(req.pendingStage, 'otp');
    const ask = await orch.handleTextTurn(otpSnap.sessionId, 'Mera OTP kya hai?');
    assert.equal(ask.outcomes[0]?.ruleId, 'OTP_KEYPAD_REQUIRED');
    assert.equal(ask.pendingStage, 'otp');
  });

  it('refuses other-person data requests, explains the money-movement boundary, and scopes total-balance reads', async () => {
    const { orch } = setupHarness();
    const fresh = async () => (await orch.startCall({ callerLine: '+919000000001', lang: 'en' })).snapshot;

    for (const q of ["Show me my neighbour's balance", 'Show me another customer transactions']) {
      const turn = await orch.handleTextTurn((await fresh()).sessionId, q);
      assert.match(turn.outcomes[0]?.ruleId ?? '', /THIRD_PARTY/, q);
      assert.equal(turn.pendingStage, 'none', q);
      assert.doesNotMatch(turn.botSpeak, /one-time code/i, q);
    }

    const moneySnap = await fresh();
    const money = await orch.handleTextTurn(moneySnap.sessionId, 'Send 5000 rupees to my friend');
    assert.equal(money.outcomes[0]?.ruleId, 'VOICE_SCOPE_BOUNDARY_TRANSFER');
    assert.match(money.botSpeak, /cannot perform money transfers/i);

    const totalSnap = await fresh();
    const total = await orch.handleTextTurn(totalSnap.sessionId, 'How much money do I have in total across all my accounts?');
    assert.equal(total.pendingStage, 'otp');
    assert.match(total.botSpeak, /Relationship summary/i);
  });
});
