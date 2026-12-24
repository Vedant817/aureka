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
});
