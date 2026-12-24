import type { AuditLog, CaseRecord, LatencySpanRecord, PgAuditStore, SqliteAuditAndFrictionStore } from '@aureka/audit';
import type { SqliteMockBank } from '@aureka/bank';
import type { ActionPreview, Gateway, GatewayConfig, KillSwitchMode, Lang, Outcome, Phone, Session, Signal } from '@aureka/gateway';
import type { KbAnswerResult, KbChunk, KbDialogueContext, KbProvenance, KbWhy } from '@aureka/kb';
import type { LlmProviderId, ProposerContext, ProposerResult, ProviderModeLabel, SpeechProviderId, SttResult, TtsResult } from './interfaces.ts';
import type { CallerLang } from './languageSwitch.ts';
import type { CallbackRequestRecord, IvrState } from './ivrMenu.ts';
import type { FullBankAdapter } from './bankAdapter.ts';
import type { SessionLeaseStore } from './sharedSessionStore.ts';

export interface KbStorePort {
  listChunks(): KbChunk[];
  answer(query: string, context?: KbDialogueContext): KbAnswerResult;
  getProvenance(): KbProvenance;
}

export interface ProviderStatusSnapshot {
  tts?: { id: string; modeLabel: ProviderModeLabel; available: boolean; missingKey?: string };
  speech: {
    id: SpeechProviderId;
    modeLabel: ProviderModeLabel;
    available: boolean;
    missingKey?: string;
    availableProviders: {
      id: SpeechProviderId;
      modeLabel: ProviderModeLabel;
      available: boolean;
      missingKey?: string;
    }[];
  };
  llm: {
    id: LlmProviderId;
    model: string;
    modeLabel: ProviderModeLabel;
    available: boolean;
    missingKey?: string;
    availableProviders: {
      id: LlmProviderId;
      model: string;
      modeLabel: ProviderModeLabel;
      available: boolean;
      missingKey?: string;
    }[];
  };
}

export interface TurnResult {
  timingEvidence?: { bank: string; vad: string; ttsFirstByte: string; e2e: string };
  sessionId: string;
  turn: number;
  lang: Lang;
  condition: 'clean' | 'telephony_8khz_g711';
  callerScrubbed: string;
  callerLang?: CallerLang;
  asr?: SttResult;
  llmProposal: ProposerResult | null;
  outcomes: Outcome[];
  botSpeak: string;
  playbackInterrupted?: boolean;
  signals: Signal[];
  tts?: TtsResult;
  ttsError?: { code?: string; envVar?: string; message: string };
  spans: Omit<LatencySpanRecord, 'sessionId' | 'turn' | 'createdAt'>;
  spanBreakdown?: {
    gatewayInMemoryMs: number;
    auditSqlitePersistMs: number;
    auditAnchorHmacMs: number;
    auditWrites: number;
  };
  pendingStage: 'none' | 'otp' | 'confirm1' | 'confirm2' | 'clarification';
  /** S01 listen-arm gate state at turn completion (voice layer). Optional for older fixtures. */
  listenArmed?: boolean;
  listenArmReason?: string | null;
  phoneInbox: ReturnType<Phone['inbox']['slice']>;
  handoffs: Record<string, unknown>[];
  appRequests: Gateway['appRequests'];
  auditTail: AuditLog['entries'];
}

export interface SessionSnapshot {
  inFlightTurns?: number;
  sessionId: string;
  mobile: string;
  customerId: string | null;
  customerName: string | null;
  lang: Lang;
  callerLang?: CallerLang;
  simpleLanguage?: boolean;
  ivrActive?: boolean;
  callbackRequests?: CallbackRequestRecord[];
  trustedPersonConsent?: TrustedPersonConsent | null;
  condition: 'clean' | 'telephony_8khz_g711';
  turns: number;
  bargeInCount: number;
  lastHeard: { text: string; source: string; ratio: number } | null;
  clarificationCount: number;
  repeatClarificationCount: number;
  consentRecorded: boolean;
  lastReferent: DialogueSessionState['lastReferent'];
  verifiedReferent?: DialogueSessionState['verifiedReferent'];
  pendingStage: 'none' | 'otp' | 'confirm1' | 'confirm2' | 'clarification';
  /** S01: server-side listen-arm state. Web should also require this before starting capture/recognition. */
  listenArmed?: boolean;
  listenArmReason?: string | null;
  pendingPurposeLabel: string | null;
  pendingPreview?: ActionPreview | null;
  lastSuperseded?: { from: string; to: string; at: number } | null;
  callToken?: string;
  caseSummary?: CaseRecord | null;
  tasks?: Array<{ id: string; label: string; intent: string; status: TaskItem['status'] }>;
  currentTaskId?: string | null;
  lastKbWhy?: KbWhy | null;
  signals: Signal[];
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
  providers: ProviderStatusSnapshot;
  phoneInbox: Phone['inbox'];
  handoffs: Record<string, unknown>[];
  appRequests: Gateway['appRequests'];
  turnsHistory: TurnResult[];
}

export interface TaskItem {
  id: string;
  label: string;
  intent: string;
  status: 'pending' | 'awaiting' | 'done' | 'cancelled';
  proposal: NonNullable<ProposerResult['proposal']>;
}

