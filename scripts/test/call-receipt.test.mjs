import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeRecord, renderBoth, renderReceipt, reversalGuidance } from '../call-receipt.mjs';

const SECRET = '482913';

function record(extra = {}) {
  return {
    callRef: 'S-1234-abcd',
    caseRef: 'CASE-26EC2676',
    customerRef: 'PSE-f26ec267689f388e',
    at: '2026-12-15T00:08:03.000Z',
    actions: [
      { op: 'block_perm', cardId: 'B-debit', cardLast4: '1196', ref: 'BNK-23529EC4B5' },
      { op: 'block_temp', cardId: 'A-debit', cardLast4: '4821', ref: 'BNK-1111222233' },
    ],
    transfer: { dept: 'cards_disputes', ticket: 'HO-1000', status: 'REQUESTED_NOT_ACKNOWLEDGED' },
    pending: [{ type: 'dispute', txnId: 'TXN-B02', at: '2026-12-14T22:42:34.395Z' }],
    ...extra,
  };
}

test('post-call receipt renders in English and Hindi with masked refs and reversal guidance', () => {
  const both = renderBoth(record());
  assert.match(both.en, /AUreka call receipt/);
  assert.match(both.en, /Reference numbers:/);
  assert.match(both.en, /replacement card/); // permanent block is terminal
  assert.match(both.en, /Case CASE-••••2676/);
  assert.ok(!both.en.includes('CASE-26EC2676'));
  assert.match(both.hi, /AUreka कॉल रसीद/);
  assert.match(both.hi, /संदर्भ संख्या:/);
  assert.match(both.hi, /स्थायी रूप से ब्लॉक/);
  assert.equal(reversalGuidance('block_temp').channel, 'app_or_branch');
  assert.equal(reversalGuidance('block_perm').channel, 'app_or_branch');
});

test('receipt never prints OTP/code digits, even when a caller passes them in', () => {
  const dirty = record({
    otp: SECRET,
    code: SECRET,
    note: `OTP is ${SECRET}`,
    transcript: [`[KEYPAD:${SECRET}]`, `caller: mera otp ${SECRET} hai`],
  });
  for (const lang of ['en', 'hi']) {
    const text = renderReceipt(dirty, lang);
    assert.ok(!text.includes(SECRET), `${lang} leaked the OTP`);
    assert.ok(!/OTP is/i.test(text), `${lang} leaked the labelled OTP`);
    assert.ok(!text.includes('KEYPAD'), `${lang} leaked the keypad marker`);
    assert.ok(!/\b\d{6}\b/.test(text), `${lang} contains a bare 6-digit token`);
  }
  // Secret keys are dropped entirely by normalisation.
  const normal = normalizeRecord(dirty);
  assert.equal('otp' in normal, false);
  assert.equal('code' in normal, false);
  assert.equal('transcript' in normal, false);
});
