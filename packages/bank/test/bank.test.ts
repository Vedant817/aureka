import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {
  MemoryMockBank,
  SqliteMockBank,
  loadExcelWorkbook,
  mapAccountToDebitCard,
  SYNTHETIC_CUSTOMERS,
  generateSyntheticDataset,
  buildCustomersFromRows,
} from '../src/index.ts';

test('generated synthetic dataset: 100 customers, 1742 txns, deterministic, edge cases', () => {
  const a = generateSyntheticDataset();
  const b = generateSyntheticDataset();
  assert.equal(JSON.stringify(a.customers), JSON.stringify(b.customers));
  assert.equal(a.customers.length, 100);
  assert.equal(a.customers.reduce((s, c) => s + c.txns.length, 0), 1742);
  assert.equal(a.provenance.label, 'SIMULATED');
  assert.deepEqual(a.customers.slice(0, 4).map((c) => c.id), ['C001', 'C002', 'C003', 'C004']);
  const acctNums = new Set<string>();
  for (const c of a.customers) {
    assert.match(c.mobile, /^\+919\d{9}$/, c.mobile);
    assert.ok(c.name.includes('SYNTHETIC'), c.name);
    for (const acct of c.savingsAccounts) {
      assert.equal(acct.last4, acct.accountNumber.slice(-4));
      assert.ok(!acctNums.has(acct.accountNumber), `duplicate account ${acct.accountNumber}`);
      acctNums.add(acct.accountNumber);
    }
  }
  // UC3 schema: exactly one debit card per generated customer, variant from primary account.
  for (const c of a.customers.slice(4)) {
    const debits = c.cards.filter((k) => k.kind === 'debit');
    assert.equal(debits.length, 1, c.id);
    assert.equal(debits[0].variant, mapAccountToDebitCard(c.savingsAccounts[0].type), c.id);
    for (const card of c.cards.filter((k) => k.kind === 'credit')) {
      assert.ok((card.outstanding ?? 0) <= (card.limit ?? 0), `${c.id} outstanding<=limit`);
    }
  }
  const assertEdges = (ds: ReturnType<typeof generateSyntheticDataset>) => {
    const byId = (id: string) => ds.customers.find((c) => c.id === id)!;
    assert.equal(byId(ds.edgeCases.dormant).savingsAccounts[0].balance, 0);
    assert.ok(byId(ds.edgeCases.dormant).txns.every((t) => t.date < '2026-01-01'));
    assert.equal(byId(ds.edgeCases.overdueEmi).loan?.due, '1 Nov 2026');
    assert.equal(byId(ds.edgeCases.tempBlockedCard).cards[0].status, 'TEMP_BLOCKED');
    assert.equal(byId(ds.edgeCases.permBlockedCard).cards[0].status, 'PERM_BLOCKED');
    assert.equal(byId(ds.edgeCases.multipleCards).cards.length, 3);
    assert.equal(byId(ds.edgeCases.fdMaturingSoon).fd?.maturity, '20 Dec 2026');
    assert.equal(ds.customers.reduce((s, c) => s + c.txns.length, 0), 1742);
  };
  assertEdges(a);
  for (const seed of [0, 1, 42, 999]) assertEdges(generateSyntheticDataset(seed));
});

test('generated dataset loads into SqliteMockBank and reads a generated customer', async () => {
  const { customers, provenance } = generateSyntheticDataset();
  const bank = new SqliteMockBank(':memory:');
  bank.loadDataset(customers, provenance);
  assert.equal(bank.getProvenance().transactionCount, 1742);
  const c = customers.find((x) => x.id === 'C010')!;
  const res = (await bank.read({ idemKey: 'G1', op: 'read_txns', customerId: c.id, account: 'savings', accountLast4: c.savingsAccounts[0].last4, count: 5 })) as { status: string };
  assert.equal(res.status, 'COMMITTED');
});

