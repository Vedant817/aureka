import { mapAccountToDebitCard } from './schema.ts';
import { SYNTHETIC_CUSTOMERS } from './syntheticSeed.ts';
import type { AccountType, BankCustomer, BankTransaction, DatasetProvenance } from './types.ts';

/**
 * Seeded deterministic synthetic generator (prototype round, 11 Dec 2026).
 * Produces exactly 100 customers and 1,742 transactions matching the UC3 schema,
 * preserving the four hand-written demo customers C001-C004 verbatim so existing
 * gateway/demo slots (CUST_A/B/C) keep working. All rows are SIMULATED.
 * The official pack, if it ever lands in data/official/, is loaded by loader.ts
 * with zero code changes; this generator is only the assumed-absent fallback.
 */
export const GENERATOR_SEED = 20261211;
export const GENERATED_CUSTOMER_COUNT = 100;
export const GENERATED_TRANSACTION_COUNT = 1742;

const FIRST = ['Asha','Rahul','Priya','Amit','Sneha','Vikram','Kavita','Rohan','Neha','Arjun','Pooja','Kiran','Divya','Manoj','Anita','Suresh','Meera','Rajesh','Sunita','Varun','Deepak','Kavya','Nitin','Shreya','Aditya','Ritu','Sanjay','Geeta','Vijay','Nisha','Karthik','Lakshmi','Imran','Farah','Deepa','Rakesh','Bhavna','Sandeep','Rekha','Ashok'];
const LAST = ['Verma','Sharma','Patel','Iyer','Reddy','Kumar','Gupta','Singh','Rao','Mehta','Joshi','Nair','Kulkarni','Agarwal','Mishra','Pande','Desai','Kapoor','Bose','Chandra','Pillai','Menon','Shetty','Khan','Das','Roy','Pawar','Shinde','Jain','Malhotra','Khanna','Bansal','Chawla','Saxena','Tiwari','Dwivedi','Pandey','Yadav','Chauhan','Rathore'];
const ACCOUNT_TYPES: AccountType[] = ['BSBDA', 'Vikaas', 'Digital', 'Value', 'Platinum', 'Royale'];
const CREDIT_VARIANTS = ['AU LIT Credit Card (SYNTHETIC)', 'AU Zenith Credit Card (SYNTHETIC)', 'AU Altura Credit Card (SYNTHETIC)', 'AU Xcite Credit Card (SYNTHETIC)'];
const TXN_DESCS: Array<[string, 'DR' | 'CR', number, number]> = [
  ['SALARY', 'CR', 18000, 90000], ['UPI-GROCERY', 'DR', 100, 3000], ['UPI-FOOD', 'DR', 100, 2500],
  ['POS-FUEL', 'DR', 500, 5000], ['ATM-WDL', 'DR', 1000, 10000], ['ECOM-SHOPPING', 'DR', 300, 20000],
  ['NEFT-RENT', 'DR', 5000, 30000], ['UPI-TRANSFER', 'DR', 200, 15000], ['SWIGGY-FOOD', 'DR', 150, 2000],
  ['ELECTRICITY-BILL', 'DR', 400, 6000], ['INTEREST-CREDIT', 'CR', 50, 2000], ['NEFT-CONSULTING', 'CR', 5000, 60000],
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isoDate(daysAgo: number): string {
  const d = new Date(Date.UTC(2026, 11, 10 - daysAgo));
  return d.toISOString().slice(0, 10);
}
function displayDate(daysAgo: number): string {
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const d = new Date(Date.UTC(2026, 11, 10 + daysAgo));
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export interface GeneratedDataset { customers: BankCustomer[]; provenance: DatasetProvenance; edgeCases: Record<string, string>; }

export function generateSyntheticDataset(seed = GENERATOR_SEED): GeneratedDataset {
  const rnd = mulberry32(seed);
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rnd() * arr.length)];
  const int = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1));
  const customers: BankCustomer[] = structuredClone(SYNTHETIC_CUSTOMERS);
  const baseTxns = customers.reduce((s, c) => s + c.txns.length, 0);
  const remaining = GENERATED_TRANSACTION_COUNT - baseTxns;
  const generatedCount = GENERATED_CUSTOMER_COUNT - customers.length;
  const perCustomer = Math.floor(remaining / generatedCount);
  let extra = remaining - perCustomer * generatedCount;

  // Forced edge-case slots (by generated index): dormant, overdue EMI, blocked card,
  // multiple cards, FD maturing soon, permanently blocked card.
  const edgeCases: Record<string, string> = {
    dormant: 'C005', overdueEmi: 'C006', tempBlockedCard: 'C007',
    multipleCards: 'C008', fdMaturingSoon: 'C009', permBlockedCard: 'C010',
  };

  const usedAcctNums = new Set(SYNTHETIC_CUSTOMERS.flatMap((c) => c.savingsAccounts.map((s) => s.accountNumber)));
  for (let i = 0; i < generatedCount; i++) {
    const n = customers.length + 1;
    const id = `C${String(n).padStart(3, '0')}`;
    const name = `${pick(FIRST)} ${pick(LAST)} (SYNTHETIC)`;
    const mobile = `+91${'900000'}${String(1000 + i)}`;
    const multi = id === edgeCases.multipleCards;
    const acctCount = multi ? 3 : rnd() < 0.15 ? 2 : 1;
    const savingsAccounts = Array.from({ length: acctCount }, () => {
      let num = '';
      do { num = `AU99${String(int(7000000000, 9999999999))}`; } while (usedAcctNums.has(num));
      usedAcctNums.add(num);
      return {
        accountNumber: num,
        last4: num.slice(-4),
        type: pick(ACCOUNT_TYPES),
        balance: id === edgeCases.dormant ? 0 : int(500, 400000),
      };
    });
    const primary = savingsAccounts[0];
    // UC3 Customer_Master carries ONE debit card per customer, derived from the
    // primary savings account. Multiple-cards edge = 1 debit + 2 credit cards.
    const mkCredit = (suffix: string): BankCustomer['cards'][number] => {
      const limit = int(30000, 300000);
      return {
        id: `${id}-credit${suffix}`, customerId: id, kind: 'credit', last4: String(int(1000, 9999)),
        variant: pick(CREDIT_VARIANTS), status: 'ACTIVE', ecom: true, pos: true, atm: true,
        outstanding: int(0, limit), limit,
        dueDate: displayDate(int(1, 20)), billDate: displayDate(int(-25, -5)),
      };
    };
    const cards: BankCustomer['cards'] = [{
      id: `${id}-debit`, customerId: id, kind: 'debit', last4: String(int(1000, 9999)),
      variant: mapAccountToDebitCard(primary.type),
      status: id === edgeCases.tempBlockedCard ? 'TEMP_BLOCKED'
        : id === edgeCases.permBlockedCard ? 'PERM_BLOCKED' : 'ACTIVE',
      ecom: rnd() > 0.2, pos: rnd() > 0.1, atm: rnd() > 0.1,
    }];
    if (id === edgeCases.multipleCards) { cards.push(mkCredit('1'), mkCredit('2')); }
    else if (rnd() > 0.3) { cards.push(mkCredit('')); }
    const hasLoan = id === edgeCases.overdueEmi || rnd() > 0.4;
    const loan = hasLoan ? {
      last4: String(int(1000, 9999)), balance: int(20000, 900000), emi: int(1500, 25000),
      paid: int(0, 30), left: int(1, 59),
      due: id === edgeCases.overdueEmi ? '1 Nov 2026' : displayDate(int(1, 25)),
    } : null;
    const fd = id === edgeCases.fdMaturingSoon || rnd() > 0.35 ? {
      balance: int(10000, 1000000),
      ratePct: Math.round((5.5 + rnd() * 2.5) * 100) / 100,
      maturity: id === edgeCases.fdMaturingSoon ? '20 Dec 2026' : displayDate(int(30, 700)),
    } : null;

    const count = perCustomer + (extra > 0 ? 1 : 0); if (extra > 0) extra--;
    const dormant = id === edgeCases.dormant;
    const days = Array.from({ length: count }, () => dormant ? int(380, 700) : int(0, 120)).sort((a, b) => b - a);
    const txns: BankTransaction[] = days.map((d, t) => {
      const [desc, dir, lo, hi] = pick(TXN_DESCS);
      return {
        id: `TXN-${id}-${String(t + 1).padStart(3, '0')}`, customerId: id,
        accountNumber: savingsAccounts[int(0, savingsAccounts.length - 1)].accountNumber,
        date: isoDate(d), desc, amount: int(lo, hi), dir,
      };
    });
    customers.push({ key: id, id, cifId: `CIF-SYN-${String(n).padStart(4, '0')}`, name, mobile, savingsAccounts, fd, loan, cards, txns });
    void primary;
  }

  const provenance: DatasetProvenance = {
    sourceKind: 'SYNTHETIC_SEED', label: 'SIMULATED', loadedAt: '2026-12-11T00:00:00.000Z',
    sourcePath: `packages/bank/src/generator.ts (seed ${seed})`,
    customerCount: customers.length,
    transactionCount: customers.reduce((s, c) => s + c.txns.length, 0),
    demoSlots: { CUST_A: 'C001', CUST_B: 'C002', CUST_C: 'C003' },
  };
  return { customers, provenance, edgeCases };
}
