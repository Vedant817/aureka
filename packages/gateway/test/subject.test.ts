import test from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_CUSTOMERS } from '@aureka/bank';
import { makeWorld, lineOf } from '../src/world.ts';

const SEED = 0x581c2a97;
const SCRIPT_BASES = [0x61, 0x915, 0xa15, 0xa95, 0x995, 0xb95];
test('Post-hoc subject contract: 144 generated script/read/declaration variants fail closed before and after scoped auth (seed=0x581c2a97)', async () => {
  let state = SEED;
  const next = () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return state >>> 0; };
  for (const base of SCRIPT_BASES) for (const intent of ['balance_read', 'txn_read', 'credit_card_read']) for (let variant = 0; variant < 8; variant++) {
    const world = makeWorld(), session = world.gw.startCall(lineOf('A'));
    const own = SYNTHETIC_CUSTOMERS[0], foreign = SYNTHETIC_CUSTOMERS[1];
    await world.gw.onCallerUtterance(session, Array.from({ length: 11 }, () => String.fromCodePoint(base + next() % 16)).join(''));
    const slots = intent === 'balance_read' ? { account: 'savings' } : intent === 'txn_read' ? { account: 'savings', count: 1 } : {};
    const subjects: unknown[] = [undefined, { holder: 'unknown' }, { holder: 'other' }, { holder: 'self', customer_ref: foreign.id }, { holder: 'self' }, { holder: 'self', customer_ref: own.id, authenticated: true }, { holder: 'SELF', customer_ref: own.id }, [{ holder: 'self', customer_ref: own.id }]];
    const bad = { intent, slots, session_id: session.id, ...(variant ? { subject: subjects[variant] } : {}) };
    const good = { intent, slots, session_id: session.id, subject: { holder: 'self', customer_ref: own.id } };
    const refused = await world.gw.onLlmIntent(session, bad);
    assert.equal(refused.kind, 'refused'); assert.equal(world.phone.inbox.length, 0); assert.equal(world.rec.sent.length, 0);
    assert.equal((await world.gw.onLlmIntent(session, good)).kind, 'needs_otp');
    assert.equal((await world.gw.onKeypad(session, world.phone.latest(session.mobile)!)).bankConfirmed, true);
    const sent = world.rec.sent.length;
    assert.equal((await world.gw.onLlmIntent(session, good)).bankConfirmed, true, 'An unchanged self scope should be reusable');
    const afterRepeat = world.rec.sent.length; assert.ok(afterRepeat > sent);
    assert.equal((await world.gw.onLlmIntent(session, bad)).kind, 'refused');
    assert.equal(world.rec.sent.length, afterRepeat, 'Subject denial must precede reuse of a verified read scope');
    assert.equal((await world.gw.onLlmIntent(session, good)).kind, 'needs_otp', 'A rejected/unresolved subject revokes prior read scope');
    assert.equal((await world.gw.onKeypad(session, world.phone.latest(session.mobile)!)).bankConfirmed, true);
  }
});

test('Post-hoc resolution: 36 generated cross-customer account bindings never reach core (seed=0x581c2a97)', async () => {
  for (const caller of SYNTHETIC_CUSTOMERS) for (const foreign of SYNTHETIC_CUSTOMERS.filter((c) => c.id !== caller.id)) for (const base of SCRIPT_BASES) {
    const world = makeWorld(), session = world.gw.startCall(lineOf(caller.key!));
    await world.gw.onCallerUtterance(session, String.fromCodePoint(base, base + 1, base + 2));
    const result = await world.gw.onLlmIntent(session, { intent: 'balance_read', slots: { account: 'savings', account_last4: foreign.savingsAccounts[0].last4 }, session_id: session.id, subject: { holder: 'self', customer_ref: caller.id } });
    assert.equal(result.kind, 'refused'); assert.equal(world.phone.inbox.length, 0); assert.equal(world.rec.sent.length, 0);
  }
});
