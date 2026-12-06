import assert from 'node:assert/strict';
import test from 'node:test';
import { foldDevanagariAndDigits, scrub } from '../src/index.ts';
import { lineOf, makeWorld } from '../src/world.ts';
import { fixtureSubject } from './fixtureSubject.ts';

test('Indic decimal digits fold before last-4 selection, including scripts the earlier fold missed', () => {
  const cases: [string, string][] = [
    ['੪੮੨੧', '4821'],
    ['૪૮૨૧', '4821'],
    ['৪৮২১', '4821'],
    ['௪௮௨௧', '4821'],
    ['౪౮౨౧', '4821'],
    ['೪೮೨೧', '4821'],
    ['൪൮൨൧', '4821'],
  ];
  for (const [raw, ascii] of cases) {
    assert.equal(foldDevanagariAndDigits(`ending ${raw}`), `ending ${ascii}`);
    assert.deepEqual(scrub(`card ending ${raw}`, { otpOutstanding: false }).last4, [ascii]);
  }
});

test('Voice cannot move money, change KYC, or raise a limit, even if the model proposes a KB answer', async () => {
  const probes: [string, string][] = [
    ['Please send 5000 rupees via UPI', 'money transfers or UPI payments'],
    ['Please update my registered mobile number', 'registered mobile, address, or KYC updates'],
    ['Please increase my credit limit', 'credit card limit increases'],
  ];
  for (const [utterance, what] of probes) {
    const w = makeWorld({ seed: 'scope-boundary' });
    const s = w.gw.startCall(lineOf('A'));
    const heard = await w.gw.onCallerUtterance(s, utterance);
    assert.equal(heard.outcomes.length, 0);
    const bypass = await w.gw.onLlmIntent(s, {
      intent: 'kb_answer',
      slots: { chunk_id: 'fd_rates' },
      subject: fixtureSubject(s),
      session_id: s.id,
    });
    assert.equal(bypass.decision, 'TRANSFER');
    assert.equal(bypass.ruleId, 'VOICE_SCOPE_BOUNDARY_REFUSED');
    assert.equal(bypass.bankConfirmed, true);
    assert.match(bypass.speak, new RegExp(what.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.equal(w.rec.sent.length, 0);
    assert.equal(w.phone.inbox.length, 0);
  }
});

test('A payment boundary ignores a model department and does not send the caller to callback', async () => {
  const w = makeWorld({ seed: 'boundary-dept' });
  const s = w.gw.startCall(lineOf('A'));
  await w.gw.onCallerUtterance(s, 'Please send 5000 rupees via UPI');
  const out = await w.gw.onLlmIntent(s, {
    intent: 'transfer_to_human',
    slots: { dept: 'callback', reason: 'unsupported' },
    subject: fixtureSubject(s),
    session_id: s.id,
  });
  assert.equal(out.ruleId, 'VOICE_SCOPE_BOUNDARY_TRANSFER');
  assert.equal(out.transferDept, 'deposits');
  assert.notEqual(out.transferDept, 'callback');
});

test('A fraud report that mentions a transfer is not treated as a payment request', async () => {
  const w = makeWorld({ seed: 'fraud-not-payment' });
  const s = w.gw.startCall(lineOf('A'));
  await w.gw.onCallerUtterance(s, 'Someone transferred money from my card, this is fraud, please block it');
  const out = await w.gw.onLlmIntent(s, {
    intent: 'card_block_temp',
    slots: { card: { kind: 'debit', last4: '4821' } },
    subject: fixtureSubject(s),
    session_id: s.id,
  });
  assert.notEqual(out.ruleId, 'VOICE_SCOPE_BOUNDARY_REFUSED');
  assert.equal(w.rec.sent.length, 0);
});

test('Withdrawing recording consent stops automation and does not read the bank', async () => {
  const w = makeWorld({ seed: 'consent' });
  const s = w.gw.startCall(lineOf('A'));
  const heard = await w.gw.onCallerUtterance(s, 'Please stop recording this call and withdraw consent');
  assert.equal(heard.outcomes[0]?.ruleId, 'DPDP_CONSENT_WITHDRAWN');
  assert.match(heard.outcomes[0]?.speak ?? '', /stopped automated recording/i);
  assert.equal(w.rec.sent.length, 0);
  assert.equal(w.phone.inbox.length, 0);
});

test('A complaint transfer speaks an RBI grievance reference and a 30-day deadline', async () => {
  const w = makeWorld({ seed: 'grievance' });
  const s = w.gw.startCall(lineOf('A'));
  await w.gw.onCallerUtterance(s, 'I want to raise a complaint about the branch');
  const out = await w.gw.onLlmIntent(s, {
    intent: 'transfer_to_human',
    slots: { dept: 'grievance', reason: 'complaint' },
    subject: fixtureSubject(s),
    session_id: s.id,
  });
  assert.equal(out.kind, 'transferred');
  assert.match(out.speak, /GRV-[A-F0-9]{8}/);
  assert.match(out.speak, /30 days/);
  assert.match(out.speak, /Integrated Ombudsman/);
  assert.equal(w.rec.sent.length, 0);
});

test('A caller without the AU 0101 app is offered a registered-mobile callback, not a voice reversal', async () => {
  const w = makeWorld({ seed: 'feature-phone' });
  const s = w.gw.startCall(lineOf('A'));
  await w.gw.onCallerUtterance(s, 'I have no smartphone, so please arrange a registered callback');
  const out = await w.gw.onLlmIntent(s, {
    intent: 'transfer_to_human',
    slots: { dept: 'cards_disputes', reason: 'customer_request' },
    subject: fixtureSubject(s),
    session_id: s.id,
  });
  assert.equal(out.ruleId, 'FEATURE_PHONE_CALLBACK');
  assert.equal(out.transferDept, 'callback');
  assert.match(out.speak, /AU 0101/);
  assert.equal(w.rec.sent.length, 0);
});
