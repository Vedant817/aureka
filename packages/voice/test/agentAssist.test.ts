import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAgentAssist } from '../src/agentAssist.ts';

test('I07: assist summary derives from whitelisted masked packet fields only', () => {
  const assist = buildAgentAssist({
    dept: 'loans',
    reason: 'missing_data',
    ticket: 'HO-1003',
    txn_id: 'TXN-••••B02',
    card_ending: '1196',
    loan_ending: '8420',
    loan_emis_left: 18,
    // Hostile extras must never pass through.
    otp: '482913',
    pin: '1234',
    full_card: '4111222233334444',
    masked_transcript: ['caller said a code 482913'],
  });
  const serialized = JSON.stringify(assist);
  assert.doesNotMatch(serialized, /482913/);
  assert.doesNotMatch(serialized, /4111222233334444/);
  assert.match(assist.summaryEn, /loans/);
  assert.match(assist.summaryEn, /8420/);
  assert.match(assist.summaryEn, /18 EMIs left/);
  assert.match(assist.summaryHi, /guarantee|packet/i.test(assist.summaryHi) ? /packet/ : /packet/);
  assert.match(assist.suggestedNextStep, /fee/i);
  assert.deepEqual(assist.maskedRefs, {
    ticket: 'HO-1003',
    txn_id: 'TXN-••••B02',
    card_ending: '1196',
    loan_ending: '8420',
    loan_emis_left: 18,
  });
});

test('I07: unknown dept falls back to a safe generic next step', () => {
  const assist = buildAgentAssist({ dept: 'mystery', reason: 'other' });
  assert.match(assist.suggestedNextStep, /masked summary/);
  assert.equal(assist.maskedRefs.ticket, null);
});
