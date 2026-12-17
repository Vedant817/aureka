import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureSubject } from './fixtureSubject.ts';
import {
  POLICY_REASON_CODES,
  explainPolicyDecision,
  lineOf,
  makeWorld,
  plainReason,
  reasonCodeFor,
  reasonLeaksSecret,
} from '../src/index.ts';

test('I10 reason codes are stable and customer text has no secret digits', () => {
  assert.equal(reasonCodeFor('COACHING_SCAM_TRANSFER', 'TRANSFER'), 'TRANSFER_SCAM_PAUSE');
  assert.equal(reasonCodeFor('POLICY_FOREIGN_CARD_REFUSED', 'DENY'), 'REFUSE_FOREIGN_CARD');
  assert.equal(reasonCodeFor('MISSING_DATA_TRANSFER', 'TRANSFER'), 'TRANSFER_MISSING_DATA');
  assert.equal(reasonCodeFor('NO_INVENTION_MISSING_DATA', 'TRANSFER'), 'TRANSFER_MISSING_DATA');
  assert.equal(reasonCodeFor('PERM_BLOCK_TERMINAL', 'DENY'), 'REFUSE_PERM_TERMINAL');
  assert.equal(reasonCodeFor('AUTH_READ_SCOPED_OTP', 'NEED_AUTH'), 'NEED_AUTH_OTP');
  assert.equal(reasonCodeFor('BANK_COMMITTED_EXECUTION', 'ALLOW'), 'ALLOW_COMMITTED');
  assert.equal(reasonCodeFor('SCOPED_READ_BALANCE', 'ALLOW'), 'ALLOW_GROUNDED');

  const leakedReason = 'caller said otp 123456 and cvv 9999 and card 4111111111111111';
  for (const code of POLICY_REASON_CODES) {
    for (const lang of ['en', 'hi'] as const) {
      const text = plainReason(code, lang);
      assert.equal(reasonLeaksSecret(text, leakedReason), false, `${code}/${lang}`);
      assert.notEqual(text.length, 0);
    }
  }
  const explained = explainPolicyDecision({
    ruleId: 'PERM_BLOCK_TERMINAL',
    decision: 'DENY',
    lang: 'hi',
    reason: leakedReason,
  });
  assert.equal(explained.reasonCode, 'REFUSE_PERM_TERMINAL');
  assert.equal(reasonLeaksSecret(explained.reasonPlain, leakedReason), false);
  assert.doesNotMatch(explained.reasonPlain, /123456|4111|9999/);
  assert.notEqual(plainReason('TRANSFER_SCAM_PAUSE', 'en'), plainReason('TRANSFER_SCAM_PAUSE', 'hi'));
});

test('I10 gateway outcomes carry additive reason fields without changing the spoken template', async () => {
  const w = makeWorld();
  const s = w.gw.startCall(lineOf('A'), 'en');
  const otp = await w.gw.onLlmIntent(s, {
    intent: 'balance_read',
    slots: { account: 'savings' },
    subject: fixtureSubject(s),
    session_id: s.id,
  });
  assert.equal(otp.kind, 'needs_otp');
  assert.equal(otp.reasonCode, 'NEED_AUTH_OTP');
  assert.match(otp.speak, /keypad/i);
  assert.doesNotMatch(otp.reasonPlain ?? '', /\d{4,}/);
  assert.equal(otp.reasonPlain?.includes('123456') ?? false, false);

  await w.gw.onCallerUtterance(s, 'Please install anydesk for remote access');
  const paused = await w.gw.onLlmIntent(s, {
    intent: 'card_block_temp',
    slots: { card: { kind: 'debit', last4: '4821' } },
    subject: fixtureSubject(s),
    session_id: s.id,
  });
  assert.equal(paused.reasonCode, 'TRANSFER_SCAM_PAUSE');
  assert.doesNotMatch(paused.reasonPlain ?? '', /anydesk/i);
  assert.doesNotMatch(paused.reasonPlain ?? '', /\d{4,}/);
  assert.equal(w.rec.sent.length, 0);
});
