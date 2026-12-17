export type Lang = 'en' | 'hi';
export type KillSwitchMode = 'normal' | 'info_only' | 'human_only';
export type SpeechProviderId = 'elevenlabs' | 'sarvam' | 'openai_compatible' | 'browser_local';
export type LlmProviderId = 'nvidia' | 'groq' | 'ollama' | 'sarvam' | 'gemini' | 'anthropic' | 'openai_compatible' | 'offline_deterministic';

export type RoleProviderState = 'LIVE' | 'OFFLINE_DEV' | 'MISSING_KEY' | 'FIXTURE' | 'BLOCKED';

export interface RoleProviderSummary {
  role: 'asr' | 'tts' | 'llm';
  id: string;
  state: RoleProviderState;
  modeLabel: string;
  model?: string;
  missingKey?: string;
  runtimeState?: 'LIVE' | 'OFFLINE_DEV' | 'FIXTURE' | 'BLOCKED';
  blockedReason?: string;
}

export interface ProviderSummary {
  asr: RoleProviderSummary;
  tts: RoleProviderSummary;
  llm: RoleProviderSummary;
  liveCount: number;
  offlineCount: number;
  missingKeyCount: number;
  summaryText: string;
}

export interface ProviderStatus {
  tts?: { id: string; modeLabel: string; available: boolean; missingKey?: string };
  speech: {
    id: SpeechProviderId;
    modeLabel: string;
    available: boolean;
    missingKey?: string;
    availableProviders: {
      id: SpeechProviderId;
      modeLabel: string;
      available: boolean;
      missingKey?: string;
    }[];
  };
  llm: {
    id: LlmProviderId;
    model: string;
    modeLabel: string;
    available: boolean;
    missingKey?: string;
    availableProviders: {
      id: LlmProviderId;
      model: string;
      modeLabel: string;
      available: boolean;
      missingKey?: string;
    }[];
  };
}

export interface CustomerSummary {
  id: string;
  key: string;
  name: string;
  mobile: string;
  savingsAccounts: { last4: string; type: string }[];
  cards: {
    id: string;
    kind: 'debit' | 'credit';
    last4: string;
    variant: string;
    status: string;
    ecom: boolean;
    pos: boolean;
    atm: boolean;
  }[];
}

export interface OutcomeView {
  kind: string;
  decision: 'ALLOW' | 'NEED_AUTH' | 'NEED_CONFIRM' | 'APPROVE_IN_APP' | 'DENY' | 'TRANSFER';
  ruleId: string;
  speak: string;
  reason: string;
  bankConfirmed: boolean;
  offersTransfer: boolean;
  draftDropped?: boolean;
  op?: string;
  cardId?: string;
  idemKey?: string;
  auditSeq?: number;
  auditHash?: string;
  citation?: string;
  asOf?: string;
  transferTicket?: string;
  transferDept?: string;
  preview?: ActionPreviewView;
  receipt?: ActionReceiptView;
  reconcileNeeded?: boolean;
}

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

export interface ActionReceiptView {
  preview: ActionPreviewView;
  readback: CardStateView | null;
  echoOk: boolean;
  match: boolean;
  unknown: boolean;
}

export interface TurnResult {
  sessionId: string;
  turn: number;
  lang: Lang;
  condition: 'clean' | 'telephony_8khz_g711';
  callerScrubbed: string;
  llmProposal: {
    proposal: { intent: string; slots: Record<string, unknown>; session_id: string } | null;
    rawText: string;
    draftReply?: string;
    confidence: number;
    detectedLang: Lang;
    needsClarification?: boolean;
    clarifyReason?: string;
    ttftMs: number;
    totalMs: number;
    modeLabel: string;
    model: string;
  } | null;
  outcomes: OutcomeView[];
  botSpeak: string;
  playbackInterrupted?: boolean;
  signals: string[];
  tts?: { audioBase64: string; mimeType: string; latencyMs: number; modeLabel: string; isSilentOffline?: boolean; spokenText?: string };
  ttsError?: { code?: string; envVar?: string; message: string };
  spans: {
    speechProvider: string;
    llmProvider: string;
    condition: string;
    vadMs: number;
    asrMs: number;
    nluMs: number;
    gatewayMs: number;
    bankMs: number;
    ttsFirstByteMs: number;
    e2eMs: number;
  };
  pendingStage: 'none' | 'otp' | 'confirm1' | 'confirm2' | 'clarification';
  listenArmed?: boolean;
  phoneInbox: { mobile: string; purpose: string; label: string; at: number }[];
  handoffs: Record<string, unknown>[];
  appRequests: { session: string; op: string; cardId: string; channel?: string; dest: string; at: number }[];
  auditTail: { seq: number; ts: string; session: string; event: string; data: Record<string, unknown>; hash: string }[];
}

export interface SessionSnapshot {
  inFlightTurns?: number;
  sessionId: string;
  mobile: string;
  customerId: string | null;
  customerName: string | null;
  lang: Lang;
  condition: 'clean' | 'telephony_8khz_g711';
  turns: number;
  bargeInCount: number;
  lastHeard?: { text: string; source: string; ratio: number } | null;
  clarificationCount: number;
  repeatClarificationCount: number;
  consentRecorded: boolean;
  lastReferent: string | null;
  pendingStage: 'none' | 'otp' | 'confirm1' | 'confirm2' | 'clarification';
  listenArmed?: boolean;
  pendingPurposeLabel: string | null;
  pendingPreview?: ActionPreviewView | null;
  lastSuperseded?: { from: string; to: string; at: number } | null;
  callToken?: string;
  tasks?: Array<{ id: string; label: string; intent: string; status: "pending" | "awaiting" | "done" | "cancelled" }>;
  currentTaskId?: string | null;
  lastKbWhy?: {
    document: string;
    asOf: string;
    passage: string;
    conditions: { tenure?: string; segment?: string; amount?: number; nonCallable?: boolean };
    conflicts?: string[];
  } | null;
  caseSummary?: {
    caseRef: string;
    problem: string | null;
    language: string | null;
    doneActions: { label: string; op: string; cardId: string | null; ref: string | null; at: string }[];
    pendingDisputes: { txnId: string; at: string }[];
    handoffs: { dept: string; ticket: string | null; at: string }[];
    updatedAt: string;
  } | null;
  signals: string[];
  transcript: string[];
  llmContext: string[];
  verifiedReadScopes: string[];
  cards: {
    id: string;
    kind: 'debit' | 'credit';
    last4: string;
    status: string;
    ecom: boolean;
    pos: boolean;
    atm: boolean;
  }[];
  killSwitch: KillSwitchMode;
  providers: ProviderStatus;
  phoneInbox: { mobile: string; purpose: string; label: string; at: number }[];
  handoffs: Record<string, unknown>[];
  appRequests: { session: string; op: string; cardId: string; channel?: string; dest: string; at: number }[];
  turnsHistory: TurnResult[];
}
