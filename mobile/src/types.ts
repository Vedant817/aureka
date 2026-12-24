export type Lang = 'en' | 'hi';

export interface CardStateView {
  status: string;
  ecom: boolean;
  pos: boolean;
  atm: boolean;
}

export interface ActionPreviewView {
  cardKind: string;
  last4: string;
  op: string;
  channel?: string;
  before: CardStateView;
  after: CardStateView;
}

export interface CustomerSummary {
  id: string;
  name: string;
  mobile: string;
  cards: Array<{
    id: string;
    kind: 'debit' | 'credit';
    last4: string;
    variant: string;
    status: string;
    ecom: boolean;
    pos: boolean;
    atm: boolean;
  }>;
}

export interface OutcomeView {
  kind: string;
  decision: 'ALLOW' | 'NEED_AUTH' | 'NEED_CONFIRM' | 'APPROVE_IN_APP' | 'DENY' | 'TRANSFER';
  ruleId: string;
  speak: string;
  reason: string;
  bankConfirmed: boolean;
  offersTransfer: boolean;
  otpAttemptsLeft?: number;
  citation?: string;
  asOf?: string;
  transferDept?: string;
  transferTicket?: string;
}

export interface TtsPayload {
  audioBase64: string;
  mimeType: string;
  latencyMs: number;
  modeLabel: string;
  isSilentOffline?: boolean;
  spokenText?: string;
}

export interface TurnResult {
  sessionId: string;
  turn: number;
  lang: Lang;
  callerScrubbed: string;
  outcomes: OutcomeView[];
  botSpeak: string;
  signals: string[];
  tts?: TtsPayload;
  pendingStage: 'none' | 'otp' | 'confirm1' | 'confirm2' | 'clarification';
  phoneInbox: Array<{ mobile: string; purpose: string; label: string; at: number }>;
  llmProposal?: {
    proposal: { intent: string; slots: Record<string, unknown> } | null;
    offTopic?: boolean;
    needsClarification?: boolean;
    totalMs: number;
    modeLabel: string;
  } | null;
}

export interface SessionSnapshot {
  sessionId: string;
  mobile: string;
  customerId: string | null;
  customerName: string | null;
  lang: Lang;
  turns: number;
  pendingStage: 'none' | 'otp' | 'confirm1' | 'confirm2' | 'clarification';
  pendingPurposeLabel: string | null;
  pendingPreview?: ActionPreviewView | null;
  callToken?: string;
  transcript: string[];
  cards: Array<{
    id: string;
    kind: 'debit' | 'credit';
    last4: string;
    status: string;
    ecom: boolean;
    pos: boolean;
    atm: boolean;
  }>;
  phoneInbox: Array<{ mobile: string; purpose: string; label: string; at: number }>;
  turnsHistory: TurnResult[];
}
