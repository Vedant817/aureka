import { SYNTHETIC_CUSTOMERS } from '@aureka/bank';
import type { CardKind } from '@aureka/bank';

/** Transport/auth fixtures derive selectors from the simulated directory, never an evaluation case. */
export function seedCard(customer = 'A', kind: CardKind = 'debit') {
  const card = SYNTHETIC_CUSTOMERS.find((c) => c.key === customer)?.cards.find((c) => c.kind === kind);
  if (!card) throw new Error('Unknown synthetic fixture card');
  return card;
}
export function cardCommand(prefix: string, customer = 'A', kind: CardKind = 'debit') {
  const card = seedCard(customer, kind);
  return `${prefix} on card ${card.last4} ${card.kind}`;
}
export function endingCommand(prefix: string, opts: { customer?: string; kind?: CardKind; omitKind?: boolean; tail?: string } = {}) {
  const card = seedCard(opts.customer, opts.kind);
  return [prefix, opts.omitKind ? '' : card.kind, 'card ending', card.last4, opts.tail ?? ''].filter(Boolean).join(' ');
}
export function unavailablePhoneCommand(customer = 'A') {
  const card = seedCard(customer);
  return `Phone bhi chori ho gaya. Last-4 ${card.last4} se hi block kar do; OTP nahi aayega.`;
}