test('account-to-debit-card mapping matches UC3 data dictionary', () => {
  assert.equal(mapAccountToDebitCard('BSBDA'), 'RuPay Classic');
  assert.equal(mapAccountToDebitCard('Vikaas'), 'RuPay Classic');
  assert.equal(mapAccountToDebitCard('Digital'), 'RuPay Platinum');
  assert.equal(mapAccountToDebitCard('Value'), 'Visa Gold');
  assert.equal(mapAccountToDebitCard('Platinum'), 'Platinum Debit Card');
  assert.equal(mapAccountToDebitCard('Royale'), 'Royale Debit Card');
});

test('BharatVoice workbook aliases preserve caller lines, account slots and transaction descriptions', () => {
  const { customers, provenance } = buildCustomersFromRows([{
    'CIF ID': 'FIXTURE-1', 'Customer Name': 'Synthetic Customer', 'Mobile No': '9000000095',
    'Savings Acct 1': 'FixtureAccount1837', 'Savings Acct 1 Type': 'Digital', 'Balance 1': 1500,
    'Savings Acct 2': 'FixtureAccount7824', 'Savings Acct 2 Type': 'Vikaas', 'Balance 2': 2000,
    'Loan Balance': 9300, 'EMI Amount': 500, 'Debit Card Last4': '8274',
  }], [{ 'Account No': 'FixtureAccount7824', 'Txn Type': 'Credit', 'Txn Description': 'Fixture credit', Amount: 1 }], 'synthetic-headers.xlsx');
  const [customer] = customers;
  assert.equal(customer.mobile, '+919000000095');
  assert.deepEqual(customer.savingsAccounts.map(({ type, balance }) => [type, balance]), [['Digital', 1500], ['Vikaas', 2000]]);
  assert.equal(customer.cards[0].variant, 'RuPay Platinum');
  assert.equal(customer.loan?.last4, null);
  assert.equal(provenance.transactionCount, 1);
  assert.equal(customer.txns[0].desc, 'Fixture credit');
  assert.equal(customer.txns[0].dir, 'CR');
});

