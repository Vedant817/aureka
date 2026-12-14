export type AccountType = 'BSBDA' | 'Vikaas' | 'Digital' | 'Value' | 'Platinum' | 'Royale';

export type DebitCardVariant =
  | 'RuPay Classic'
  | 'RuPay Platinum'
  | 'Visa Gold'
  | 'Platinum Debit Card'
  | 'Royale Debit Card';

export type CardKind = 'debit' | 'credit';
export type Channel = 'ecom' | 'pos' | 'atm';
export type CardStatus = 'ACTIVE' | 'TEMP_BLOCKED' | 'PERM_BLOCKED';
export type BankOp = 'block_temp' | 'block_perm' | 'unblock' | 'channel_off' | 'channel_on';
export type ReadOp =
  | 'read_balance'
  | 'read_txns'
  | 'read_fd'
  | 'read_loan'
  | 'read_credit_card'
  | 'read_card_status'
  | 'read_relationship_summary';

export interface SavingsAccount {
  accountNumber: string;
  last4: string;
  type: AccountType;
  balance: number;
}

export interface FixedDeposit {
  balance: number;
  ratePct: number | null;
  maturity: string;
}

export interface LoanAccount {
  last4: string | null;
  balance: number;
  emi: number;
  paid: number;
  left: number;
  due: string;
}

export interface BankCard {
  id: string;
  customerId: string;
  kind: CardKind;
  last4: string;
  variant: string;
  /** Simulated state column added by AUreka (not present in Customer_Master) */
  status: CardStatus;
  ecom: boolean;
  pos: boolean;
  atm: boolean;
  /** Credit-card specific fields from Customer_Master */
  outstanding?: number;
  limit?: number;
  dueDate?: string;
  billDate?: string;
}

export interface BankTransaction {
  id: string;
  customerId: string;
  accountNumber: string;
  date: string;
  desc: string;
  amount: number;
  dir: 'DR' | 'CR';
}

export interface BankCustomer {
  key?: string;
  id: string;
  cifId: string;
  name: string;
  mobile: string;
  savingsAccounts: SavingsAccount[];
  fd: FixedDeposit | null;
  loan: LoanAccount | null;
  cards: BankCard[];
  txns: BankTransaction[];
}

export interface DatasetProvenance {
  sourceKind: 'SYNTHETIC_SEED' | 'OFFICIAL_UC3_EXCEL';
  label: 'SIMULATED';
  loadedAt: string;
  sourcePath: string;
  customerCount: number;
  transactionCount: number;
  demoSlots: {
    CUST_A: string | null;
    CUST_B: string | null;
    CUST_C: string | null;
  };
}

export interface BankCardReq {
  idemKey: string;
  op: BankOp;
  cardId: string;
  customerId: string;
  channel?: Channel;
}

export interface BankReadReq {
  idemKey: string;
  op: ReadOp;
  customerId: string;
  account: string;
  accountLast4?: string;
  cardLast4?: string;
  count?: number;
  dir?: 'DR' | 'CR';
  minAmount?: number;
  keyword?: string;
  /** Post-execution verification read (A3 receipt), not a caller-intent read. */
  receipt?: boolean;
}

export interface BankClient {
  card(req: BankCardReq): Promise<unknown>;
  read(req: BankReadReq): Promise<unknown>;
  status(idemKey: string): Promise<unknown>;
}
