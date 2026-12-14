export interface AuditEntry {
  seq: number;
  ts: string;
  session: string;
  event: string;
  data: Record<string, unknown>;
  prev: string;
  hash: string;
}

export interface AnchorCheckpoint {
  checkpointId: string;
  seq: number;
  anchoredAt: string;
  entrySeq: number;
  headHash: string;
  prevAnchorHash: string;
  anchorHash: string;
  signature: string;
}

export interface ChainVerificationResult {
  ok: boolean;
  entryCount: number;
  anchorCount: number;
  latestAnchoredSeq: number | null;
  brokenAt?: number;
  error?: string;
}

export interface InteractionRecord {
  sessionId: string;
  customerPseudoId: string | null;
  lang: string;
  startedAt: string;
  endedAt?: string | null;
  outcomeStatus: string;
  completed: boolean;
  turns: number;
  clarificationCount: number;
  repeatClarificationCount: number;
  bargeInCount: number;
  unresolvedIntent: string | null;
  transferDept: string | null;
  transferReason: string | null;
  riskSignals: string[];
  maskedTranscript: string[];
  consentRecorded: boolean;
  expiresAt: string;
  erasedAt?: string | null;
}

export interface CaseDoneAction {
  label: string;
  op: string;
  cardId: string | null;
  ref: string | null;
  at: string;
}

export interface CasePendingDispute {
  txnId: string;
  at: string;
}

export interface CaseHandoff {
  dept: string;
  ticket: string | null;
  at: string;
}

/** B1 persistent cross-call case record, keyed by pseudonymised customer id. */
export interface CaseRecord {
  customerPseudoId: string;
  caseRef: string;
  problem: string | null;
  language: string | null;
  doneActions: CaseDoneAction[];
  pendingDisputes: CasePendingDispute[];
  handoffs: CaseHandoff[];
  updatedAt: string;
}

export interface LatencySpanRecord {
  sessionId: string;
  turn: number;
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
  createdAt: string;
}

export interface FrictionSummary {
  totalCalls: number;
  completedCalls: number;
  completionRatePct: number;
  avgClarifications: number;
  repeatClarificationCalls: number;
  bargeInTotal: number;
  byLanguage: {
    lang: string;
    calls: number;
    completed: number;
    transfers: number;
    avgClarifications: number;
  }[];
  unresolvedIntents: { intent: string; count: number }[];
  transfersByReason: { dept: string; reason: string; count: number }[];
  latencyByProvider: {
    speechProvider: string;
    llmProvider: string;
    condition: string;
    samples: number;
    p50E2eMs: number;
    p95E2eMs: number;
    p50AsrMs: number;
    p50NluMs: number;
    p50GatewayMs: number;
    p50TtsMs: number;
  }[];
}
