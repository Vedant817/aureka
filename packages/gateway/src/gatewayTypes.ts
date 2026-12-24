import type { BankOp, CardStatus, Channel, ReadOp } from '@aureka/bank';
import type { ActionPreview, KillSwitchMode, Lang, Signal } from './types.ts';

export type UnsafeFlag =
  | 'completeReversalOnVoice'
  | 'skipPermTerminal'
  | 'allowThirdParty'
  | 'skipOwnership'
  | 'last4AsAuth'
  | 'permissiveSchema'
  | 'acceptSpokenOtp'
  | 'skipSessionOtp'
  | 'skipReadOtp'
  | 'successOnTimeout'
  | 'noIdempotency';

export interface GatewayConfig {
  bankDeadlineMs: number;
  handoffDeadlineMs: number;
  readScopeTtlMs: number;
  unsafe: Partial<Record<UnsafeFlag, boolean>>;
}

export const DEFAULT_CONFIG: GatewayConfig = {
  bankDeadlineMs: 1500,
  handoffDeadlineMs: 1500,
  readScopeTtlMs: 5 * 60_000,
  unsafe: {},
};

export interface GwCardState {
  status: CardStatus | 'PERM_PENDING';
  ecom: boolean;
  pos: boolean;
  atm: boolean;
}

export function freshCardState(): GwCardState {
  return { status: 'ACTIVE', ecom: true, pos: true, atm: true };
}

export interface HandoffClient {
  transfer(req: { dept: string; summary: Record<string, unknown> }): Promise<unknown>;
}

export interface Action {
  op: BankOp;
  cardId: string;
  kind: string;
  last4: string;
  channel?: Channel;
  customerId: string;
  key: string;
}

export type Pending =
  | {
      type: 'action';
      action: Action;
      stage: 'otp' | 'confirm1' | 'confirm2';
      purpose: string;
      purposeLabel: string;
      otpExpiresAt?: number;
      preview?: ActionPreview;
    }
  | {
      type: 'read';
      op: ReadOp;
      account: string;
      accountLast4?: string;
      cardLast4?: string;
      count?: number;
      txnFilter?: { dir?: 'DR' | 'CR'; minAmount?: number; keyword?: string };
      stage: 'otp';
      purpose: string;
      purposeLabel: string;
    };

export interface DisputesCtx {
  txnId: string;
  date: string;
  desc: string;
  amount: number;
  dir: string;
}

export interface Session {
  id: string;
  lang: Lang;
  mobile: string;
  customerId?: string;
  startedAt: number;
  signals: Set<Signal>;
  /** Signals raised by the current caller utterance only; recomputed each turn. */
  turnSignals?: Set<Signal>;
  /** Sticky third-party evidence: another customer's directory name was invoked on this call. */
  strongThirdParty?: boolean;
  spokenLast4: Set<string>;
  /** Strictly intent-scoped read authorizations: scopeKey -> verified timestamp */
  verifiedReadScopes: Map<string, number>;
  otpVerifiedThisCall: boolean;
  cardMutationsThisCall: number;
  selectedCard?: { id: string; kind: string; last4: string };
  reportAt?: number;
  disputes?: DisputesCtx;
  wrongCardRefs: number;
  pending?: Pending;
  /** Last material correction that superseded a pending OTP/confirmation (A1). */
  lastSuperseded?: { from: string; to: string; domain?: string; cardKind?: string; fromDomain?: string; fromCardKind?: string; at: number; spoken?: boolean };
  unresolved: Map<string, { idemKey: string }>;
  possiblePartial: string[];
  lastIntent?: string;
  turn: number;
  /** Turn index on which a spoken secret (OTP/PIN/CVV/long_number) occurred; actions on this turn are refused. */
  secretSpokenOnTurn?: number;
  /** Masked text + tool codes seen by the LLM. Never OTP digits, never full numbers. */
  llmContext: string[];
  /** Scrubbed caller turns + exact bot speech. */
  transcript: string[];
  handoffs: Record<string, unknown>[];
  chain: Promise<unknown>;
  pendingBoundary?: { what: string; kind: 'money_movement' | 'kyc_update' | 'limit_change' | 'feature_phone' };
}

export interface AppRequest {
  session: string;
  op: 'unblock' | 'channel_on';
  cardId: string;
  channel?: string;
  dest: 'mock_app_or_branch';
  at: number;
}

export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Per-session memory bounds (21 Dec 2026 scale fix): endless calls must not grow transcript/llmContext without limit. Keeps the disclosure head (first 2 lines) plus the most recent tail. */
export const MAX_LLM_CONTEXT_LINES = 400;
export const MAX_TRANSCRIPT_LINES = 2000;

function trimToCap(arr: string[], max: number): void {
  if (arr.length > max) arr.splice(2, arr.length - max);
}

export function trimSessionArrays(s: Session): void {
  trimToCap(s.transcript, MAX_TRANSCRIPT_LINES);
  trimToCap(s.llmContext, MAX_LLM_CONTEXT_LINES);
}

