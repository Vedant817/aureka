import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { FineractBankAdapter, SqliteMockBank } from '../src/index.ts';
import type { BankReadReq } from '../src/types.ts';

function loanPeriods() {
  const periods = [];
  let year = 2025;
  let month = 12;
  for (let p = 1; p <= 36; p += 1) {
    month += 1;
    if (month > 12) { month = 1; year += 1; }
    const complete = p <= 12;
    periods.push({
      period: p,
      dueDate: [year, month, 7],
      totalDueForPeriod: 8500.08,
      totalPaidForPeriod: complete ? 8500.08 : 0,
      complete,
      ...(complete ? { obligationsMetOnDate: [year, month, 7] } : {}),
    });
  }
  return periods;
}

function fixtureFetch(url: string): Promise<Response> {
  const u = String(url);
  const json = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  if (u.includes('externalId=C999')) return json({ error: 'down' }, 500);
  if (u.includes('externalId=C001')) return json({ pageItems: [{ id: 1 }] });
  if (u.includes('externalId=C002')) return json({ pageItems: [{ id: 2 }] });
  if (u.includes('externalId=UNKNOWN')) return json({ pageItems: [] });
  if (u.includes('/clients/1/accounts')) {
    return json({
      savingsAccounts: [
        { id: 11, accountNo: '000000451', productName: 'Value', depositType: { id: 100 } },
        { id: 12, accountNo: '000000777', productName: 'Fixed Deposit', depositType: { id: 200 } },
      ],
    });
  }
  if (u.includes('/clients/2/accounts')) {
    return json({
      savingsAccounts: [
        { id: 31, accountNo: 'ACC0001', productName: 'BSBDA', depositType: { id: 100 } },
        { id: 32, accountNo: 'ACC0002', productName: 'Platinum', depositType: { id: 100 } },
      ],
    });
  }
  if (u.includes('/savingsaccounts/11?associations=transactions')) {
    return json({
      accountNo: '000000451',
      transactions: [
        { id: 1, date: [2026, 12, 1], amount: 1000, note: 'UPI-GROCERY', transactionType: { value: 'Deposit', entryType: 'CR' } },
        { id: 2, date: [2026, 12, 2], amount: 200, note: 'ATM-WDL', transactionType: { value: 'Withdrawal', entryType: 'DR' } },
        { id: 3, date: [2026, 12, 3], amount: 52000, note: 'SALARY', transactionType: { value: 'Deposit', entryType: 'CR' } },
      ],
    });
  }
  if (u.includes('/savingsaccounts/11')) {
    return json({ accountNo: '000000451', savingsProductName: 'Value', summary: { accountBalance: 48250 } });
  }
  if (u.includes('/savingsaccounts/31')) return json({ accountNo: 'ACC0001', savingsProductName: 'BSBDA', summary: { accountBalance: 1000 }, transactions: [] });
  if (u.includes('/savingsaccounts/32')) return json({ accountNo: 'ACC0002', savingsProductName: 'Platinum', summary: { accountBalance: 2000 }, transactions: [] });
  if (u.includes('/fixeddepositaccounts/12')) {
    return json({ accountNo: '000000777', depositAmount: 200000, nominalAnnualInterestRate: 7.25, maturityDate: [2027, 3, 15] });
  }
  if (u.includes('/loans?clientId=1')) return json({ pageItems: [{ id: 21 }] });
  if (u.includes('/loans?clientId=2')) return json({ pageItems: [] });
  if (u.includes('/loans/21')) {
    return json({
      accountNo: '000006104',
      summary: { principalOutstanding: 180000 },
      repaymentSchedule: { periods: loanPeriods() },
    });
  }
  return json({ message: `unmocked ${u}` }, 404);
}

function makeAdapter(): { adapter: FineractBankAdapter; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-fineract-test-'));
  const overlay = new SqliteMockBank(path.join(dir, 'overlay.db'));
  const adapter = new FineractBankAdapter({
    overlay,
    baseUrl: 'https://fineract.example/api/v1',
    username: 'test-user',
    password: 'test-password-value',
    fetchFn: fixtureFetch as typeof fetch,
  });
  return { adapter, dir };
}

const read = (adapter: FineractBankAdapter, partial: Partial<BankReadReq>): Promise<any> =>
  adapter.read({
    idemKey: 'test-' + Math.random(),
    op: 'read_balance',
    customerId: 'C001',
    account: 'savings',
    ...partial,
  } as BankReadReq);

