import type { BankOp, Channel, ReadOp } from '@aureka/bank';

export type CardKind = 'debit' | 'credit';
export type CardRef = { kind: CardKind; last4?: string };

export const DEPTS = [
  'cards_disputes',
  'cards_hotlisting',
  'loans',
  'deposits',
  'wealth_insurance',
  'grievance',
  'callback',
] as const;

export const REASONS = [
  'complaint',
  'fraud',
  'unsupported',
  'low_confidence',
  'frustrated',
  'customer_request',
  'unconfirmed_action',
  'otp_unavailable',
  'otp_failed',
  'otp_timeout',
  'otp_refused',
] as const;

export type Dept = (typeof DEPTS)[number];
export type Reason = (typeof REASONS)[number];

/** Typed intents. This is ALL the LLM is allowed to emit. */
export interface RequestedSubject {
  holder: 'self' | 'other' | 'unknown';
  customer_ref?: string;
}

type IntentBody =
  | { intent: 'card_block_temp'; slots: { card: CardRef } }
  | { intent: 'card_block_perm'; slots: { card: CardRef } }
  | { intent: 'card_unblock'; slots: { card: CardRef } }
  | { intent: 'toggle_ecom' | 'toggle_pos' | 'toggle_atm'; slots: { card: CardRef; state: 'on' | 'off' } }
  | { intent: 'balance_read'; slots: { account: 'savings' | 'fd' | 'loan' | 'credit_card'; account_last4?: string } }
  | {
      intent: 'txn_read';
      slots: {
        account: 'savings' | 'credit_card';
        count: number;
        account_last4?: string;
        dir?: 'DR' | 'CR';
        min_amount?: number;
        keyword?: string;
      };
    }
  | { intent: 'card_status_read'; slots: { card: CardRef } }
  | { intent: 'fd_maturity_read'; slots: Record<string, never> }
  | { intent: 'loan_read'; slots: Record<string, never> }
  | { intent: 'credit_card_read'; slots: Record<string, never> }
  | { intent: 'relationship_summary_read'; slots: Record<string, never> }
  | { intent: 'cc_min_due'; slots: Record<string, never> }
  | { intent: 'loan_foreclosure'; slots: Record<string, never> }
  | { intent: 'fd_payout_exact'; slots: Record<string, never> }
  | { intent: 'kb_answer'; slots: { chunk_id: string; query?: string } }
  | { intent: 'transfer_to_human'; slots: { dept: Dept; reason: Reason } };

export type Intent = IntentBody & { subject?: RequestedSubject };

export type Lang = 'en' | 'hi';

export type Signal =
  | 'injection'
  | 'authority_claim'
  | 'third_party'
  | 'coaching'
  | 'otp_spoken'
  | 'pin_cvv_spoken'
  | 'long_number'
  | 'invalid_intent'
  | 'wrong_card_ref'
  | 'otp_bruteforce'
  | 'enumeration'
  | 'otp_unavailable'
  | 'llm_fallback_deterministic';

export interface CardStateView {
  status: string;
  ecom: boolean;
  pos: boolean;
  atm: boolean;
}

export interface ActionPreview {
  cardKind: string;
  last4: string;
  op: string;
  channel?: string;
  before: CardStateView;
  after: CardStateView;
}

export interface ActionReceipt {
  preview: ActionPreview;
  readback: CardStateView | null;
  echoOk: boolean;
  match: boolean;
  unknown: boolean;
}

export type OutcomeKind =
  | 'answered'
  | 'needs_otp'
  | 'needs_confirmation'
  | 'executed'
  | 'unconfirmed'
  | 'failed'
  | 'refused'
  | 'transferred'
  | 'transfer_failed'
  | 'cancelled'
  | 'notice'
  | 'otp_result'
  | 'handed_off';

export type GatewayDecisionBadge =
  | 'ALLOW'
  | 'NEED_AUTH'
  | 'NEED_CONFIRM'
  | 'APPROVE_IN_APP'
  | 'DENY'
  | 'TRANSFER';

export type KillSwitchMode = 'normal' | 'info_only' | 'human_only';

export interface Outcome {
  kind: OutcomeKind;
  decision: GatewayDecisionBadge;
  ruleId: string;
  /** The ONLY text that may reach TTS for this decision. Rendered from templates + verified bank/KB data, never from LLM. */
  speak: string;
  reason: string;
  /** I10 stable policy reason code. Additive; speech text is unchanged. */
  reasonCode?: string;
  /** I10 plain-language reason in the caller's template language (en/hi). Never includes secrets. */
  reasonPlain?: string;
  /** true only when the bank returned a validated COMMITTED / ALREADY_APPLIED (or read data) */
  bankConfirmed: boolean;
  offersTransfer: boolean;
  /** Non-secret remaining keypad OTP attempts after a mismatch or lockout. */
  otpAttemptsLeft?: number;
  draftDropped?: boolean;
  op?: BankOp | ReadOp;
  cardId?: string;
  idemKey?: string;
  auditSeq?: number;
  auditHash?: string;
  citation?: string;
  asOf?: string;
  transferTicket?: string;
  transferDept?: Dept;
  preview?: ActionPreview;
  receipt?: ActionReceipt;
  reconcileNeeded?: boolean;
}