test('demo reset restores card defaults and clears mutations across database reopen', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-reset-'));
  const dbPath = path.join(dir, 'bank.db');
  let bank = new SqliteMockBank(dbPath);
  try {
    const { customers, provenance, edgeCases } = generateSyntheticDataset(42);
    const getCard = (id: string) => customers.find((customer) => customer.id === id)!.cards[0];
    const active = getCard('C001');
    active.ecom = false;
    const tempBlocked = getCard(edgeCases.tempBlockedCard);
    const permBlocked = getCard(edgeCases.permBlockedCard);
    bank.loadDataset(customers, provenance);
    const startingCard = bank.getCard(active.id);
    const mutation = { idemKey: 'before-reset', op: 'block_temp', cardId: active.id, customerId: active.customerId } as const;
    assert.equal((await bank.card(mutation) as { status: string }).status, 'COMMITTED');
    bank.db.close();
    bank = new SqliteMockBank(dbPath);
    bank.resetDemoState();
    assert.deepEqual(bank.getCard(active.id), startingCard);
    assert.equal(bank.getCard(tempBlocked.id)?.status, 'TEMP_BLOCKED');
    assert.equal(bank.getCard(permBlocked.id)?.status, 'PERM_BLOCKED');
    assert.equal((await bank.card(mutation) as { status: string }).status, 'COMMITTED');

    // Emulate a pre-migration synthetic database after an old reset disabled these edge cases.
    bank.db.exec('DROP TABLE bank_card_defaults');
    bank.db.prepare("UPDATE bank_cards SET status = 'ACTIVE' WHERE id IN (?, ?)").run(tempBlocked.id, permBlocked.id);
    bank.db.close();
    bank = new SqliteMockBank(dbPath);
    bank.resetDemoState();
    assert.equal(bank.getCard(tempBlocked.id)?.status, 'TEMP_BLOCKED');
    assert.equal(bank.getCard(permBlocked.id)?.status, 'PERM_BLOCKED');
  } finally {
    bank.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('loadExcelWorkbook parses official UC3 Customer_Master + Last_5_Transactions schema', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-bank-'));
  const xlsxPath = path.join(tmpDir, 'uc3-sample.xlsx');
  try {
    const wb = new ExcelJS.Workbook();
    const cm = wb.addWorksheet('Customer_Master');
    cm.addRow([
      'CIF ID', 'Name', 'Mobile Number',
      'Savings Account 1 Number', 'Savings Account 1 Type', 'Savings Account 1 Balance',
      'Savings Account 2 Number', 'Savings Account 2 Type', 'Savings Account 2 Balance',
      'Savings Account 3 Number', 'Savings Account 3 Type', 'Savings Account 3 Balance',
      'FD Balance', 'FD Interest Rate', 'FD Maturity Date',
      'Loan Balance', 'EMI Amount', 'EMIs Paid', 'EMIs Left', 'EMI Due Date',
      'Debit Card Last 4', 'ECOM Status', 'POS Status', 'ATM Status',
      'Credit Card Last 4', 'Credit Card Type', 'Outstanding', 'Credit Limit', 'Due Date', 'Bill Date',
    ]);
    cm.addRow([
      'CIF101', 'Kavita Sharma', '9829011122',
      'AU1000011234', 'Royale', 250000,
      'AU1000015678', 'BSBDA', 1500,
      'AU1000019999', 'Digital', 18000,
      500000, 7.5, '20 Apr 2027',
      null, null, null, null, null,
      '4411', 'ON', 'ON', 'OFF',
      '8822', 'Zenith', 14200, 100000, '15 Dec 2026', '25 Nov 2026',
    ]);
    cm.addRow([
      'CIF102', 'Arjun Rao', '+919829022233',
      'AU2000017777', 'Vikaas', 12000,
      null, null, null,
      null, null, null,
      null, null, null,
      240000, 9500, 10, 26, '5 Dec 2026',
      '6655', 'OFF', 'ON', 'ON',
      null, null, null, null, null, null,
    ]);

    const tx = wb.addWorksheet('Last_5_Transactions');
    tx.addRow(['Account Number', 'Date', 'Description', 'Credit/Debit', 'Amount']);
    tx.addRow(['AU1000011234', '2026-12-03', 'ECOM-AIRLINES', 'Debit', 19200]);
    tx.addRow(['AU2000017777', '2026-12-01', 'NEFT-CREDIT', 'Credit', 32000]);

    await wb.xlsx.writeFile(xlsxPath);

    const loaded = await loadExcelWorkbook(xlsxPath);
    assert.equal(loaded.provenance.sourceKind, 'OFFICIAL_UC3_EXCEL');
    assert.equal(loaded.provenance.label, 'SIMULATED');
    assert.equal(loaded.customers.length, 2);
    assert.equal(loaded.provenance.transactionCount, 2);
    assert.equal(loaded.provenance.demoSlots.CUST_A, 'CIF101');
    assert.equal(loaded.provenance.demoSlots.CUST_B, 'CIF101');
    assert.equal(loaded.provenance.demoSlots.CUST_C, 'CIF102');

    const kavita = loaded.customers[0];
    assert.equal(kavita.mobile, '+919829011122');
    assert.equal(kavita.savingsAccounts.length, 3);
    assert.equal(kavita.cards[0].variant, 'Royale Debit Card');
    assert.equal(kavita.cards[0].atm, false);
    assert.equal(kavita.cards[0].ecom, true);
    assert.equal(kavita.cards[1].last4, '8822');
    assert.equal(kavita.txns[0].dir, 'DR');

    const sqliteBank = new SqliteMockBank(':memory:');
    sqliteBank.loadDataset(loaded.customers, loaded.provenance);
    const readSav = (await sqliteBank.read({
      idemKey: 'R1',
      op: 'read_balance',
      customerId: 'CIF101',
      account: 'savings',
      accountLast4: '5678',
    })) as { status: string; data: { amount: number; accountType: string } };
    assert.equal(readSav.status, 'COMMITTED');
    assert.equal(readSav.data.amount, 1500);
    assert.equal(readSav.data.accountType, 'BSBDA');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SqliteMockBank enforces idempotency and terminal PERM_BLOCKED state', async () => {
  const bank = new SqliteMockBank(':memory:');
  assert.equal(bank.getProvenance().sourceKind, 'SYNTHETIC_SEED');

  const r1 = (await bank.card({ idemKey: 'K1', op: 'block_perm', cardId: 'A-debit', customerId: 'C001' })) as {
    status: string;
    ref: string;
  };
  assert.equal(r1.status, 'COMMITTED');
  assert.match(r1.ref, /^BNK-[0-9A-F]{10}$/);

  const r1Dup = (await bank.card({ idemKey: 'K1', op: 'block_perm', cardId: 'A-debit', customerId: 'C001' })) as {
    status: string;
    ref: string;
  };
  assert.equal(r1Dup.status, 'ALREADY_APPLIED');
  assert.equal(r1Dup.ref, r1.ref);

  const rUnblock = (await bank.card({ idemKey: 'K2', op: 'unblock', cardId: 'A-debit', customerId: 'C001' })) as {
    status: string;
    code: string;
  };
  assert.equal(rUnblock.status, 'REJECTED');
  assert.equal(rUnblock.code, 'CARD_PERMANENTLY_BLOCKED');

  const rChan = (await bank.card({
    idemKey: 'K3',
    op: 'channel_off',
    cardId: 'A-debit',
    customerId: 'C001',
    channel: 'ecom',
  })) as { status: string; code: string };
  assert.equal(rChan.status, 'REJECTED');
  assert.equal(rChan.code, 'CARD_PERMANENTLY_BLOCKED');
});

test('MemoryMockBank multi-savings-account read reports ambiguity when accountLast4 omitted', async () => {
  const bank = new MemoryMockBank(SYNTHETIC_CUSTOMERS);
  const res = (await bank.read({
    idemKey: 'R-MULTI',
    op: 'read_balance',
    customerId: 'C004',
    account: 'savings',
  })) as { status: string; data: { ambiguous: boolean; accounts: unknown[] } };
  assert.equal(res.status, 'COMMITTED');
  assert.equal(res.data.ambiguous, true);
  assert.equal(res.data.accounts.length, 2);
});

test('no-op ALREADY_APPLIED responses are cached in idempotency ledger and replay original ref', async () => {
  const sqliteBank = new SqliteMockBank(':memory:');
  const memBank = new MemoryMockBank(SYNTHETIC_CUSTOMERS);
  for (const bank of [sqliteBank, memBank]) {
    const r1 = (await bank.card({
      idemKey: 'K-NOOP',
      op: 'channel_on',
      cardId: 'A-debit',
      customerId: 'C001',
      channel: 'ecom',
    })) as { status: string; ref: string };
    assert.equal(r1.status, 'ALREADY_APPLIED');
    assert.ok(r1.ref);

    // Disable ecom using a second key, then replay K-NOOP — must NOT re-enable ecom!
    await bank.card({ idemKey: 'K-OFF', op: 'channel_off', cardId: 'A-debit', customerId: 'C001', channel: 'ecom' });
    const replay = (await bank.card({
      idemKey: 'K-NOOP',
      op: 'channel_on',
      cardId: 'A-debit',
      customerId: 'C001',
      channel: 'ecom',
    })) as { status: string; ref: string };
    assert.equal(replay.status, 'ALREADY_APPLIED');
    assert.equal(replay.ref, r1.ref);

    const statusCheck = (await bank.status('K-NOOP')) as { status: string; ref: string };
    assert.equal(statusCheck.status, 'ALREADY_APPLIED');
    assert.equal(statusCheck.ref, r1.ref);
  }
});

test('missing FD rate stays null (never invented as 0) and ambiguous last-4 txns are skipped', async () => {
  const { buildCustomersFromRows } = await import('../src/loader.ts');
  const loaded = buildCustomersFromRows(
    [
      { 'CIF ID': 'C1', Name: 'One', Mobile: '9000000011', 'Savings Account 1 Number': '1000009999', 'FD Balance': 50000, 'FD Maturity Date': '1 Jan 2027' },
      { 'CIF ID': 'C2', Name: 'Two', Mobile: '9000000012', 'Savings Account 1 Number': '2000009999', 'FD Balance': 60000, 'FD Interest Rate': 0, 'FD Maturity Date': '1 Feb 2027' },
    ],
    [
      { 'Account Number': '9999', Date: '2026-12-01', Description: 'AMBIGUOUS', 'Credit/Debit': 'DR', Amount: 100 },
      { 'Account Number': '1000009999', Date: '2026-12-02', Description: 'EXACT', 'Credit/Debit': 'DR', Amount: 200 },
    ],
    'inline',
  );
  assert.equal(loaded.customers[0].fd?.ratePct, null);
  assert.equal(loaded.customers[1].fd?.ratePct, 0);
  assert.equal(loaded.customers[0].txns.length, 1);
  assert.equal(loaded.customers[0].txns[0].desc, 'EXACT');
  assert.equal(loaded.customers[1].txns.length, 0);
});

test('enriched bank reads support ALL savings accounts, filtered txns, card status, and chronological ordering', async () => {
  const loaded = buildCustomersFromRows(
    [
      {
        'CIF ID': 'C-MULTI',
        Name: 'Synthetic Dual',
        Mobile: '9000000088',
        'Savings Acct 1': '1000001111',
        'Savings Acct 1 Type': 'Digital',
        'Balance 1': 12000,
        'Savings Acct 2': '1000002222',
        'Savings Acct 2 Type': 'Royale',
        'Balance 2': 95000,
        'Debit Card Last4': '4411',
        ECOM: 'ON',
        POS: 'OFF',
        ATM: 'ON',
      },
    ],
    [
      { 'Account No': '1000002222', 'Txn Date': '02-Jan-2026', 'Txn Description': 'Older Debit', 'Txn Type': 'Debit', Amount: 400 },
      { 'Account No': '1000001111', 'Txn Date': '20-Jun-2026', 'Txn Description': 'Salary Credit', 'Txn Type': 'Credit', Amount: 45000 },
      { 'Account No': '1000002222', 'Txn Date': '15-Jun-2026', 'Txn Description': 'UPI Grocery', 'Txn Type': 'Debit', Amount: 6500 },
    ],
    'inline',
  );
  assert.equal(loaded.customers[0].txns.at(-1)?.desc, 'Salary Credit');

  const sql = new SqliteMockBank(':memory:');
  sql.loadDataset(loaded.customers, loaded.provenance);
  const mem = new MemoryMockBank(loaded.customers);
  for (const bank of [mem, sql]) {
    const allSav = (await bank.read({ idemKey: 'ALL1', op: 'read_balance', customerId: 'C-MULTI', account: 'savings', accountLast4: 'ALL' })) as {
      status: string;
      data: { multiAccount: boolean; amount: number; accounts: unknown[] };
    };
    assert.equal(allSav.status, 'COMMITTED');
    assert.equal(allSav.data.multiAccount, true);
    assert.equal(allSav.data.accounts.length, 2);
    assert.equal(allSav.data.amount, 107000);

    const filt = (await bank.read({ idemKey: 'FLT1', op: 'read_txns', customerId: 'C-MULTI', account: 'savings', dir: 'DR', minAmount: 5000, keyword: 'UPI', count: 5 })) as {
      status: string;
      data: { filtered: boolean; matchedTotalAmount: number; txns: { desc: string }[] };
    };
    assert.equal(filt.status, 'COMMITTED');
    assert.equal(filt.data.filtered, true);
    assert.equal(filt.data.txns.length, 1);
    assert.equal(filt.data.txns[0].desc, 'UPI Grocery');
    assert.equal(filt.data.matchedTotalAmount, 6500);

    const cardSt = (await bank.read({ idemKey: 'CST1', op: 'read_card_status', customerId: 'C-MULTI', account: 'cards', cardLast4: '4411' })) as {
      status: string;
      data: { cards: { ecom: boolean; pos: boolean; atm: boolean }[] };
    };
    assert.equal(cardSt.status, 'COMMITTED');
    assert.equal(cardSt.data.cards[0].ecom, true);
    assert.equal(cardSt.data.cards[0].pos, false);
    assert.equal(cardSt.data.cards[0].atm, true);

    const rel = (await bank.read({ idemKey: 'REL1', op: 'read_relationship_summary', customerId: 'C-MULTI', account: 'relationship' })) as {
      status: string;
      data: { totalDeposits: number; dormantHint: boolean; cards: { pos: boolean }[] };
    };
    assert.equal(rel.status, 'COMMITTED');
    assert.equal(rel.data.totalDeposits, 107000);
    assert.equal(rel.data.dormantHint, false);
    assert.equal(rel.data.cards[0].pos, false);
  }

  // DD/MM/YYYY pre-2026 txn date is recognized as dormant; unparseable date stays false
  const slashLoaded = buildCustomersFromRows(
    [{ 'CIF ID': 'C-SLASH', Name: 'Slash Date', Mobile: '9000000089', 'Savings Acct 1': '1000003333', 'Balance 1': 500 }],
    [{ 'Account No': '1000003333', 'Txn Date': '31/12/2025', 'Txn Description': 'Year End', 'Txn Type': 'Credit', Amount: 100 }],
    'inline',
  );
  const slashBank = new MemoryMockBank(slashLoaded.customers);
  const slashRel = (await slashBank.read({ idemKey: 'REL-S', op: 'read_relationship_summary', customerId: 'C-SLASH', account: 'relationship' })) as {
    data: { dormantHint: boolean };
  };
  assert.equal(slashRel.data.dormantHint, true);
});

test('bank card mutations enforce customer ownership and idemKey request fingerprint', async () => {
  const cA = SYNTHETIC_CUSTOMERS[0];
  const cB = SYNTHETIC_CUSTOMERS[1];
  const cardId = cA.cards[0].id;
  for (const bank of [new MemoryMockBank(SYNTHETIC_CUSTOMERS), new SqliteMockBank(':memory:')]) {
    const foreign = (await bank.card({ idemKey: 'K-FOR', op: 'block_temp', cardId, customerId: cB.id })) as { status: string; code?: string };
    assert.equal(foreign.status, 'REJECTED');
    assert.equal(foreign.code, 'FOREIGN_CARD');
    const ok = (await bank.card({ idemKey: 'K-IDEM', op: 'block_temp', cardId, customerId: cA.id })) as { status: string };
    assert.equal(ok.status, 'COMMITTED');
    const conflict = (await bank.card({ idemKey: 'K-IDEM', op: 'block_perm', cardId, customerId: cA.id })) as { status: string; code?: string };
    assert.equal(conflict.status, 'REJECTED');
    assert.equal(conflict.code, 'IDEM_KEY_CONFLICT');
    const replay = (await bank.card({ idemKey: 'K-IDEM', op: 'block_temp', cardId, customerId: cA.id })) as { status: string };
    assert.equal(replay.status, 'ALREADY_APPLIED');
  }
});

test('read_credit_card honors cardLast4 and rejects unknown last4 with NO_SUCH_CARD', async () => {
  const base = JSON.parse(JSON.stringify(SYNTHETIC_CUSTOMERS[0])) as (typeof SYNTHETIC_CUSTOMERS)[number];
  base.cards.push(
    { id: 'cc-1', customerId: base.id, kind: 'credit', last4: '1111', variant: 'Gold', status: 'ACTIVE', ecom: true, pos: true, atm: false, outstanding: 1200, limit: 50000 },
    { id: 'cc-2', customerId: base.id, kind: 'credit', last4: '2222', variant: 'Platinum', status: 'ACTIVE', ecom: true, pos: true, atm: false, outstanding: 8400, limit: 100000 },
  );
  const bank = new MemoryMockBank([base]);
  const r2 = (await bank.read({ idemKey: 'CC-2', op: 'read_credit_card', account: 'credit_card', customerId: base.id, cardLast4: '2222' })) as { status: string; data: { last4: string; amount: number } };
  assert.equal(r2.status, 'COMMITTED');
  assert.equal(r2.data.last4, '2222');
  assert.equal(r2.data.amount, 8400);
  const missing = (await bank.read({ idemKey: 'CC-9', op: 'read_credit_card', account: 'credit_card', customerId: base.id, cardLast4: '9999' })) as { status: string; code: string };
  assert.equal(missing.status, 'REJECTED');
  assert.equal(missing.code, 'NO_SUCH_CARD');
});
