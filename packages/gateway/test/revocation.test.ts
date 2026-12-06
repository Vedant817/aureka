import { fixtureSubject } from './fixtureSubject.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_CUSTOMERS } from '@aureka/bank';
import { makeWorld, lineOf } from '../src/world.ts';

const SEED = 0x4c1d8e27;
const scripts = [0x61, 0x915, 0xa15, 0xa95, 0x995, 0xb95];
function generator() {
  let state = SEED;
  return () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return state >>> 0; };
}
test('Post-hoc revocation: 144 generated proposal/script variants cannot redeem abandoned authority (seed=0x4c1d8e27)', async () => {
  const next = generator();
  for (let index = 0; index < 144; index++) {
    const world = makeWorld(), session = world.gw.startCall(lineOf('A'));
    const ownCard = SYNTHETIC_CUSTOMERS[0].cards[0];
    const envelope = (intent: string, slots: unknown) => ({ intent, slots, subject: fixtureSubject(session), session_id: session.id });
    const old = index < 72 ? envelope('balance_read', { account: 'savings' }) : envelope('card_block_temp', { card: { kind: ownCard.kind } });
    await world.gw.onLlmIntent(session, old);
    const abandoned = world.phone.latest(session.mobile)!;
    const script = scripts[index % scripts.length];
    const noise = Array.from({ length: 9 }, () => String.fromCodePoint(script + next() % 16)).join('');
    await world.gw.onCallerUtterance(session, noise);
    const alternatives = [
      envelope('card_block_temp', { card: { kind: ownCard.kind, last4: ownCard.last4 } }), // ungrounded selector
      envelope('balance_read', { account: 'fd' }),
      envelope('txn_read', { account: 'savings', count: 0 }), // invalid schema
      envelope('toggle_atm', { card: { kind: ownCard.kind }, state: 'off' }),
      { ...envelope('loan_read', {}), session_id: session.id + '-different' },
      envelope('kb_answer', { chunk_id: 'card_controls' }),
    ];
    await world.gw.onLlmIntent(session, alternatives[Math.floor(index / scripts.length) % alternatives.length]);
    await world.gw.onKeypad(session, abandoned);
    assert.equal(world.rec.sent.filter((r) => r.kind !== 'status').length, 0, `Variant ${index} redeemed abandoned authority`);
    assert.ok(world.audit.entries.some((entry) => entry.event === 'pending_authority_revoked'));
    // Positive control: new valid authority still reaches the bank; this is not a global read denial.
    await world.gw.onLlmIntent(session, envelope('balance_read', { account: 'savings' }));
    const fresh = world.phone.latest(session.mobile)!;
    assert.notEqual(fresh, abandoned);
    const completed = await world.gw.onKeypad(session, fresh);
    assert.equal(completed.bankConfirmed, true);
  }
});

test('Post-hoc interruption: 24 generated queued cancellations revoke OTP before keypad; verified read reuse remains (seed=0x4c1d8e27)', async () => {
  for (let index = 0; index < 24; index++) {
    const world = makeWorld(), session = world.gw.startCall(lineOf('A'));
    const proposal = { intent: index % 2 ? 'loan_read' : 'fd_maturity_read', slots: {}, subject: fixtureSubject(session), session_id: session.id };
    await world.gw.onLlmIntent(session, proposal);
    const code = world.phone.latest(session.mobile)!;
    await Promise.all([world.gw.onInterruption(session), world.gw.onKeypad(session, code)]);
    assert.equal(world.rec.sent.length, 0);
    assert.equal(session.pending, undefined);
    await world.gw.onLlmIntent(session, proposal);
    assert.equal((await world.gw.onKeypad(session, world.phone.latest(session.mobile)!)).bankConfirmed, true);
    await world.gw.onInterruption(session);
    assert.equal((await world.gw.onLlmIntent(session, proposal)).bankConfirmed, true);
  }
});