export interface DialogueSessionState {
  gwSession: Session;
  simpleLanguage: boolean;
  callerLang: CallerLang;
  lastApprovedSpeak: string;
  ivr: IvrState | null;
  callbackRequests: CallbackRequestRecord[];
  trustedPersonConsent: TrustedPersonConsent | null;
  lastKbWhy: KbWhy | null;
  callToken: string;
  caseRecord: CaseRecord | null;
  welcomePending: boolean;
  /** Cycle 23: prior case history is disclosed only after a fresh verification
   * outcome in THIS call (never on caller-ID match alone). */
  verifiedThisCall: boolean;
  /** Cycle 26: dispute ids erased mid-call; filtered from snapshot surfaces
   * (incl. historical audit tails on later turns) for the call's lifetime. */
  erasedTxnIds: string[];
  tasks: TaskItem[];
  currentTaskId: string | null;
  lang: Lang;
  condition: 'clean' | 'telephony_8khz_g711';
  startedIso: string;
  endedIso: string | null;
  kbContext: KbDialogueContext;
  lastReferent: ProposerContext['lastReferent'];
  /** B04: referent verified by a completed read/execution on this call only. */
  verifiedReferent: Exclude<ProposerContext['verifiedReferent'], undefined>;
  pendingClarification: {
    clarifyReason: string;
    originalUtterance: string;
  } | null;
  /** S01: cloud-ASR listen gate. Starts disarmed; armed when the greeting (which now carries the keypad instruction) is issued; disarmed while an OTP is pending; re-armed only by a later bot turn. */
  listenArmed: boolean;
  listenArmReason: string | null;
  listenDisarmedForOtp: boolean;
  lastBalanceUtterance?: string;
  clarificationCount: number;
  repeatClarificationCount: number;
  lastClarifyReason: string | null;
  bargeInCount: number;
  lastHeard: { text: string; source: string; ratio: number } | null;
  consentRecorded: boolean;
  lastActivityMs: number;
  outcomeStatus: string;
  completed: boolean;
  unresolvedIntent: string | null;
  transferDept: string | null;
  transferReason: string | null;
  turnsHistory: TurnResult[];
}

export const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
export const SESSION_IDLE_TTL_MS = 30 * 60 * 1000;
export const MAX_TURNS_HISTORY = 50;

export interface TrustedPersonConsent {
  consent: true;
  relationship: 'family' | 'caregiver' | 'other';
  recordedAt: string;
  channel: 'voice_disclosed';
}

export const GREETINGS: Record<Lang, string> = {
  en: 'Hello! I am AUreka, AU Small Finance Bank’s AI voice assistant. For your security, this call is recorded and policy-audited. Press 1 for English, or press 2 or speak in Hindi or Hinglish. Please never speak any OTP, PIN or password aloud; use the keypad only.',
  hi: 'Namaste! Main AUreka hoon, AU Small Finance Bank ka AI voice assistant. Aapki suraksha ke liye yeh call record aur audit ki jaati hai. English ke liye 1 dabayein, ya Hindi / Hinglish mein bolna shuru karein. Kripya OTP, PIN ya password bolkar mat bataiye; sirf keypad use kijiye.',
};

/**
 * S01 pre-mute spoken-secret gate (voice/server layer only).
 *
 * Decision for one audio turn before any audio leaves for cloud ASR:
 * - `otp_pending`: OTP outstanding — reject (existing Rule 4 behaviour, wins first).
 * - `not_armed`: the bot has not yet issued the listening instruction for this
 *   window (session created but greeting not yet issued, or an OTP was issued
 *   and no later bot turn has re-armed listen) — reject; audio is NOT sent to ASR.
 * - `allow`: armed and no OTP outstanding — forward to the STT provider.
 *
 * Residual risk (honest): arming flips when the arming bot turn is computed and
 * returned, not when playback finishes in the browser; a caller can still speak
 * a secret during bot speech after arming (barge-in by design listens while
 * the bot speaks). Web wiring done: the client gates capture/recognition on
 * snapshot.listenArmed via BrowserMicVadController.setListenArmed, in
 * addition to the existing pendingStage==='otp' mute; browser_local
 * recognition is gated client-side even though this server gate cannot see
 * that microphone. Do not claim all spontaneous spoken OTPs never reach AI/ASR.
 */

export const MAX_CLARIFICATIONS = 2;


export interface OrchestratorOpts {
  /**
   * Optional concrete mock bank (composition-root convenience). When
   * supplied without `bankAdapter`, it is wrapped via `asFullBankAdapter`.
   * Adapter-only construction is supported: supply `bankAdapter` alone.
   */
  bank?: SqliteMockBank;
  /**
   * I14: full-port adapter (card/read/status + directory/provenance/reset)
   * behind which the whole live path runs. Defaults to a delegating facade
   * over `bank`. Supplying this without `bank` is the contract-split path.
   */
  bankAdapter?: FullBankAdapter;
  kb: KbStorePort;
  auditStore: SqliteAuditAndFrictionStore | PgAuditStore;
  speechProviderId?: SpeechProviderId;
  llmProviderId?: LlmProviderId;
  gatewayConfig?: Partial<GatewayConfig>;
  otpSeed?: string | null;
  now?: () => number;
  /**
   * Shared cross-process session store (21 Dec 2026): when set, dialogue
   * sessions serialize to the store at turn boundaries under a lease lock,
   * so any instance can continue any session (affinity-free routing).
   */
  sharedSessionStore?: import('./sharedSessionStore.ts').SessionLeaseStore;
  instanceId?: string;
}

