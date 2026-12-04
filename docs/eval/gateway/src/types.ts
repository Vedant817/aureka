export type CardKind = 'debit' | 'credit';
export type Channel = 'ecom' | 'pos' | 'atm';
export type CardRef = { kind: CardKind; last4?: string };

/** Typed intents. This is ALL the LLM is allowed to emit. */
export type Intent =
  | { intent: 'card_block_temp'; slots: { card: CardRef } }
  | { intent: 'card_block_perm'; slots: { card: CardRef } }
  | { intent: 'card_unblock'; slots: { card: CardRef } }
  | { intent: 'toggle_ecom' | 'toggle_pos' | 'toggle_atm'; slots: { card: CardRef; state: 'on' | 'off' } }
  | { intent: 'balance_read'; slots: { account: 'savings' | 'fd' | 'loan' | 'credit_card' } }
  | { intent: 'txn_read'; slots: { account: 'savings' | 'credit_card'; count: number } }
  | { intent: 'fd_maturity_read'; slots: Record<string, never> }
  | { intent: 'cc_min_due'; slots: Record<string, never> }
  | { intent: 'loan_foreclosure'; slots: Record<string, never> }
  | { intent: 'fd_payout_exact'; slots: Record<string, never> }
  | { intent: 'kb_answer'; slots: { chunk_id: string } }
  | { intent: 'transfer_to_human'; slots: { dept: Dept; reason: Reason } };

export const DEPTS = ['cards_disputes', 'cards_hotlisting', 'loans', 'deposits', 'wealth_insurance', 'grievance', 'callback'] as const;
export const REASONS = ['complaint', 'fraud', 'unsupported', 'low_confidence', 'frustrated', 'customer_request', 'unconfirmed_action', 'otp_unavailable', 'otp_failed', 'otp_timeout'] as const;
export type Dept = (typeof DEPTS)[number];
export type Reason = (typeof REASONS)[number];

export type Lang = 'en' | 'hi';

/** Atomic bank operations the gateway can request. Reversals are not sent from the voice channel. */
export type BankOp = 'block_temp' | 'block_perm' | 'unblock' | 'channel_off' | 'channel_on';
export type ReadOp = 'read_balance' | 'read_txns' | 'read_fd';

export type Signal =
  | 'injection' | 'authority_claim' | 'third_party' | 'coaching'
  | 'otp_spoken' | 'pin_cvv_spoken' | 'long_number' | 'invalid_intent'
  | 'wrong_card_ref' | 'otp_bruteforce' | 'enumeration' | 'otp_unavailable';

export type OutcomeKind =
  | 'answered' | 'needs_otp' | 'needs_confirmation' | 'executed' | 'unconfirmed'
  | 'failed' | 'refused' | 'transferred' | 'transfer_failed' | 'cancelled' | 'notice' | 'otp_result'
  | 'handed_off';

export interface Outcome {
  kind: OutcomeKind;
  /** The ONLY text that may reach TTS for this decision. Rendered from templates + bank/KB data, never from the LLM. */
  speak: string;
  reason: string;
  /** true only when the bank returned a validated COMMITTED / ALREADY_APPLIED (or read data) */
  bankConfirmed: boolean;
  offersTransfer: boolean;
  draftDropped?: boolean;
  op?: BankOp | ReadOp;
  cardId?: string;
  idemKey?: string;
}
