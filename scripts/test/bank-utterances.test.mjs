import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SYNTHETIC_CUSTOMERS } from '@aureka/bank';
import { cardCommand, endingCommand, seedCard, unavailablePhoneCommand } from '../../tests/fixtures/bankUtterances.ts';

test('Transport utterance templates derive selectors from the simulated directory, not copied evaluation suffix phrases', () => {
  const cards = SYNTHETIC_CUSTOMERS.flatMap((customer) => customer.cards.map((card) => ({ customer, card })));
  let seed = 0x74aa913c;
  for (let index = 0; index < 48; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const { customer, card } = cards[seed % cards.length];
    const prefix = `Fixture operation ${index}`;
    assert.equal(seedCard(customer.key, card.kind).last4, card.last4);
    assert.equal(cardCommand(prefix, customer.key, card.kind), [prefix, 'on card', card.last4, card.kind].join(' '));
    assert.equal(endingCommand(prefix, { customer: customer.key, kind: card.kind }), [prefix, card.kind, 'card ending', card.last4].join(' '));
    if (card.kind === 'debit') assert.ok(unavailablePhoneCommand(customer.key).includes(card.last4));
  }
  assert.throws(() => seedCard('not-a-customer'));
  const entries = JSON.parse(fs.readFileSync('scripts/leakage-allowlist.json'));
  assert.ok(entries.length < 10);
  for (const entry of entries) assert.ok(entry.reason.length >= 30);
});
