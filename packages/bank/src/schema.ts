import type { AccountType, BankCustomer, DebitCardVariant } from './types.ts';

const ACCOUNT_TO_DEBIT_VARIANT: Record<AccountType, DebitCardVariant> = {
  BSBDA: 'RuPay Classic',
  Vikaas: 'RuPay Classic',
  Digital: 'RuPay Platinum',
  Value: 'Visa Gold',
  Platinum: 'Platinum Debit Card',
  Royale: 'Royale Debit Card',
};

export function mapAccountToDebitCard(accountType: string): DebitCardVariant {
  const norm = normalizeAccountType(accountType);
  return ACCOUNT_TO_DEBIT_VARIANT[norm];
}

export function normalizeAccountType(raw: string): AccountType {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('bsbda')) return 'BSBDA';
  if (s.includes('vikaas') || s.includes('vikas')) return 'Vikaas';
  if (s.includes('digital')) return 'Digital';
  if (s.includes('platinum')) return 'Platinum';
  if (s.includes('royale') || s.includes('royal')) return 'Royale';
  return 'Value';
}

export function normalizeMobile(raw: string): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 10) return '+91' + digits;
  if (digits.length === 12 && digits.startsWith('91')) return '+' + digits;
  if (String(raw ?? '').trim().startsWith('+')) return String(raw).trim();
  return digits ? '+' + digits : '';
}

export function extractLast4(raw: string | number | null | undefined): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length >= 4) return digits.slice(-4);
  return digits.padStart(4, '0');
}

export function parseBoolStatus(raw: unknown, defaultVal = true): boolean {
  if (typeof raw === 'boolean') return raw;
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return defaultVal;
  if (['off', 'disabled', 'false', '0', 'no', 'n', 'blocked', 'inactive'].includes(s)) return false;
  if (['on', 'enabled', 'true', '1', 'yes', 'y', 'active'].includes(s)) return true;
  return defaultVal;
}

export function selectDemoCustomers(customers: BankCustomer[]): {
  CUST_A: string | null;
  CUST_B: string | null;
  CUST_C: string | null;
} {
  const byKey = (k: string) => customers.find((c) => c.key === k);
  const custA = byKey('A') ?? customers.find((c) => c.fd !== null);
  const custB =
    byKey('B') ??
    customers.find(
      (c) =>
        c.id !== custA?.id &&
        c.cards.some((k) => k.kind === 'debit') &&
        c.cards.some((k) => k.kind === 'credit') &&
        c.txns.some((t) => t.dir === 'DR'),
    ) ??
    customers.find((c) => c.cards.some((k) => k.kind === 'debit') && c.txns.some((t) => t.dir === 'DR'));
  const custC =
    byKey('C') ??
    customers.find((c) => c.id !== custA?.id && c.id !== custB?.id && c.loan !== null) ??
    customers.find((c) => c.loan !== null);

  return {
    CUST_A: custA?.id ?? null,
    CUST_B: custB?.id ?? null,
    CUST_C: custC?.id ?? null,
  };
}
