// SYNTHETIC mock bank data. NOT the HackerEarth-provided Customer_Master (that file is behind the
// HackerEarth login and is not in this workspace). Same field shapes (card last-4s, registered
// mobile, balances, FD maturity, loan EMI), invented values. Every name below is fictional.
// Fields deliberately ABSENT, matching the provided dictionary: credit-card minimum due,
// loan foreclosure amount, exact FD payout.
export interface MockCard { id: string; kind: 'debit' | 'credit'; last4: string }
export interface MockCustomer {
  key: 'A' | 'B' | 'C'; id: string; name: string; mobile: string; cards: MockCard[];
  savings: { last4: string; balance: number };
  fd: { balance: number; maturity: string; ratePct: number } | null;
  loan: { balance: number; emi: number; paid: number; left: number; due: string } | null;
  credit: { last4: string; outstanding: number; limit: number; dueDate: string; billDate: string } | null;
  txns: { id: string; date: string; desc: string; amount: number; dir: 'DR' | 'CR' }[];
}
export const SYNTHETIC = true;
export const CUSTOMERS: MockCustomer[] = [
  { key: 'A', id: 'C001', name: 'Asha Verma (synthetic)', mobile: '+919000000001',
    cards: [{ id: 'A-debit', kind: 'debit', last4: '4821' }, { id: 'A-credit', kind: 'credit', last4: '7305' }],
    savings: { last4: '0451', balance: 48250 },
    fd: { balance: 200000, maturity: '15 Mar 2027', ratePct: 7.25 },
    loan: { balance: 180000, emi: 8500, paid: 12, left: 24, due: '7 Dec 2026' },
    credit: { last4: '7305', outstanding: 12400, limit: 50000, dueDate: '18 Dec 2026', billDate: '28 Nov 2026' },
    txns: [{ id: 'TXN-A01', date: '2026-12-01', desc: 'UPI-GROCERY', amount: 840, dir: 'DR' }, { id: 'TXN-A02', date: '2026-12-02', desc: 'SALARY', amount: 52000, dir: 'CR' },
           { id: 'TXN-A03', date: '2026-12-03', desc: 'POS-FUEL', amount: 2100, dir: 'DR' }, { id: 'TXN-A04', date: '2026-12-03', desc: 'ATM-WDL', amount: 5000, dir: 'DR' },
           { id: 'TXN-A05', date: '2026-12-04', desc: 'ECOM-TRAVEL', amount: 6400, dir: 'DR' }] },
  { key: 'B', id: 'C002', name: 'Rohit Singh (synthetic)', mobile: '+919000000002',
    cards: [{ id: 'B-debit', kind: 'debit', last4: '1196' }, { id: 'B-credit', kind: 'credit', last4: '6642' }],
    savings: { last4: '0772', balance: 9120 }, fd: null, loan: null,
    credit: { last4: '6642', outstanding: 0, limit: 20000, dueDate: '20 Dec 2026', billDate: '30 Nov 2026' },
    txns: [{ id: 'TXN-B01', date: '2026-12-02', desc: 'POS-PHARMACY', amount: 310, dir: 'DR' }] },
  { key: 'C', id: 'C003', name: 'Meena Joshi (synthetic)', mobile: '+919000000003',
    cards: [{ id: 'C-debit', kind: 'debit', last4: '3377' }, { id: 'C-credit', kind: 'credit', last4: '9018' }],
    savings: { last4: '0913', balance: 150300 },
    fd: { balance: 50000, maturity: '1 Jun 2027', ratePct: 7.0 },
    loan: { balance: 40000, emi: 2200, paid: 6, left: 18, due: '5 Dec 2026' },
    credit: { last4: '9018', outstanding: 800, limit: 30000, dueDate: '12 Dec 2026', billDate: '22 Nov 2026' },
    txns: [{ id: 'TXN-C01', date: '2026-12-03', desc: 'SALARY', amount: 61000, dir: 'CR' }] },
];
export const UNKNOWN_LINE = '+919000000099';

// Tiny synthetic KB (stand-in for the provided KB; chunk ids/texts invented; rate wording not authoritative).
export const KB: Record<string, { text: string; asOf: string }> = {
  fd_rates: { text: 'Fixed deposit interest rates depend on the tenure you choose; senior citizens get an additional rate. Tell me the tenure and I will read the exact rate from the rate sheet.', asOf: '23 Apr 2026' },
  casa_charges: { text: 'Savings account charges depend on the account variant. I can read the charges for your variant or connect you to the deposits team.', asOf: '23 Apr 2026' },
  card_controls: { text: 'You can temporarily block a lost card and switch ECOM, POS and ATM off by phone. Switching a block or a channel back on is completed in the app or at a branch, not on this call.', asOf: '23 Apr 2026' },
};

export type GwCardStatus = 'ACTIVE' | 'TEMP_BLOCKED' | 'PERM_BLOCKED' | 'PERM_PENDING';
export interface GwCardState { status: GwCardStatus; ecom: boolean; pos: boolean; atm: boolean }
export function freshCardState(): GwCardState { return { status: 'ACTIVE', ecom: true, pos: true, atm: true }; }
