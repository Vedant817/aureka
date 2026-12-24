import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryMockBank, PgMockBank, SYNTHETIC_CUSTOMERS, SqliteMockBank } from '../src/index.ts';
import type { BankCardReq, BankReadReq } from '../src/types.ts';

interface ParityBank {
  getProvenance?(): { customerCount: number };
  listCustomers?(): typeof SYNTHETIC_CUSTOMERS;
  card(req: BankCardReq): Promise<unknown>;
  read(req: BankReadReq): Promise<unknown>;
  status(idemKey: string): Promise<unknown>;
  resetDemoState?(): void | Promise<void>;
  close?(): void | Promise<void>;
}

async function runBankParitySuite(makeBank: () => Promise<ParityBank> | ParityBank): Promise<void> {
  const bank = await makeBank();
  try {
    const customers = bank.listCustomers ? bank.listCustomers() : SYNTHETIC_CUSTOMERS;
    if (bank.getProvenance) assert.ok(bank.getProvenance().customerCount >= 4);
    assert.ok(customers.length >= 4);

    const cA = customers.find((c) => c.id === 'C001')!;
    const cB = customers.find((c) => c.id === 'C002')!;
    const cMulti = customers.find((c) => c.id === 'C004')!;
    assert.ok(cA && cB && cMulti);

    // Multi-savings ambiguity matches across backends.
    const multi = (await bank.read({
      idemKey: 'PAR-MULTI',
      op: 'read_balance',
      customerId: cMulti.id,
      account: 'savings',
    })) as { status: string; data: { ambiguous: boolean; accounts: unknown[] } };
    assert.equal(multi.status, 'COMMITTED');
    assert.equal(multi.data.ambiguous, true);
    assert.equal(multi.data.accounts.length, 2);

    // Credit card read with wrong last4 returns NO_SUCH_CARD across backends.
    const badCc = (await bank.read({
      idemKey: 'PAR-BAD-CC',
      op: 'read_credit_card',
      customerId: cA.id,
      account: 'credit_card',
      cardLast4: '0000',
    })) as { status: string; code?: string };
    assert.equal(badCc.status, 'REJECTED');
    assert.equal(badCc.code, 'NO_SUCH_CARD');

    // Ownership check, idempotency conflict, replay, and terminal PERM_BLOCKED.
    const cardId = cA.cards[0].id;
    const foreign = (await bank.card({
      idemKey: 'PAR-FOREIGN',
      op: 'block_temp',
      cardId,
      customerId: cB.id,
    })) as { status: string; code?: string };
    assert.equal(foreign.status, 'REJECTED');
    assert.equal(foreign.code, 'FOREIGN_CARD');

    const first = (await bank.card({
      idemKey: 'PAR-BLOCK',
      op: 'block_perm',
      cardId,
      customerId: cA.id,
    })) as { status: string; ref: string };
    assert.equal(first.status, 'COMMITTED');
    assert.match(first.ref, /^BNK-[0-9A-F]{10}$/);

    const replay = (await bank.card({
      idemKey: 'PAR-BLOCK',
      op: 'block_perm',
      cardId,
      customerId: cA.id,
    })) as { status: string; ref: string };
    assert.equal(replay.status, 'ALREADY_APPLIED');
    assert.equal(replay.ref, first.ref);

    const conflict = (await bank.card({
      idemKey: 'PAR-BLOCK',
      op: 'unblock',
      cardId,
      customerId: cA.id,
    })) as { status: string; code?: string };
    assert.equal(conflict.status, 'REJECTED');
    assert.equal(conflict.code, 'IDEM_KEY_CONFLICT');

    const unblock = (await bank.card({
      idemKey: 'PAR-UNBLOCK',
      op: 'unblock',
      cardId,
      customerId: cA.id,
    })) as { status: string; code?: string };
    assert.equal(unblock.status, 'REJECTED');
    assert.equal(unblock.code, 'CARD_PERMANENTLY_BLOCKED');

    const st = (await bank.status('PAR-BLOCK')) as { status: string; ref: string };
    assert.equal(st.status, 'ALREADY_APPLIED');
    assert.equal(st.ref, first.ref);

    if (bank.resetDemoState) {
      await bank.resetDemoState();
      const afterReset = (await bank.status('PAR-BLOCK')) as { status: string };
      assert.equal(afterReset.status, 'NOT_FOUND');
    }
  } finally {
    await bank.close?.();
  }
}

test('bank parity contract: MemoryMockBank', async () => {
  await runBankParitySuite(() => new MemoryMockBank(SYNTHETIC_CUSTOMERS));
});

test('bank parity contract: SqliteMockBank', async () => {
  await runBankParitySuite(() => new SqliteMockBank(':memory:'));
});

test('bank parity contract: PgMockBank (env-gated: AUREKA_TEST_PG_URL)', { skip: !process.env.AUREKA_TEST_PG_URL }, async () => {
  await runBankParitySuite(async () => new PgMockBank(process.env.AUREKA_TEST_PG_URL as string).init());
});
