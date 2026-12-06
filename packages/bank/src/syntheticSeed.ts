import { mapAccountToDebitCard } from './schema.ts';
import type { BankCustomer, DatasetProvenance } from './types.ts';

/**
 * SYNTHETIC mock bank seed. NOT the HackerEarth-provided Customer_Master (that file sits behind
 * the HackerEarth login). Every name, mobile, account and transaction below is synthetic and
 * matches the published UC3 data dictionary shape, preserving C001/C002/C003 IDs for gateway tests.
 *
 * Fields deliberately ABSENT (matching the UC3 data dictionary): minimum payment on revolving credit,
 * loan foreclosure amount, exact FD maturity payout.
 */
export const SYNTHETIC = true;
export const UNKNOWN_LINE = '+919000000099';

export const SYNTHETIC_CUSTOMERS: BankCustomer[] = [
  {
    key: 'A',
    id: 'C001',
    cifId: 'CIF-SYN-0001',
    name: 'Asha Verma (SYNTHETIC)',
    mobile: '+919000000001',
    savingsAccounts: [
      { accountNumber: 'AU990001000451', last4: '0451', type: 'Value', balance: 48250 },
    ],
    fd: { balance: 200000, maturity: '15 Mar 2027', ratePct: 7.25 },
    loan: { last4: '6104', balance: 180000, emi: 8500, paid: 12, left: 24, due: '7 Dec 2026' },
    cards: [
      {
        id: 'A-debit',
        customerId: 'C001',
        kind: 'debit',
        last4: '4821',
        variant: mapAccountToDebitCard('Value'),
        status: 'ACTIVE',
        ecom: true,
        pos: true,
        atm: true,
      },
      {
        id: 'A-credit',
        customerId: 'C001',
        kind: 'credit',
        last4: '7305',
        variant: 'AU LIT Credit Card (SYNTHETIC)',
        status: 'ACTIVE',
        ecom: true,
        pos: true,
        atm: true,
        outstanding: 12400,
        limit: 50000,
        dueDate: '18 Dec 2026',
        billDate: '28 Nov 2026',
      },
    ],
    txns: [
      { id: 'TXN-A01', customerId: 'C001', accountNumber: 'AU990001000451', date: '2026-12-01', desc: 'UPI-GROCERY', amount: 840, dir: 'DR' },
      { id: 'TXN-A02', customerId: 'C001', accountNumber: 'AU990001000451', date: '2026-12-02', desc: 'SALARY', amount: 52000, dir: 'CR' },
      { id: 'TXN-A03', customerId: 'C001', accountNumber: 'AU990001000451', date: '2026-12-03', desc: 'POS-FUEL', amount: 2100, dir: 'DR' },
      { id: 'TXN-A04', customerId: 'C001', accountNumber: 'AU990001000451', date: '2026-12-03', desc: 'ATM-WDL', amount: 5000, dir: 'DR' },
      { id: 'TXN-A05', customerId: 'C001', accountNumber: 'AU990001000451', date: '2026-12-04', desc: 'ECOM-TRAVEL', amount: 6400, dir: 'DR' },
    ],
  },
  {
    key: 'B',
    id: 'C002',
    cifId: 'CIF-SYN-0002',
    name: 'Rohit Singh (SYNTHETIC)',
    mobile: '+919000000002',
    savingsAccounts: [
      { accountNumber: 'AU990002000772', last4: '0772', type: 'Digital', balance: 9120 },
    ],
    fd: null,
    loan: null,
    cards: [
      {
        id: 'B-debit',
        customerId: 'C002',
        kind: 'debit',
        last4: '1196',
        variant: mapAccountToDebitCard('Digital'),
        status: 'ACTIVE',
        ecom: true,
        pos: true,
        atm: true,
      },
      {
        id: 'B-credit',
        customerId: 'C002',
        kind: 'credit',
        last4: '6642',
        variant: 'AU Zenith Credit Card (SYNTHETIC)',
        status: 'ACTIVE',
        ecom: true,
        pos: true,
        atm: true,
        outstanding: 0,
        limit: 20000,
        dueDate: '20 Dec 2026',
        billDate: '30 Nov 2026',
      },
    ],
    txns: [
      { id: 'TXN-B01', customerId: 'C002', accountNumber: 'AU990002000772', date: '2026-12-02', desc: 'POS-PHARMACY', amount: 310, dir: 'DR' },
      { id: 'TXN-B02', customerId: 'C002', accountNumber: 'AU990002000772', date: '2026-12-04', desc: 'ECOM-ELECTRONICS-MUMBAI', amount: 18450, dir: 'DR' },
    ],
  },
  {
    key: 'C',
    id: 'C003',
    cifId: 'CIF-SYN-0003',
    name: 'Meena Joshi (SYNTHETIC)',
    mobile: '+919000000003',
    savingsAccounts: [
      { accountNumber: 'AU990003000913', last4: '0913', type: 'Royale', balance: 150300 },
    ],
    fd: { balance: 50000, maturity: '1 Jun 2027', ratePct: 7.0 },
    loan: { last4: '8420', balance: 40000, emi: 2200, paid: 6, left: 18, due: '5 Dec 2026' },
    cards: [
      {
        id: 'C-debit',
        customerId: 'C003',
        kind: 'debit',
        last4: '3377',
        variant: mapAccountToDebitCard('Royale'),
        status: 'ACTIVE',
        ecom: true,
        pos: true,
        atm: true,
      },
      {
        id: 'C-credit',
        customerId: 'C003',
        kind: 'credit',
        last4: '9018',
        variant: 'AU Altura Credit Card (SYNTHETIC)',
        status: 'ACTIVE',
        ecom: true,
        pos: true,
        atm: true,
        outstanding: 800,
        limit: 30000,
        dueDate: '12 Dec 2026',
        billDate: '22 Nov 2026',
      },
    ],
    txns: [
      { id: 'TXN-C01', customerId: 'C003', accountNumber: 'AU990003000913', date: '2026-12-03', desc: 'SALARY', amount: 61000, dir: 'CR' },
    ],
  },
  {
    key: 'D',
    id: 'C004',
    cifId: 'CIF-SYN-0004',
    name: 'Vikram Patel (SYNTHETIC)',
    mobile: '+919000000004',
    savingsAccounts: [
      { accountNumber: 'AU990004001204', last4: '1204', type: 'BSBDA', balance: 3500 },
      { accountNumber: 'AU990004008831', last4: '8831', type: 'Platinum', balance: 112400 },
    ],
    fd: { balance: 100000, maturity: '20 Aug 2027', ratePct: 7.1 },
    loan: null,
    cards: [
      {
        id: 'D-debit',
        customerId: 'C004',
        kind: 'debit',
        last4: '5520',
        variant: mapAccountToDebitCard('Platinum'),
        status: 'ACTIVE',
        ecom: true,
        pos: true,
        atm: true,
      },
      {
        id: 'D-credit',
        customerId: 'C004',
        kind: 'credit',
        last4: '2194',
        variant: 'AU Zenith Credit Card (SYNTHETIC)',
        status: 'ACTIVE',
        ecom: true,
        pos: true,
        atm: true,
        outstanding: 4200,
        limit: 75000,
        dueDate: '15 Dec 2026',
        billDate: '25 Nov 2026',
      },
    ],
    txns: [
      { id: 'TXN-D01', customerId: 'C004', accountNumber: 'AU990004001204', date: '2026-12-01', desc: 'UPI-KIRANA', amount: 250, dir: 'DR' },
      { id: 'TXN-D02', customerId: 'C004', accountNumber: 'AU990004008831', date: '2026-12-03', desc: 'NEFT-CONSULTING', amount: 45000, dir: 'CR' },
    ],
  },
];

export const SYNTHETIC_PROVENANCE: DatasetProvenance = {
  sourceKind: 'SYNTHETIC_SEED',
  label: 'SIMULATED',
  loadedAt: '2026-12-04T00:00:00.000Z',
  sourcePath: 'packages/bank/src/syntheticSeed.ts',
  customerCount: SYNTHETIC_CUSTOMERS.length,
  transactionCount: SYNTHETIC_CUSTOMERS.reduce((acc, c) => acc + c.txns.length, 0),
  demoSlots: {
    CUST_A: 'C001',
    CUST_B: 'C002',
    CUST_C: 'C003',
  },
};