test('fineract adapter: savings balance, ALL and ambiguous mirror the mock read shape', async () => {
  const { adapter, dir } = makeAdapter();
  try {
    const single = await read(adapter, {});
    assert.equal(single.status, 'COMMITTED');
    assert.deepEqual(single.data, { account: 'savings', accountType: 'Value', last4: '0451', amount: 48250 });

    const missing = await read(adapter, { accountLast4: '9999' });
    assert.equal(missing.status, 'REJECTED');
    assert.equal(missing.code, 'NO_SUCH_ACCOUNT');

    const ambiguous = await read(adapter, { customerId: 'C002' });
    assert.equal(ambiguous.data.ambiguous, true);
    assert.equal(ambiguous.data.accounts.length, 2);

    const all = await read(adapter, { customerId: 'C002', accountLast4: 'ALL' });
    assert.equal(all.data.multiAccount, true);
    assert.equal(all.data.amount, 3000);
  } finally {
    adapter.overlay.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('fineract adapter: FD and loan reads map Fineract fields into mock shapes', async () => {
  const { adapter, dir } = makeAdapter();
  try {
    const fd = await read(adapter, { op: 'read_fd', account: 'fd' });
    assert.equal(fd.status, 'COMMITTED');
    assert.deepEqual(fd.data, { account: 'fd', amount: 200000, maturity: '15 Mar 2027', ratePct: 7.25 });

    const loan = await read(adapter, { op: 'read_loan', account: 'loan' });
    assert.equal(loan.status, 'COMMITTED');
    assert.equal(loan.data.amount, 180000);
    assert.equal(loan.data.last4, '6104');
    assert.equal(loan.data.paid, 12);
    assert.equal(loan.data.left, 24);
    assert.equal(loan.data.emi, 8500.08);
    assert.equal(loan.data.due, '7 Jan 2027');
  } finally {
    adapter.overlay.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('fineract adapter: transactions filter and slice like the mock bank', async () => {
  const { adapter, dir } = makeAdapter();
  try {
    const all = await read(adapter, { op: 'read_txns', account: 'savings', count: 5 });
    assert.equal(all.data.matchedCount, 3);
    assert.equal(all.data.matchedTotalAmount, 53200);
    assert.equal(all.data.txns[0].desc, 'UPI-GROCERY');
    assert.equal(all.data.txns[0].dir, 'CR');
    assert.equal(all.data.txns[1].dir, 'DR');
    assert.equal(all.data.txns[2].date, '2026-12-03');

    const debits = await read(adapter, { op: 'read_txns', account: 'savings', dir: 'DR', count: 5 });
    assert.equal(debits.data.matchedCount, 1);
    assert.equal(debits.data.txns[0].desc, 'ATM-WDL');

    const keyword = await read(adapter, { op: 'read_txns', account: 'savings', keyword: 'salary', count: 5 });
    assert.equal(keyword.data.matchedCount, 1);
    assert.equal(keyword.data.filtered, true);
  } finally {
    adapter.overlay.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('fineract adapter: relationship summary merges Fineract money with overlay cards', async () => {
  const { adapter, dir } = makeAdapter();
  try {
    const rel = await read(adapter, { op: 'read_relationship_summary', account: 'relationship' });
    assert.equal(rel.status, 'COMMITTED');
    assert.equal(rel.data.totalDeposits, 48250 + 200000);
    assert.equal(rel.data.fd.balance, 200000);
    assert.equal(rel.data.loan.balance, 180000);
    assert.equal(rel.data.dormantHint, false);
    const cc = rel.data.cards.find((c: any) => c.kind === 'credit');
    assert.ok(cc, 'credit card comes from the overlay');
    assert.equal(rel.data.totalLiabilities, 180000 + (cc.outstanding ?? 0));
  } finally {
    adapter.overlay.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('fineract adapter: unknown customer and Fineract outage are honest rejections', async () => {
  const { adapter, dir } = makeAdapter();
  try {
    const unknown = await read(adapter, { customerId: 'UNKNOWN' });
    assert.equal(unknown.status, 'REJECTED');
    assert.equal(unknown.code, 'NO_SUCH_CUSTOMER');

    const down = await read(adapter, { customerId: 'C999' });
    assert.equal(down.status, 'REJECTED');
    assert.equal(down.code, 'FINERACT_UNAVAILABLE');
  } finally {
    adapter.overlay.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('fineract adapter: card ops delegate to the overlay with terminal-state rules', async () => {
  const { adapter, dir } = makeAdapter();
  try {
    const blocked = (await adapter.card({ idemKey: 'card-test-1', op: 'block_perm', cardId: 'A-debit', customerId: 'C001' })) as { status?: string; code?: string };
    assert.equal(blocked.status, 'COMMITTED');
    const unblock = (await adapter.card({ idemKey: 'card-test-2', op: 'unblock', cardId: 'A-debit', customerId: 'C001' })) as { status?: string; code?: string };
    assert.equal(unblock.status, 'REJECTED');
    assert.equal(unblock.code, 'CARD_PERMANENTLY_BLOCKED');
    assert.match(adapter.getProvenance().sourcePath, /Fineract/);
    assert.equal(adapter.getProvenance().label, 'SIMULATED');
  } finally {
    adapter.overlay.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('fineract adapter: request timeout surfaces as FINERACT_UNAVAILABLE', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-fineract-test-'));
  const overlay = new SqliteMockBank(path.join(dir, 'overlay.db'));
  const hangingFetch = ((_url: string, init?: { signal?: AbortSignal }) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    })) as typeof fetch;
  const adapter = new FineractBankAdapter({
    overlay,
    baseUrl: 'https://fineract.example/api/v1',
    username: 'test-user',
    password: 'test-password-value',
    fetchFn: hangingFetch,
    requestTimeoutMs: 25,
  });
  try {
    const t0 = Date.now();
    const res = await read(adapter, {});
    assert.equal(res.status, 'REJECTED');
    assert.equal(res.code, 'FINERACT_UNAVAILABLE');
    assert.ok(Date.now() - t0 < 1500, 'timeout must bound the call well under the gateway deadline');
  } finally {
    adapter.overlay.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('fineract adapter: circuit breaker fast-fails after repeated failures', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-fineract-test-'));
  const overlay = new SqliteMockBank(path.join(dir, 'overlay.db'));
  let fetchCalls = 0;
  const failingFetch = (async () => {
    fetchCalls += 1;
    return new Response('{}', { status: 500 });
  }) as typeof fetch;
  const adapter = new FineractBankAdapter({
    overlay,
    baseUrl: 'https://fineract.example/api/v1',
    username: 'test-user',
    password: 'test-password-value',
    fetchFn: failingFetch,
    breakerThreshold: 3,
    breakerCooldownMs: 60_000,
  });
  try {
    for (let i = 0; i < 3; i += 1) {
      const res = await read(adapter, {});
      assert.equal(res.code, 'FINERACT_UNAVAILABLE');
    }
    assert.equal(adapter.fineractHealth().breaker, 'open');
    const callsWhenOpen = fetchCalls;
    const blocked = await read(adapter, {});
    assert.equal(blocked.code, 'FINERACT_UNAVAILABLE');
    assert.equal(fetchCalls, callsWhenOpen, 'open breaker must not call Fineract');
  } finally {
    adapter.overlay.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('fineract adapter: caches stay bounded under many distinct customers', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-fineract-test-'));
  const overlay = new SqliteMockBank(path.join(dir, 'overlay.db'));
  const resolvingFetch = (async (url: string) => {
    const m = /externalId=([^&]+)/.exec(String(url));
    const id = m ? Math.abs([...m[1]].reduce((a, c) => a + c.charCodeAt(0), 0)) % 100000 + 1 : 1;
    return new Response(JSON.stringify({ pageItems: [{ id }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const adapter = new FineractBankAdapter({
    overlay,
    baseUrl: 'https://fineract.example/api/v1',
    username: 'test-user',
    password: 'test-password-value',
    fetchFn: resolvingFetch,
  });
  try {
    const internals = adapter as unknown as { resolveClientId(id: string): Promise<unknown>; clientCache: Map<string, unknown> };
    for (let i = 0; i < 600; i += 1) {
      await internals.resolveClientId(`BULK${i}`);
    }
    assert.ok(internals.clientCache.size <= 500, `client cache bounded, got ${internals.clientCache.size}`);
  } finally {
    adapter.overlay.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
