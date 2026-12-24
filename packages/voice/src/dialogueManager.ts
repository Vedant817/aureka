import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import {
  AuditLog,
  SqliteAuditAndFrictionStore,
  type CaseRecord,
  type InteractionRecord,
  type LatencySpanRecord,
  type PgAuditStore,
} from '@aureka/audit';
import { SqliteMockBank, type BankCustomer } from '@aureka/bank';
import { buildAgentAssist } from './agentAssist.ts';
import { asFullBankAdapter, type FullBankAdapter } from './bankAdapter.ts';
import { concatWavBase64, splitSentences, synthesizeSentenceChunks } from './ttsChunking.ts';
import { type KbAnswerResult, type KbChunk, type KbDialogueContext, type KbProvenance, type KbWhy } from '@aureka/kb';

/** Structural KB surface the orchestrator needs (SQLite or Postgres store). */
export interface KbStorePort {
  listChunks(): KbChunk[];
  answer(query: string, context?: KbDialogueContext): KbAnswerResult;
  getProvenance(): KbProvenance;
}
import {
  DEFAULT_CONFIG,
  Gateway,
  type ActionPreview,
  MockHandoff,
  OtpService,
  Phone,
  explainPolicyDecision,
  scrub,
  type GatewayConfig,
  type KillSwitchMode,
  type Lang,
  speak,
  type Outcome,
  type Session,
  type Signal,
  trimSessionArrays,
} from '@aureka/gateway';
import {
  ProviderMissingKeyError,
  type LlmProviderId,
  type LlmProposer,
  type ProposerContext,
  type ProposerResult,
  type ProviderModeLabel,
  type SpeechProviderId,
  type StreamingSttProvider,
  type StreamingTtsProvider,
  type SttProvider,
  type SttResult,
  type TtsProvider,
  type TtsResult,
} from './interfaces.ts';
import { createLlmProposer, detectLanguageHeuristic, OfflineDeterministicProposer } from './llmProposers.ts';
import { createSpeechProviders } from './speechProviders.ts';
import { resolveSpeechRoles, SpeechProviderRouter } from './providerRouter.ts';
import {
  deserializeSessionBundle,
  serializeSessionBundle,
  type SessionBundleExtras,
  type SessionLeaseStore,
} from './sharedSessionStore.ts';
import { BankStageTimer } from './bankTiming.ts';
import { UsageBlockedError } from './quotaClient.ts';
import { detectCallerLanguage, isPureLanguageSwitch, languageSwitchGreeting, type CallerLang } from './languageSwitch.ts';
import { isRepeatLastRequest, shortenForSimpleMode, SIMPLE_TTS_RATE } from './simpleMode.ts';
import { callbackRecord, createIvrState, stepIvr, type CallbackRequestRecord, type IvrState } from './ivrMenu.ts';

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

/** Prefix of approved bot speech the caller had reached. Ratio is caller-reported; this does not invent audio. */
export function heardPrefix(full: string, ratio: number): string {
  if (!full || !Number.isFinite(ratio) || ratio <= 0) return '';
  if (ratio >= 1) return full;
  const cut = Math.max(0, Math.min(full.length, Math.floor(full.length * ratio)));
  const slice = full.slice(0, cut);
  const word = slice.lastIndexOf(' ');
  return (word > 12 ? slice.slice(0, word) : slice).trim();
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

interface TaskItem {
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

const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const SESSION_IDLE_TTL_MS = 30 * 60 * 1000;
const MAX_TURNS_HISTORY = 50;

export interface TrustedPersonConsent {
  consent: true;
  relationship: 'family' | 'caregiver' | 'other';
  recordedAt: string;
  channel: 'voice_disclosed';
}

const GREETINGS: Record<Lang, string> = {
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
export type ListenGateDecision = 'allow' | 'otp_pending' | 'not_armed';

export function listenGateDecision(input: { otpPending: boolean; listenArmed: boolean }): ListenGateDecision {
  if (input.otpPending) return 'otp_pending';
  if (!input.listenArmed) return 'not_armed';
  return 'allow';
}

const MAX_CLARIFICATIONS = 2;

/** Cycle 23: only a fresh scoped-read answer or a bank-committed execution in
 * THIS call proves verification. A mock handoff CONNECTED outcome also sets
 * bankConfirmed, so bankConfirmed alone must never unlock case disclosure or
 * the welcome-back greeting. */
export function isFreshVerificationOutcome(o: { kind: string; ruleId?: string }): boolean {
  return o.kind === 'executed' || (o.kind === 'answered' && typeof o.ruleId === 'string' && o.ruleId.startsWith('SCOPED_READ'));
}

/** Cycle 23: a clarification outcome means the task is still waiting for the
 * caller's answer — it must never be settled as cancelled/done. */
export function isClarificationOutcome(o: { ruleId?: string }): boolean {
  return o.ruleId === 'CLARIFICATION_TURN' || o.ruleId === 'KB_CLARIFY_TENURE';
}

/**
 * B5 simple-language mode: verbalise Indian-grouped amounts as
 * lakh/hazaar words ("48,250" -> "48 hazaar 250", "1,80,000" ->
 * "1 lakh 80 hazaar"). Years (1900-2099) and spaced card endings are left
 * untouched so dates and last-4s stay intelligible.
 */
export function indianiseAmounts(text: string): string {
  return text.replace(/\b(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d{4,}(?:\.\d+)?)\b/g, (m, num: string) => {
    const n = Number(num.replace(/,/g, ''));
    // Cycle 23: never change the value presented. Decimals stay verbatim
    // (no rounding), and plain 4-digit runs are far more often card/account
    // endings or years than amounts — only comma-grouped or 5+ digit plain
    // amounts are verbalised.
    if (!Number.isFinite(n) || String(num).includes('.')) return m;
    if (!String(num).includes(',') && n < 10_000) return m;
    if ((n >= 1900 && n <= 2099 && !String(num).includes(','))) return m;
    const parts: string[] = [];
    let rem = Math.trunc(n);
    for (const [mult, label] of [[10_000_000, 'crore'], [100_000, 'lakh'], [1_000, 'hazaar']] as const) {
      if (rem >= mult) {
        const q = Math.floor(rem / mult);
        parts.push(`${q} ${label}`);
        rem -= q * mult;
      }
    }
    if (rem > 0) parts.push(String(rem));
    return parts.join(' ');
  });
}

/** Spaces out 4-digit card/account/loan endings for TTS while preserving amounts, dates, and redactions. */
export function formatTextForTts(text: string): string {
  return text.replace(
    /(\b(?:ending|last[-\s]?4|last\s+(?:four|chaar)\s+digits?|card|account|loan|khata|ank)\b(?:\s+(?:number|no\.?|ending|ki|ka|ke|hai))*\s+)(\d{4})\b/gi,
    (_, prefix: string, digits: string) => `${prefix}${digits.split('').join(' ')}`,
  );
}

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

/**
 * Bound LLM proposer history (20 Dec 2026, context budgeting): gateway
 * llmContext grows per turn and every cloud proposer pays per token.
 * Keep the disclosure head (first lines carry ai_disclosure/consent
 * context) plus the most recent tail, within line/char caps (env
 * AUREKA_LLM_HISTORY_MAX_LINES / _MAX_CHARS). Order preserved; the most
 * recent line always survives.
 */
export function boundLlmHistory(lines: string[], opts: { maxLines?: number; maxChars?: number } = {}): string[] {
  const maxLines = opts.maxLines ?? Math.max(4, Number(process.env.AUREKA_LLM_HISTORY_MAX_LINES ?? 12));
  const maxChars = opts.maxChars ?? Math.max(400, Number(process.env.AUREKA_LLM_HISTORY_MAX_CHARS ?? 4000));
  const totalChars = lines.reduce((n, l) => n + l.length, 0);
  if (lines.length <= maxLines && totalChars <= maxChars) return [...lines];
  const headCount = Math.min(2, lines.length);
  const head = lines.slice(0, headCount);
  const tailIdx: number[] = [];
  let chars = head.reduce((n, l) => n + l.length, 0);
  for (let i = lines.length - 1; i >= headCount; i--) {
    const line = lines[i];
    if (head.length + tailIdx.length + 1 > maxLines) break;
    if (chars + line.length > maxChars && tailIdx.length > 0) break;
    tailIdx.unshift(i);
    chars += line.length;
  }
  const rawLines = [...head];
  for (const i of tailIdx) {
    if (i >= headCount) rawLines.push(lines[i]);
  }
  // Final char-cap enforcement: truncate (never drop the most recent line
  // silently) any line that would blow the payload budget.
  const out: string[] = [];
  let used = 0;
  for (const line of rawLines) {
    const remaining = maxChars - used;
    if (line.length <= remaining) {
      out.push(line);
      used += line.length;
    } else if (remaining >= 100) {
      out.push(line.slice(0, remaining - 3) + '...');
      used = maxChars;
      break;
    } else {
      break;
    }
  }
  return out;
}

export class CallOrchestrator {
  readonly bank: SqliteMockBank | undefined;
  /** The exact adapter instance the gateway was constructed with (I14). */
  readonly bankAdapter: FullBankAdapter;
  readonly kb: KbStorePort;
  readonly auditStore: SqliteAuditAndFrictionStore | PgAuditStore;
  readonly phone: Phone;
  readonly otp: OtpService;
  readonly handoff: MockHandoff;
  readonly audit: AuditLog;
  readonly gw: Gateway;

  private nowFn: () => number;
  private speechProviderId: SpeechProviderId;
  private llmProviderId: LlmProviderId;
  private stt: SttProvider;
  private tts: TtsProvider;
  private router: SpeechProviderRouter;
  private llm: LlmProposer;
  private sessions = new Map<string, DialogueSessionState>();
  private readonly sharedStore: SessionLeaseStore | undefined;
  private readonly leaseOwnerBase: string;
  private leaseSeq = 0;
  private sessionLocks = new Map<string, Promise<unknown>>();
  private activeSessionTurns = new Map<string, number>();
  private bankTimer = new BankStageTimer();

  constructor(opts: OrchestratorOpts) {
    this.bank = opts.bank;
    const fullAdapter = opts.bankAdapter ?? (opts.bank ? asFullBankAdapter(opts.bank) : undefined);
    if (!fullAdapter) {
      throw new Error('CallOrchestrator requires either bank (SqliteMockBank) or a FullBankAdapter (card/read/status + directory/provenance/reset ports)');
    }
    this.bankAdapter = fullAdapter;
    this.kb = opts.kb;
    this.auditStore = opts.auditStore;
    this.nowFn = opts.now ?? (() => Date.now());
    this.phone = new Phone();
    this.otp = new OtpService(opts.otpSeed ?? null, this.nowFn, this.phone);
    this.handoff = new MockHandoff();
    this.audit = this.auditStore.createSyncedAuditLog(this.nowFn, 10);

    const cfg: GatewayConfig = {
      ...DEFAULT_CONFIG,
      ...opts.gatewayConfig,
      unsafe: { ...(opts.gatewayConfig?.unsafe ?? {}) },
    };
    this.gw = new Gateway(
      this.bankTimer.wrap(this.bankAdapter),
      this.handoff,
      this.otp,
      this.audit,
      this.nowFn,
      cfg,
      () => this.bankAdapter.listCustomers(),
      () => this.kb.listChunks(),
    );

    const defaultSpeech: SpeechProviderId =
      ((process.env.SPEECH_PROVIDER || process.env.AUREKA_SPEECH_PROVIDER) as SpeechProviderId | undefined) ??
      'browser_local';
    const defaultLlm: LlmProviderId =
      ((process.env.LLM_PROVIDER || process.env.AUREKA_LLM_PROVIDER) as LlmProviderId | undefined) ??
      'offline_deterministic';

    this.speechProviderId = opts.speechProviderId ?? defaultSpeech;
    this.llmProviderId = opts.llmProviderId ?? defaultLlm;
    const roles = resolveSpeechRoles(this.speechProviderId);
    this.router = new SpeechProviderRouter({ dual: roles.dual, sttId: roles.sttId, ttsId: roles.ttsId });
    this.stt = this.router.sttFor(roles.sttId);
    this.tts = this.router.ttsFor(roles.ttsId);
    this.llm = createLlmProposer(this.llmProviderId);
    this.sharedStore = opts.sharedSessionStore;
    this.leaseOwnerBase = `${opts.instanceId ?? process.env.AUREKA_INSTANCE_ID ?? 'pid'}-${process.pid}`;
  }

  // --- Shared-session helpers (21 Dec 2026): lease + load/save around turns.
  private sessionExtrasFor(st: DialogueSessionState): SessionBundleExtras {
    const sid = st.gwSession.id;
    const otp = this.otp.serializeSession(sid);
    return {
      phoneInbox: this.phone.sliceForSession(sid).inbox,
      otpRecs: otp.recs,
      otpFails: otp.fails,
      otpCounter: otp.counter,
      handoffTransfers: this.handoff.transfers.filter((t) => {
        const summary = t.summary as Record<string, unknown> | undefined;
        return summary?.sessionId === sid || summary?.session === sid;
      }),
    };
  }

  private async saveSessionToStore(st: DialogueSessionState): Promise<void> {
    if (!this.sharedStore) return;
    // Bound blob size: strip per-turn audio (compaction already strips all
    // but the latest turn; serialize none of it).
    const lean: DialogueSessionState = {
      ...st,
      turnsHistory: st.turnsHistory.map((t) => (t.tts?.audioBase64 ? { ...t, tts: { ...t.tts, audioBase64: '' } } : t)),
    };
    await this.sharedStore.save(st.gwSession.id, serializeSessionBundle(lean, this.sessionExtrasFor(st)));
  }

  private async loadSessionFromStore(sessionId: string, force = false): Promise<boolean> {
    if (!this.sharedStore) return false;
    if (!force && this.sessions.has(sessionId)) return true;
    const json = await this.sharedStore.load(sessionId);
    if (!json) return false;
    const bundle = deserializeSessionBundle(json);
    this.phone.restoreSliceForSession(sessionId, bundle.extras.phoneInbox as never);
    this.otp.restoreSession(sessionId, {
      recs: bundle.extras.otpRecs as never,
      fails: bundle.extras.otpFails,
      counter: bundle.extras.otpCounter,
    });
    this.sessions.set(sessionId, bundle.state);
    return true;
  }

  private async acquireLease(sessionId: string, owner: string): Promise<void> {
    const store = this.sharedStore!;
    const deadline = Date.now() + 15000;
    while (!(await store.tryAcquire(sessionId, owner, 15000))) {
      if (Date.now() > deadline) {
        throw new Error(`Session ${sessionId} is locked by another instance (lease timeout)`);
      }
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  getProviderStatus(): ProviderStatusSnapshot {
    const speechIds: SpeechProviderId[] = ['elevenlabs', 'browser_local', 'sarvam', 'openai_compatible'];
    const llmIds: LlmProviderId[] = ['groq', 'nvidia', 'ollama', 'offline_deterministic', 'sarvam', 'gemini', 'anthropic', 'openai_compatible'];
    const sttCheck = this.stt.isAvailable();
    const llmCheck = this.llm.isAvailable();
    return {
      tts: { id: this.tts.id, modeLabel: this.tts.modeLabel, available: this.tts.isAvailable().ok, missingKey: this.tts.isAvailable().missingKey },
      speech: {
        id: this.speechProviderId,
        modeLabel: this.stt.modeLabel,
        available: sttCheck.ok,
        missingKey: sttCheck.missingKey,
        availableProviders: speechIds.map((id) => {
          const { stt } = createSpeechProviders(id);
          const avail = stt.isAvailable();
          return {
            id,
            modeLabel: stt.modeLabel,
            available: avail.ok,
            missingKey: avail.missingKey,
          };
        }),
      },
      llm: {
        id: this.llmProviderId,
        model: this.llm.model,
        modeLabel: this.llm.modeLabel,
        available: llmCheck.ok,
        missingKey: llmCheck.missingKey,
        availableProviders: llmIds.map((id) => {
          try {
          const p = createLlmProposer(id);
          const avail = p.isAvailable();
          return {
            id,
            model: p.model,
            modeLabel: p.modeLabel,
            available: avail.ok,
            missingKey: avail.missingKey,
          };
          } catch {
            return { id, model: 'UNAVAILABLE', modeLabel: 'BLOCKED' as const, available: false, missingKey: 'INVALID_PROVIDER_CONFIGURATION' };
          }
        }),
      },
    };
  }

  setProviders(next: { speechProviderId?: SpeechProviderId; llmProviderId?: LlmProviderId }): ProviderStatusSnapshot {
    if (next.speechProviderId) {
      this.speechProviderId = next.speechProviderId;
      const roles = resolveSpeechRoles(this.speechProviderId);
      this.router = new SpeechProviderRouter({ dual: roles.dual, sttId: roles.sttId, ttsId: roles.ttsId });
      this.stt = this.router.sttFor(roles.sttId);
      this.tts = this.router.ttsFor(roles.ttsId);
    }
    if (next.llmProviderId) {
      this.llmProviderId = next.llmProviderId;
      this.llm = createLlmProposer(next.llmProviderId);
    }
    this.audit.append('SYSTEM', 'providers_switched', {
      speechProvider: this.speechProviderId,
      llmProvider: this.llmProviderId,
      speechMode: this.stt.modeLabel,
      llmMode: this.llm.modeLabel,
    });
    return this.getProviderStatus();
  }

  /** Resets demo state across mock bank cards while preserving audit hash-chain continuity. */
  resetDemoWorld(): void {
    this.bankAdapter.resetDemoState();
    this.gw.cards.clear();
    this.gw.syncInitialCards();
    this.gw.unresolvedActions.clear();
    this.audit.append('SYSTEM', 'demo_world_reset', { at: new Date(this.nowFn()).toISOString() });
  }

  async startCall(opts: {
    callerLine: string;
    lang?: Lang;
    condition?: 'clean' | 'telephony_8khz_g711';
    synthesizeGreeting?: boolean;
    simpleLanguage?: boolean;
    ivr?: boolean;
  }): Promise<{
    snapshot: SessionSnapshot;
    greeting: string;
    tts?: TtsResult;
    ttsError?: { code?: string; envVar?: string; message: string };
  }> {
    this.pruneExpiredSessions();
    const lang: Lang = opts.lang ?? 'en';
    const condition = opts.condition ?? 'clean';
    const gwSession = this.gw.startCall(opts.callerLine, lang);
    const nowMs = this.nowFn();
    const nowIso = new Date(nowMs).toISOString();
    let caseRecord: CaseRecord | null = null;
    if (gwSession.customerId) {
      try {
        caseRecord = this.auditStore.getCase(this.auditStore.pseudonymizeCustomer(gwSession.customerId));
        // Cycle 24: retention is enforced at load too — a case older than the
        // retention window must never be disclosed, even if no purge ran.
        if (caseRecord && nowMs - Date.parse(caseRecord.updatedAt) > RETENTION_MS) caseRecord = null;
      } catch {
        caseRecord = null;
      }
    }
    const state: DialogueSessionState = {
      gwSession,
      simpleLanguage: opts.simpleLanguage === true,
      callerLang: lang,
      lastApprovedSpeak: '',
      ivr: opts.ivr === true ? createIvrState() : null,
      callbackRequests: [],
      trustedPersonConsent: null,
      lastKbWhy: null,
      callToken: randomUUID(),
      caseRecord,
      welcomePending: !!(caseRecord && (caseRecord.doneActions.length > 0 || caseRecord.handoffs.length > 0 || caseRecord.pendingDisputes.length > 0)),
      verifiedThisCall: false,
      erasedTxnIds: [],
      tasks: [],
      currentTaskId: null,
      lang,
      condition,
      startedIso: nowIso,
      endedIso: null,
      kbContext: {},
      lastReferent: null,
      verifiedReferent: null,
      pendingClarification: null,
      listenArmed: false,
      listenArmReason: null,
      listenDisarmedForOtp: false,
      clarificationCount: 0,
      repeatClarificationCount: 0,
      lastClarifyReason: null,
      bargeInCount: 0,
      lastHeard: null,
      consentRecorded: false,
      lastActivityMs: nowMs,
      outcomeStatus: 'active',
      completed: false,
      unresolvedIntent: null,
      transferDept: null,
      transferReason: null,
      turnsHistory: [],
    };
    this.sessions.set(gwSession.id, state);

    const greeting =
      this.gw.killSwitch === 'human_only'
        ? (await this.gw.onLlmIntent(gwSession, {
            intent: 'transfer_to_human',
            slots: { dept: 'grievance', reason: 'customer_request' },
            session_id: gwSession.id,
          })).speak
        : GREETINGS[lang];

    this.audit.append(gwSession.id, 'ai_disclosure_spoken', {
      disclosureSpoken: true,
      consentRecorded: false,
      lang,
      speechMode: this.stt.modeLabel,
      llmMode: this.llm.modeLabel,
    });

    if (this.gw.killSwitch !== 'human_only') {
      gwSession.transcript.push(`bot: ${greeting}`);
      trimSessionArrays(gwSession);
    }

    let tts: TtsResult | undefined;
    let ttsError: { code?: string; envVar?: string; message: string } | undefined;
    if (opts.synthesizeGreeting !== false) {
      const synth = await this.trySynthesize(gwSession.id, greeting, lang);
      tts = synth.tts;
      ttsError = synth.ttsError;
    }

    // S01 listen-arm: the greeting above now carries the keypad-only secret
    // instruction, so listen arms only once that greeting has been issued.
    // Audio posted while the session exists but the greeting is still being
    // synthesized is rejected pre-ASR by handleAudioTurn (LISTEN_NOT_ARMED).
    state.listenArmed = true;
    state.listenArmReason = 'greeting_issued';
    this.audit.append(gwSession.id, 'listen_armed', { reason: 'greeting_issued' });
    if (this.sharedStore) await this.saveSessionToStore(state);

    this.syncInteraction(state);
    return {
      snapshot: this.getSnapshot(gwSession.id),
      greeting,
      tts,
      ...(ttsError ? { ttsError } : {}),
    };
  }

  setLanguage(sessionId: string, lang: Lang): SessionSnapshot {
    const st = this.mustSession(sessionId);
    st.lastActivityMs = this.nowFn();
    st.lang = lang;
    st.gwSession.lang = lang;
    this.audit.append(st.gwSession.id, 'language_selected', { lang, via: 'ui_or_dtmf' });
    this.syncInteraction(st);
    return this.getSnapshot(sessionId);
  }

  async recordBargeIn(
    sessionId: string,
    msToStop?: number,
    heard?: { ratio?: number; source?: string },
  ): Promise<SessionSnapshot> {
    const st = this.mustSession(sessionId);
    st.lastActivityMs = this.nowFn();
    const count = ++st.bargeInCount;
    st.pendingClarification = null;
    const lastBot = [...st.turnsHistory].reverse().find((turn) => !turn.playbackInterrupted)?.botSpeak
      ?? st.gwSession.transcript.find((line) => line.startsWith('bot: '))?.replace(/^bot:\s*/, '') ?? '';
    await this.gw.onInterruption(st.gwSession);
    if (this.sessions.get(sessionId) !== st) throw new Error(`Unknown call session: ${sessionId}`);
    const measured = typeof msToStop === 'number' && Number.isFinite(msToStop) && msToStop >= 0;
    const ratio = typeof heard?.ratio === 'number' && Number.isFinite(heard.ratio) ? Math.min(1, Math.max(0, heard.ratio)) : null;
    const source = heard?.source === 'audio_element' || heard?.source === 'speech_synthesis_clock_estimate' ? heard.source : 'NOT_MEASURED';
    const text = ratio === null ? '' : heardPrefix(lastBot, ratio);
    st.lastHeard = text ? { text, source, ratio: ratio ?? 0 } : null;
    this.audit.append(st.gwSession.id, 'barge_in', {
      count,
      stopLatencyMs: measured ? msToStop : null,
      measurementSource: measured ? 'client_reported' : 'NOT_MEASURED',
      heardSource: source,
      heardRatio: ratio,
      heardText: text || null,
    });
    this.syncInteraction(st);
    return this.getSnapshot(sessionId);
  }

  setSimpleLanguage(sessionId: string, enabled: boolean): void {
    const st = this.mustSession(sessionId);
    st.simpleLanguage = enabled;
    this.audit.append(sessionId, 'simple_language_set', { enabled });
  }

  /**
   * I06 trusted-person handoff. The packet field is written only when consent
   * is explicitly true. A false or missing consent clears the record and does
   * not add the field.
   */
  recordTrustedPersonConsent(
    sessionId: string,
    input: { consented: boolean; relationship?: TrustedPersonConsent['relationship'] },
  ): { recorded: boolean } {
    const st = this.mustSession(sessionId);
    if (input.consented !== true) {
      st.trustedPersonConsent = null;
      this.audit.append(sessionId, 'trusted_person_consent', { consent: false });
      return { recorded: false };
    }
    st.trustedPersonConsent = {
      consent: true,
      relationship: input.relationship ?? 'other',
      recordedAt: new Date(this.nowFn()).toISOString(),
      channel: 'voice_disclosed',
    };
    this.audit.append(sessionId, 'trusted_person_consent', {
      consent: true,
      relationship: st.trustedPersonConsent.relationship,
    });
    this.attachTrustedConsent(st);
    return { recorded: true };
  }

  async endCall(sessionId: string): Promise<void> {
    if (!this.sessions.has(sessionId)) return;
    try {
      await this.withSessionLock(sessionId, async () => {
        const st = this.sessions.get(sessionId);
        if (!st) return;
        await this.gw.onInterruption(st.gwSession);
        await this.finalizeCall(sessionId, st, 'caller_ended');
      });
    } catch (error) {
      if (this.sessions.has(sessionId)) throw error;
    }
  }

  async synthesizeForSession(
    sessionId: string,
    text: string,
  ): Promise<{ tts?: TtsResult; ttsError?: { code?: string; envVar?: string; message: string } }> {
    const st = this.mustSession(sessionId);
    st.lastActivityMs = this.nowFn();
    if (!st.gwSession.transcript.includes(`bot: ${text}`) && !st.turnsHistory.some((turn) => turn.botSpeak === text)) {
      return { ttsError: { code: 'TTS_UNAPPROVED_TEXT', message: 'Only previously approved response text can be replayed.' } };
    }
    return this.trySynthesize(sessionId, text, st.lang);
  }

  /**
   * Streaming replay of approved bot text (Sarvam TTS stream): same
   * approved-text and scrub/redaction guards as synthesizeForSession,
   * chunks forwarded via onChunk as they arrive from the provider.
   * Returns STREAMING_TTS_UNSUPPORTED when the configured provider has
   * no streaming synthesis (callers fall back to whole-clip /tts).
   */
  async streamSynthesizeForSession(
    sessionId: string,
    text: string,
    onChunk: (chunkBase64: string) => void,
  ): Promise<{ mimeType?: string; firstByteMs?: number; latencyMs?: number; spokenText?: string; ttsError?: { code?: string; envVar?: string; message: string } }> {
    const st = this.mustSession(sessionId);
    st.lastActivityMs = this.nowFn();
    if (!st.gwSession.transcript.includes(`bot: ${text}`) && !st.turnsHistory.some((turn) => turn.botSpeak === text)) {
      return { ttsError: { code: 'TTS_UNAPPROVED_TEXT', message: 'Only previously approved response text can be replayed.' } };
    }
    const callerLang = st.callerLang;
    const speechLang = callerLang === 'mr' ? 'mr-IN' : st.lang === 'hi' ? 'hi-IN' : 'en-IN';
    const streamer = this.router.dual
      ? this.router.streamingTtsFor(speechLang)
      : (typeof (this.tts as StreamingTtsProvider).synthesizeStream === 'function' ? (this.tts as StreamingTtsProvider) : null);
    if (!streamer || typeof streamer.synthesizeStream !== 'function') {
      return { ttsError: { code: 'STREAMING_TTS_UNSUPPORTED', message: 'Configured speech provider has no streaming TTS; use whole-clip replay.' } };
    }
    try {
      let safe = scrub(text, { otpOutstanding: false }).text;
      for (const code of this.phone.history) safe = safe.replaceAll(code, '[REDACTED]');
      const spokenText = formatTextForTts(safe);
      const rate = st.simpleLanguage ? SIMPLE_TTS_RATE : undefined;
      if (this.speechProviderId !== 'browser_local') {
        const avail = streamer.isAvailable();
        if (!avail.ok) throw new ProviderMissingKeyError(streamer.id, avail.missingKey ?? 'SARVAM_API_KEY');
      }
      const streamed = await streamer.synthesizeStream(spokenText, {
        lang: speechLang,
        ...(rate !== undefined ? { rate } : {}),
        onChunk,
      });
      return { mimeType: streamed.mimeType, firstByteMs: streamed.firstByteMs, latencyMs: streamed.latencyMs, spokenText };
    } catch (err) {
      if (err instanceof ProviderMissingKeyError) {
        return { ttsError: { code: 'PROVIDER_KEY_MISSING', envVar: err.envVar, message: err.message } };
      }
      return { ttsError: { code: 'TTS_STREAM_FAILED', message: String((err as Error)?.message ?? err).slice(0, 300) } };
    }
  }

  async handleAudioTurn(
    sessionId: string,
    wavBuf: Buffer,
    opts: { vadMs?: number; synthesizeTts?: boolean } = {},
  ): Promise<TurnResult> {
    const revision = this.mustSession(sessionId).bargeInCount;
    return this.withSessionLock(sessionId, async () => {
      const st = this.mustSession(sessionId);
      this.requireCurrentTurn(st, revision);
      this.assertListenAllowed(sessionId, st);
      // Dual-provider STT chain (Sarvam codemix <-> ElevenLabs Scribe):
      // language-aware preference; failure on one falls through to the
      // next. The S01 gate above runs before any provider is consulted.
      const asrLang = st.lang === 'hi' ? 'hi-IN' : 'en-IN';
      const preferredStt = this.router.dual ? [this.stt, ...this.router.sttChain(asrLang)] : [this.stt];
      const sttChain = preferredStt.filter(
        (p, i, arr) => arr.findIndex((q) => q.id === p.id) === i && p.isAvailable().ok,
      );
      if (sttChain.length === 0) {
        const avail = this.stt.isAvailable();
        throw new ProviderMissingKeyError(this.stt.id, avail.missingKey ?? 'SARVAM_API_KEY');
      }
      let asr: Awaited<ReturnType<SttProvider['transcribe']>> | null = null;
      let lastSttErr: unknown = null;
      for (let i = 0; i < sttChain.length; i++) {
        const provider = sttChain[i];
        try {
          asr = await provider.transcribe(wavBuf, { lang: asrLang, mode: 'codemix' });
          if (i > 0) {
            this.audit.append(sessionId, 'provider_fallback', {
              role: 'stt',
              from: sttChain[0].id,
              to: provider.id,
              lang: asrLang,
            });
          }
          break;
        } catch (err) {
          lastSttErr = err;
          if (i < sttChain.length - 1) {
            this.audit.append(sessionId, 'provider_attempt_failed', {
              role: 'stt',
              provider: provider.id,
              next: sttChain[i + 1].id,
              error: String((err as Error)?.message ?? err).slice(0, 160),
            });
          }
        }
      }
      if (!asr) throw lastSttErr ?? new ProviderMissingKeyError(this.stt.id, 'SARVAM_API_KEY');
      return this.handleTextTurnLocked(sessionId, asr.transcript, revision, {
        asr,
        vadMs: opts.vadMs ?? 0, // No VAD observation supplied: do not invent a hangover measurement.
        synthesizeTts: opts.synthesizeTts,
      });
    });
  }

  private assertListenAllowed(sessionId: string, st: DialogueSessionState): void {
    // S01 gate: evaluated before provider availability and before any STT call,
    // so a rejected turn's audio never reaches cloud ASR for this session.
    const gate = listenGateDecision({
      otpPending: st.gwSession.pending?.stage === 'otp',
      listenArmed: st.listenArmed,
    });
    if (gate === 'otp_pending') throw new Error('OTP_PENDING_AUDIO_BLOCKED: use the secure keypad; audio was not sent to ASR.');
    if (gate === 'not_armed') {
      this.audit.append(sessionId, 'audio_turn_rejected_listen_not_armed', {
        reason: st.listenArmReason ?? 'never_armed',
        speechProvider: this.speechProviderId,
      });
      throw new Error('LISTEN_NOT_ARMED: bot has not issued the listening instruction yet; audio was not sent to ASR.');
    }
  }

  /**
   * Streaming audio turn (Sarvam realtime STT): partials surface via
   * onPartial as they arrive (UI/barge-in hooks); the final transcript
   * drives the normal locked turn path. Falls back to an explicit error
   * when the configured provider has no streaming transcription.
   */
  async handleAudioStream(
    sessionId: string,
    chunks: AsyncIterable<Buffer>,
    opts: { synthesizeTts?: boolean; onPartial?: (text: string) => void; expectedDurationSec?: number } = {},
  ): Promise<TurnResult> {
    const revision = this.mustSession(sessionId).bargeInCount;
    return this.withSessionLock(sessionId, async () => {
      const st = this.mustSession(sessionId);
      this.requireCurrentTurn(st, revision);
      this.assertListenAllowed(sessionId, st);
      const streamer = this.router.dual
        ? this.router.streamingSttFor(st.lang === 'hi' ? 'hi-IN' : 'en-IN')
        : (typeof (this.stt as StreamingSttProvider).transcribeStream === 'function' ? (this.stt as StreamingSttProvider) : null);
      if (!streamer || typeof streamer.transcribeStream !== 'function') {
        throw new Error('STREAMING_STT_UNSUPPORTED: configured STT provider has no streaming transcription');
      }
      const avail = streamer.isAvailable();
      if (!avail.ok) {
        throw new ProviderMissingKeyError(streamer.id, avail.missingKey ?? 'SARVAM_API_KEY');
      }
      const streamed = await streamer.transcribeStream(chunks, {
        lang: st.lang === 'hi' ? 'hi-IN' : 'en-IN',
        mode: 'codemix',
        expectedDurationSec: opts.expectedDurationSec,
        onPartial: opts.onPartial,
      });
      const asr = {
        transcript: streamed.transcript,
        langDetected: streamed.langDetected,
        latencyMs: streamed.latencyMs,
        modeLabel: this.stt.modeLabel,
      };
      return this.handleTextTurnLocked(sessionId, asr.transcript, revision, {
        asr,
        vadMs: 0,
        synthesizeTts: opts.synthesizeTts,
      });
    });
  }

  async handleTextTurn(
    sessionId: string,
    rawText: string,
    opts: { asr?: SttResult; vadMs?: number; synthesizeTts?: boolean; injectWrongProposal?: boolean } = {},
  ): Promise<TurnResult> {
    const revision = this.mustSession(sessionId).bargeInCount;
    return this.withSessionLock(sessionId, () => this.handleTextTurnLocked(sessionId, rawText, revision, opts));
  }

  private async handleTextTurnLocked(
    sessionId: string,
    rawText: string,
    revision: number,
    opts: { asr?: SttResult; vadMs?: number; synthesizeTts?: boolean; injectWrongProposal?: boolean } = {},
  ): Promise<TurnResult> {
    const st = this.mustSession(sessionId);
    this.requireCurrentTurn(st, revision);
    const s = st.gwSession;
    st.lastActivityMs = this.nowFn();
    this.markConsentOnContinuation(st, 'voice_utterance');

    const tTotal0 = performance.now();
    const vadMs = opts.vadMs ?? 0;
    const asrMs = opts.asr?.latencyMs ?? 0;
    const m0 = this.audit.getSessionMetrics(s.id);

    // Update detected call language heuristically when caller switches language mid-call.
    // Gateway templates remain en/hi. callerLang can be mr without touching auth or case.
    const detected = detectLanguageHeuristic(rawText, st.lang);
    if (detected !== st.lang) {
      st.lang = detected;
      s.lang = detected;
    }
    const previousCaller = st.callerLang;
    const callerDetected = detectCallerLanguage(rawText, st.callerLang);
    const languageSwitched = callerDetected !== previousCaller;
    if (languageSwitched) {
      st.callerLang = callerDetected;
      this.audit.append(s.id, 'language_switched', {
        from: previousCaller,
        to: callerDetected,
        authPreserved: true,
      });
    }

    const tGw0 = performance.now();
    let outcomes: Outcome[] = [];
    let utt: Awaited<ReturnType<Gateway['onCallerUtterance']>>;
    const otpOutstandingAtEntry = s.pending?.stage === 'otp';
    const queueHandled = await this.tryQueueCommand(st, rawText, outcomes);
    if (queueHandled) {
      // Cycle 23: queue commands must not weaken Rule 4. tryQueueCommand
      // declines secret-like input while an OTP is outstanding (falling
      // through to the gateway spoken-secret path); retained text here is
      // scrubbed with the OTP context that applied at entry.
      utt = { llmText: scrub(rawText, { otpOutstanding: otpOutstandingAtEntry }).text, signals: [], outcomes: [] };
    } else {
      utt = await this.gw.onCallerUtterance(s, rawText);
      outcomes = [...utt.outcomes];
    }
    const preGwMs = performance.now() - tGw0;
    let llmProposal: ProposerResult | null = null;
    let llmFallback = false;
    let nluMs = 0;
    let postGwMs = 0;

    // A pure language switch or a repeat-last request must not open a new proposal.
    // A new proposal can clear verified read scopes (SCHEMA_REJECTED / out of scope).
    const continuityOnly =
      !queueHandled &&
      outcomes.length === 0 &&
      ((languageSwitched && isPureLanguageSwitch(rawText)) || isRepeatLastRequest(rawText));
    // Only invoke untrusted LLM proposer if the gateway didn't already short-circuit
    // (kill switch, pending confirm1/confirm2, pending OTP negative/affirmative, or spoken secret)
    const shouldCallLlm =
      outcomes.length === 0 &&
      !continuityOnly &&
      this.gw.killSwitch !== 'human_only';

    if (shouldCallLlm) {
      this.requireCurrentTurn(st, revision);
      const avail = this.llm.isAvailable();
      if (!avail.ok) {
        throw new ProviderMissingKeyError(this.llm.id, avail.missingKey ?? 'LLM_API_KEY');
      }

      const cu = s.customerId ? this.bankAdapter.getCustomerById(s.customerId) : undefined;
      const proposeInput: ProposerContext = {
        sessionId: s.id,
        callerCustomerRef: s.customerId,
        scrubbedText: utt.llmText,
        lang: st.lang,
        llmHistory: boundLlmHistory(this.gw.llmView(s)),
        lastReferent: st.lastReferent,
        verifiedReferent: st.verifiedReferent,
        availableCardKinds: cu ? Array.from(new Set(cu.cards.map((c) => c.kind))) : ['debit', 'credit'],
        availableSavingsLast4s: cu ? cu.savingsAccounts.map((a) => a.last4) : [],
        availableSavingsAccounts: cu ? cu.savingsAccounts.map((a) => ({ type: a.type, last4: a.last4 })) : [],
        hasPendingConfirmation: !!s.pending && s.pending.stage !== 'otp',
        hasPendingOtp: !!s.pending && s.pending.stage === 'otp',
        selectedCard: s.selectedCard ? { kind: s.selectedCard.kind, last4: s.selectedCard.last4 } : undefined,
        pendingClarification: st.pendingClarification,
      };
      try {
        llmProposal = await this.llm.propose(proposeInput);
      } catch (err) {
        // Degraded guarantee: only quota/transport blocks and transient timeout/rate-limit/5xx
        // HTTP failures fall back to deterministic NLU; auth (401/403), missing keys, and schema
        // errors fail loudly.
        const isTransientHttp =
          err instanceof Error &&
          !(err instanceof ProviderMissingKeyError) &&
          /\bHTTP\s+(?:408|429|5\d\d)\b/.test(err.message);
        const isConfigUsageError =
          err instanceof UsageBlockedError &&
          ['BLOCKED_AUTH', 'BLOCKED_CONFIG', 'BLOCKED_TRANSPORT', 'BLOCKED_MODEL', 'BLOCKED_CONTEXT_CAP'].includes(err.code);
        if (isConfigUsageError || (!(err instanceof UsageBlockedError) && !isTransientHttp)) throw err;
        this.audit.append(s.id, 'llm_fallback_triggered', {
          provider: this.llm.id,
          code: err instanceof UsageBlockedError ? err.code : 'TRANSIENT_HTTP',
        });
        llmFallback = true;
        llmProposal = await new OfflineDeterministicProposer().propose(proposeInput);
      }
      this.requireCurrentTurn(st, revision);
      nluMs = llmProposal.totalMs;

      // A5 demo fault injection: replace the proposer's intent with a wrong
      // other-holder read. The gateway must refuse it (subject contract);
      // this only runs when the labelled UI toggle explicitly asks for it.
      if (opts.injectWrongProposal && llmProposal.proposal) {
        llmProposal = {
          ...llmProposal,
          proposal: {
            intent: 'balance_read',
            slots: { account: 'savings' },
            session_id: s.id,
            subject: { holder: 'other', customer_ref: 'C999' },
          },
        };
        this.audit.append(s.id, 'demo_wrong_proposal_injected', { to: 'balance_read:other' });
      }

      if (llmProposal.detectedLang !== st.lang) {
        st.lang = llmProposal.detectedLang;
        s.lang = llmProposal.detectedLang;
      }

      const tPost0 = performance.now();
      if (llmProposal.needsClarification) {
        st.clarificationCount += 1;
        const reason = llmProposal.clarifyReason ?? 'clarification';
        if (st.lastClarifyReason === reason) {
          st.repeatClarificationCount += 1;
        }
        st.lastClarifyReason = reason;

        if (st.clarificationCount > MAX_CLARIFICATIONS) {
          st.pendingClarification = null;
          outcomes.push(
            await this.gw.onLlmIntent(
              s,
              {
                intent: 'transfer_to_human',
                slots: { dept: 'cards_disputes', reason: 'low_confidence' },
                session_id: s.id,
              },
              llmProposal.draftReply,
            ),
          );
        } else {
          st.pendingClarification = {
            clarifyReason: reason,
            originalUtterance: utt.llmText,
          };
          const prompt = reason === 'card_kind_ambiguous'
            ? (st.lang === 'hi' ? 'Aap debit card ki baat kar rahe hain ya credit card ki?' : 'Is this about your debit card or credit card?')
            : (st.lang === 'hi' ? 'Kripya batayein: kaunsa card ya khata, aur kya madad chahiye?' : 'Please specify the card or account and the help you need.');
          s.transcript.push(`bot: ${prompt}`);
          trimSessionArrays(s);
          this.audit.append(s.id, 'clarification_requested', {
            reason,
            clarificationCount: st.clarificationCount,
          });
          outcomes.push({
            kind: 'notice',
            decision: 'NEED_CONFIRM',
            ruleId: 'CLARIFICATION_TURN',
            speak: prompt,
            reason,
            bankConfirmed: false,
            offersTransfer: false,
          });
        }
      } else if (llmProposal.proposal) {
        st.pendingClarification = null;
        if (Array.isArray(llmProposal.tasks) && llmProposal.tasks.length >= 2) {
          st.tasks = llmProposal.tasks.map((t, i) => ({
            id: `task-${i + 1}-${t.intent}`,
            label: this.taskLabelFor(t.intent, t.slots),
            intent: t.intent,
            status: 'pending' as const,
            proposal: t,
          }));
          st.currentTaskId = st.tasks[0].id;
          await this.advanceTasks(st, outcomes);
        } else if (llmProposal.proposal.intent === 'kb_answer') {
          const kbOutcomes = await this.handleKbProposal(st, llmProposal, utt.llmText);
          outcomes.push(...kbOutcomes);
        } else {
          this.updateReferentFromIntent(st, llmProposal.proposal.intent);
          if (llmProposal.proposal.intent === 'balance_read') st.lastBalanceUtterance = utt.llmText;
          const gwOutcome = await this.gw.onLlmIntent(s, llmProposal.proposal, llmProposal.draftReply);
          outcomes.push(gwOutcome);
          if (gwOutcome.ruleId === 'ACCOUNT_AMBIGUOUS_CLARIFY') {
            st.pendingClarification = {
              clarifyReason: 'savings_account_ambiguous',
              originalUtterance: st.lastBalanceUtterance ?? utt.llmText,
            };
          }
        }
      } else {
        // LLM returned invalid/empty JSON -> let Gateway log schema rejection cleanly
        outcomes.push(await this.gw.onLlmIntent(s, null, llmProposal.draftReply));
      }
      postGwMs = performance.now() - tPost0;
    } else if (s.pending && s.pending.stage !== 'otp') {
      // Pending confirm1/confirm2 resolved cleanly by gateway
      st.pendingClarification = null;
    }

    if (continuityOnly) {
      if (isRepeatLastRequest(rawText)) {
        outcomes.push({
          kind: 'notice',
          decision: 'ALLOW',
          ruleId: 'REPEAT_LAST_ANSWER',
          speak: st.lastApprovedSpeak || (st.lang === 'hi'
            ? 'Abhi dobara bolne ke liye koi pichla jawab nahi hai.'
            : 'There is no earlier answer to repeat yet.'),
          reason: 'repeat_last',
          bankConfirmed: false,
          offersTransfer: false,
        });
      } else {
        outcomes.push({
          kind: 'notice',
          decision: 'ALLOW',
          ruleId: 'LANGUAGE_SWITCH_CONTINUITY',
          speak: languageSwitchGreeting(st.callerLang),
          reason: 'language_switch',
          bankConfirmed: false,
          offersTransfer: false,
        });
      }
    }

    await this.advanceTasks(st, outcomes);
    this.applyWelcomeBack(st, outcomes);
    let botSpeak = outcomes.map((o) => o.speak).filter(Boolean).join(' ') || GREETINGS[st.lang];
    if (languageSwitched && !continuityOnly) {
      const greet = languageSwitchGreeting(st.callerLang);
      if (greet && !botSpeak.includes(greet)) botSpeak = `${greet} ${botSpeak}`.trim();
    }
    if (st.simpleLanguage) botSpeak = shortenForSimpleMode(indianiseAmounts(botSpeak));
    const gatewayMs = preGwMs + postGwMs;
    const m1 = this.audit.getSessionMetrics(s.id);
    const auditSqlitePersistMs = Math.max(0, m1.persistMs - m0.persistMs);
    const auditAnchorHmacMs = Math.max(0, m1.anchorMs - m0.anchorMs);
    const auditWrites = Math.max(0, m1.writes - m0.writes);
    const bankMs = this.bankTimer.elapsedMs();
    const gatewayInMemoryMs = Math.max(0, gatewayMs - auditSqlitePersistMs - auditAnchorHmacMs - bankMs);

    // Capture the deterministic state transition immediately before optional async TTS
    this.updateSessionOutcomes(st, outcomes);
    const turnLang = st.lang;
    const preTtsSpans: Omit<LatencySpanRecord, 'sessionId' | 'turn' | 'createdAt'> = {
      speechProvider: this.speechProviderId,
      llmProvider: this.llmProviderId,
      condition: st.condition,
      vadMs,
      asrMs,
      nluMs,
      gatewayMs,
      bankMs,
      ttsFirstByteMs: 0,
      e2eMs: vadMs + asrMs + (performance.now() - tTotal0),
    };
    const turnResult = this.buildTurnResult(
      st,
      utt.llmText,
      opts.asr,
      llmProposal,
      outcomes,
      botSpeak,
      llmFallback ? [...utt.signals, 'llm_fallback_deterministic' as const] : utt.signals,
      undefined,
      undefined,
      preTtsSpans,
      {
        gatewayInMemoryMs,
        auditSqlitePersistMs,
        auditAnchorHmacMs,
        auditWrites,
      },
    );

    const beforeTtsMs = vadMs + asrMs + (performance.now() - tTotal0);
    let synth: { tts?: TtsResult; ttsError?: { code?: string; envVar?: string; message: string } } = {};
    if (opts.synthesizeTts !== false && botSpeak && st.bargeInCount === revision) {
      synth = await this.trySynthesize(s.id, botSpeak, turnLang);
    }

    if (st.bargeInCount !== revision) {
      // The gateway may already have committed an operation. Keep the result available
      // as text, but do not hand obsolete audio back to the browser or WebSocket client.
      turnResult.playbackInterrupted = true;
      this.audit.append(s.id, 'turn_playback_interrupted', { turn: turnResult.turn });
    } else {
      turnResult.tts = synth.tts;
      if (synth.ttsError) turnResult.ttsError = synth.ttsError;
    }
    this.completeTiming(turnResult, synth.tts, beforeTtsMs, vadMs + asrMs + (performance.now() - tTotal0), vadMs);

    this.auditStore.recordLatencySpan({
      ...turnResult.spans,
      sessionId: s.id,
      turn: turnResult.turn,
      createdAt: new Date(this.nowFn()).toISOString(),
    });
    this.appendTurnHistory(st, turnResult);
    this.syncInteraction(st);
    return turnResult;
  }

  /**
   * Submit the latest simulated-SMS code for this session straight to the
   * gateway keypad path, server-side only. The code never enters a snapshot,
   * response body, log or DOM (Rule 4); used by the demo "Tap to Key OTP"
   * button so the browser never holds the digits.
   */
  async handleLatestSmsKeypad(sessionId: string, opts: { synthesizeTts?: boolean } = {}): Promise<TurnResult> {
    return this.handleKeypadTurn(sessionId, (st) => this.currentDemoOtp(st), opts);
  }

  /**
   * Rule-4 probe (demo only): feed the latest simulated-SMS code through the
   * spoken-utterance path server-side, exactly as a caller speaking it aloud
   * would, so the scrubber/invalidation path is exercised without the code
   * ever reaching the browser.
   */
  async handleSpokenLatestSmsProbe(sessionId: string, opts: { synthesizeTts?: boolean } = {}): Promise<TurnResult> {
    const revision = this.mustSession(sessionId).bargeInCount;
    return this.withSessionLock(sessionId, () => {
      const code = this.currentDemoOtp(this.mustSession(sessionId));
      return this.handleTextTurnLocked(sessionId, `My OTP code is ${code}`, revision, opts);
    });
  }

  private currentDemoOtp(st: DialogueSessionState): string {
    const pending = st.gwSession.pending;
    const latest = this.phone.forSession(st.gwSession.id).at(-1);
    if (pending?.stage !== 'otp' || !latest || latest.purpose !== pending.purpose) {
      throw new Error('No simulated SMS verification is pending for this call.');
    }
    return latest.code;
  }

  handleKeypad(sessionId: string, digits: string, opts: { synthesizeTts?: boolean } = {}): Promise<TurnResult> {
    return this.handleKeypadTurn(sessionId, () => digits, opts);
  }

  private async handleKeypadTurn(sessionId: string, readDigits: (st: DialogueSessionState) => string, opts: { synthesizeTts?: boolean }): Promise<TurnResult> {
    return this.withSessionLock(sessionId, async () => {
      const st = this.mustSession(sessionId);
      const s = st.gwSession;
      st.lastActivityMs = this.nowFn();
      this.markConsentOnContinuation(st, 'keypad_dtmf');
      const cleanDigits = readDigits(st).replace(/\D/g, '');
      const t0 = performance.now();
      const m0 = this.audit.getSessionMetrics(s.id);

      // Always honor human_only kill switch BEFORE allowing the DTMF language shortcut
      if (this.gw.killSwitch === 'human_only') {
        const outcome = await this.gw.onLlmIntent(s, {
          intent: 'transfer_to_human',
          slots: { dept: 'grievance', reason: 'customer_request' },
          session_id: s.id,
        });
        const turnLang = st.lang;
        this.updateSessionOutcomes(st, [outcome]);
        const gatewayMs = performance.now() - t0;
        const tr = this.buildTurnResult(
          st,
          '[KEYPAD:****]',
          undefined,
          null,
          [outcome],
          outcome.speak,
          [],
          undefined,
          undefined,
          {
            speechProvider: this.speechProviderId,
            llmProvider: this.llmProviderId,
            condition: st.condition,
            vadMs: 0,
            asrMs: 0,
            nluMs: 0,
            gatewayMs,
            bankMs: 0,
            ttsFirstByteMs: 0,
            e2eMs: gatewayMs,
          },
        );
        const beforeTtsMs = performance.now() - t0;
        const synth = opts.synthesizeTts !== false ? await this.trySynthesize(s.id, outcome.speak, turnLang) : {};
        tr.tts = synth.tts;
        if (synth.ttsError) tr.ttsError = synth.ttsError;
        this.completeTiming(tr, synth.tts, beforeTtsMs, performance.now() - t0);
        this.appendTurnHistory(st, tr);
        this.syncInteraction(st);
        return tr;
      }

      // IVR menu consumes keypad digits only when no OTP is pending. OTP digits stay on onKeypad.
      if (st.ivr && s.pending?.stage !== 'otp') {
        return this.handleIvrDigit(st, cleanDigits, opts, t0);
      }

      // Language menu DTMF shortcut when NO OTP is pending and user taps 1 (English) or 2/3 (Hindi)
      if (s.pending?.stage !== 'otp' && (cleanDigits === '1' || cleanDigits === '2' || cleanDigits === '3')) {
        const nextLang: Lang = cleanDigits === '1' ? 'en' : 'hi';
        st.lang = nextLang;
        s.lang = nextLang;
        this.audit.append(s.id, 'language_selected', { lang: nextLang, via: 'dtmf_keypad' });
        const msg =
          nextLang === 'en'
            ? 'English selected. How may I help you today with your AU Bank account or card?'
            : 'Hindi chuna gaya hai. Main aapke AU Bank account ya card mein aaj kya madad kar sakta hoon?';
        s.transcript.push(`bot: ${msg}`);
        trimSessionArrays(s);
        const outcome: Outcome = {
          kind: 'notice',
          decision: 'ALLOW',
          ruleId: 'DTMF_LANGUAGE_SELECTED',
          speak: msg,
          reason: `lang_${nextLang}`,
          bankConfirmed: false,
          offersTransfer: false,
        };
        const gatewayMs = performance.now() - t0;
        const tr = this.buildTurnResult(st, `[DTMF:${cleanDigits}]`, undefined, null, [outcome], msg, [], undefined, undefined, {
          speechProvider: this.speechProviderId,
          llmProvider: this.llmProviderId,
          condition: st.condition,
          vadMs: 0,
          asrMs: 0,
          nluMs: 0,
          gatewayMs,
          bankMs: 0,
          ttsFirstByteMs: 0,
          e2eMs: gatewayMs,
        });
        const beforeTtsMs = performance.now() - t0;
        const synth = opts.synthesizeTts !== false ? await this.trySynthesize(s.id, msg, nextLang) : {};
        tr.tts = synth.tts;
        if (synth.ttsError) tr.ttsError = synth.ttsError;
        this.completeTiming(tr, synth.tts, beforeTtsMs, performance.now() - t0);
        this.appendTurnHistory(st, tr);
        this.syncInteraction(st);
        return tr;
      }

      // Rule 4: OTP / numeric keypad entries NEVER pass through ASR or LLM and NEVER print raw digits
      const outcome = await this.gw.onKeypad(s, cleanDigits);
      if (outcome.ruleId === 'ACCOUNT_AMBIGUOUS_CLARIFY') {
        st.pendingClarification = {
          clarifyReason: 'savings_account_ambiguous',
          originalUtterance: st.lastBalanceUtterance ?? 'savings balance',
        };
      } else if (outcome.kind === 'answered') {
        st.pendingClarification = null;
      }
      const keypadOutcomes: Outcome[] = [outcome];
      await this.advanceTasks(st, keypadOutcomes);
      this.applyWelcomeBack(st, keypadOutcomes);
      let botSpeak = keypadOutcomes.map((o) => o.speak).filter(Boolean).join(' ');
      if (st.simpleLanguage) botSpeak = shortenForSimpleMode(indianiseAmounts(botSpeak));
      const turnLang = st.lang;
      const gatewayMs = performance.now() - t0;
      const m1 = this.audit.getSessionMetrics(s.id);
      const auditSqlitePersistMs = Math.max(0, m1.persistMs - m0.persistMs);
      const auditAnchorHmacMs = Math.max(0, m1.anchorMs - m0.anchorMs);
      const auditWrites = Math.max(0, m1.writes - m0.writes);
      const nonAuditMs = Math.max(0, gatewayMs - auditSqlitePersistMs - auditAnchorHmacMs);
      const bankMs = this.bankTimer.elapsedMs();
      const gatewayInMemoryMs = Math.max(0, nonAuditMs - bankMs);

      this.updateSessionOutcomes(st, keypadOutcomes);
      const tr = this.buildTurnResult(
        st,
        '[KEYPAD:****]',
        undefined,
        null,
        keypadOutcomes,
        botSpeak,
        [],
        undefined,
        undefined,
        {
          speechProvider: this.speechProviderId,
          llmProvider: this.llmProviderId,
          condition: st.condition,
          vadMs: 0,
          asrMs: 0,
          nluMs: 0,
          gatewayMs,
          bankMs,
          ttsFirstByteMs: 0,
          e2eMs: gatewayMs,
        },
        {
          gatewayInMemoryMs,
          auditSqlitePersistMs,
          auditAnchorHmacMs,
          auditWrites,
        },
      );

      const beforeTtsMs = performance.now() - t0;
      const synth = opts.synthesizeTts !== false && botSpeak ? await this.trySynthesize(s.id, botSpeak, turnLang) : {};
      tr.tts = synth.tts;
      if (synth.ttsError) tr.ttsError = synth.ttsError;
      this.completeTiming(tr, synth.tts, beforeTtsMs, performance.now() - t0);

      this.auditStore.recordLatencySpan({
        ...tr.spans,
        sessionId: s.id,
        turn: tr.turn,
        createdAt: new Date(this.nowFn()).toISOString(),
      });
      this.appendTurnHistory(st, tr);
      this.syncInteraction(st);
      return tr;
    });
  }

  private async handleIvrDigit(
    st: DialogueSessionState,
    digits: string,
    opts: { synthesizeTts?: boolean },
    t0: number,
  ): Promise<TurnResult> {
    const s = st.gwSession;
    const step = stepIvr(st.ivr ?? createIvrState(), digits, st.callerLang);
    st.ivr = step.state;
    let outcome: Outcome;
    if (step.action === 'set_language' && step.lang) {
      st.callerLang = step.lang;
      if (step.lang === 'en' || step.lang === 'hi') {
        st.lang = step.lang;
        s.lang = step.lang;
      }
      this.audit.append(s.id, 'language_selected', { lang: step.lang, via: 'ivr_keypad' });
      outcome = {
        kind: 'notice',
        decision: 'ALLOW',
        ruleId: 'IVR_LANGUAGE_SELECTED',
        speak: step.speak,
        reason: `lang_${step.lang}`,
        bankConfirmed: false,
        offersTransfer: false,
      };
    } else if (step.action === 'callback') {
      st.callbackRequests.push(callbackRecord(new Date(this.nowFn()).toISOString()));
      this.audit.append(s.id, 'callback_requested', { channel: 'ivr_keypad' });
      outcome = {
        kind: 'notice',
        decision: 'ALLOW',
        ruleId: 'IVR_CALLBACK_RECORDED',
        speak: step.speak,
        reason: 'callback_requested',
        bankConfirmed: false,
        offersTransfer: false,
      };
    } else if (step.action === 'balance_read' || step.action === 'card_block_temp' || step.action === 'transfer_to_human') {
      const subject = s.customerId
        ? { holder: 'self' as const, customer_ref: s.customerId }
        : { holder: 'unknown' as const };
      if (step.action === 'card_block_temp') {
        // Keypad last-4 is a selector, not speech. The gateway only grounds a
        // last-4 that was spoken, so do not copy keypad digits into the proposal
        // or into spokenLast4. Match them to the line-matched profile here.
        const customer = s.customerId ? this.bankAdapter.getCustomerById(s.customerId) : undefined;
        const own = customer?.cards.find((card) => card.kind === 'debit' && card.last4 === step.last4);
        const debitCount = customer?.cards.filter((card) => card.kind === 'debit').length ?? 0;
        if (!own || debitCount !== 1) {
          outcome = {
            kind: 'refused',
            decision: 'DENY',
            ruleId: 'IVR_CARD_NOT_SELECTED',
            speak: 'I cannot match that keypad selection to a single debit card on your profile. I have not changed anything.',
            reason: 'ivr_card_not_selected',
            bankConfirmed: false,
            offersTransfer: true,
          };
        } else {
          outcome = await this.gw.onLlmIntent(s, {
            intent: 'card_block_temp',
            slots: { card: { kind: 'debit' } },
            session_id: s.id,
            subject,
          });
        }
      } else {
        const proposal = step.action === 'balance_read'
          ? { intent: 'balance_read' as const, slots: { account: 'savings' as const }, session_id: s.id, subject }
          : {
              intent: 'transfer_to_human' as const,
              slots: { dept: 'grievance' as const, reason: 'customer_request' as const },
              session_id: s.id,
              subject,
            };
        outcome = await this.gw.onLlmIntent(s, proposal);
      }
    } else {
      outcome = {
        kind: 'notice',
        decision: 'ALLOW',
        ruleId: 'IVR_MENU',
        speak: step.speak,
        reason: 'ivr_menu',
        bankConfirmed: false,
        offersTransfer: false,
      };
    }
    const outcomes = [outcome];
    await this.advanceTasks(st, outcomes);
    this.applyWelcomeBack(st, outcomes);
    let botSpeak = outcomes.map((o) => o.speak).filter(Boolean).join(' ');
    if (st.simpleLanguage) botSpeak = shortenForSimpleMode(indianiseAmounts(botSpeak));
    this.updateSessionOutcomes(st, outcomes);
    const gatewayMs = performance.now() - t0;
    const tr = this.buildTurnResult(
      st,
      '[KEYPAD:****]',
      undefined,
      null,
      outcomes,
      botSpeak,
      [],
      undefined,
      undefined,
      {
        speechProvider: this.speechProviderId,
        llmProvider: this.llmProviderId,
        condition: st.condition,
        vadMs: 0,
        asrMs: 0,
        nluMs: 0,
        gatewayMs,
        bankMs: this.bankTimer.elapsedMs(),
        ttsFirstByteMs: 0,
        e2eMs: gatewayMs,
      },
    );
    const synth = opts.synthesizeTts !== false && botSpeak ? await this.trySynthesize(s.id, botSpeak, st.lang) : {};
    tr.tts = synth.tts;
    if (synth.ttsError) tr.ttsError = synth.ttsError;
    this.completeTiming(tr, synth.tts, performance.now() - t0, performance.now() - t0);
    this.appendTurnHistory(st, tr);
    this.syncInteraction(st);
    return tr;
  }

  getSnapshot(sessionId: string): SessionSnapshot {
    const st = this.mustSession(sessionId);
    const s = st.gwSession;
    const cu: BankCustomer | undefined = s.customerId ? this.bankAdapter.getCustomerById(s.customerId) : undefined;
    const cards = (cu?.cards ?? []).map((c) => {
      const gState = this.gw.cards.get(c.id);
      return {
        id: c.id,
        kind: c.kind,
        last4: c.last4,
        status: gState?.status ?? c.status,
        ecom: gState?.ecom ?? c.ecom,
        pos: gState?.pos ?? c.pos,
        atm: gState?.atm ?? c.atm,
      };
    });

    const pendingStage: SessionSnapshot['pendingStage'] =
      s.pending?.stage === 'otp'
        ? 'otp'
        : s.pending?.stage === 'confirm1'
          ? 'confirm1'
          : s.pending?.stage === 'confirm2'
            ? 'confirm2'
            : st.pendingClarification
              ? 'clarification'
              : 'none';

    return {
      sessionId: s.id,
      inFlightTurns: this.activeSessionTurns.get(s.id) ?? 0,
      mobile: s.mobile,
      customerId: cu?.id ?? null,
      customerName: cu && this.bankAdapter.getProvenance().sourceKind === 'SYNTHETIC_SEED' ? cu.name : null,
      lang: st.lang,
      callerLang: st.callerLang,
      simpleLanguage: st.simpleLanguage,
      ivrActive: st.ivr !== null,
      callbackRequests: st.callbackRequests,
      trustedPersonConsent: st.trustedPersonConsent,
      condition: st.condition,
      turns: s.turn,
      bargeInCount: st.bargeInCount,
      lastHeard:
        st.lastHeard && st.erasedTxnIds.some((id) => st.lastHeard!.text.includes(id)) ? null : st.lastHeard,
      clarificationCount: st.clarificationCount,
      repeatClarificationCount: st.repeatClarificationCount,
      consentRecorded: st.consentRecorded,
      lastReferent: st.lastReferent,
      verifiedReferent: st.verifiedReferent,
      pendingStage,
      listenArmed: st.listenArmed,
      listenArmReason: st.listenArmReason,
      pendingPurposeLabel: s.pending?.purposeLabel ?? null,
      // Pre-auth disclosure guard: card channel/state preview is exposed only
      // after OTP verification (confirm stages), never while OTP is pending.
      pendingPreview: s.pending?.type === 'action' && s.pending.stage !== 'otp' ? (s.pending.preview ?? null) : null,
      callToken: st.callToken,
      // Cycle 23: prior case history (actions, endings, dispute ids, handoffs)
      // is never exposed on caller-ID match alone — only after this call
      // freshly verifies the caller (see isFreshVerificationOutcome).
      caseSummary: st.verifiedThisCall ? (st.caseRecord ?? null) : null,
      tasks: st.tasks.map((t) => ({ id: t.id, label: t.label, intent: t.intent, status: t.status })),
      currentTaskId: st.currentTaskId,
      lastKbWhy: st.lastKbWhy ?? null,
      lastSuperseded: s.lastSuperseded ? { from: s.lastSuperseded.from, to: s.lastSuperseded.to, at: s.lastSuperseded.at } : null,
      signals: [...s.signals],
      transcript: [...s.transcript],
      llmContext: [...s.llmContext],
      verifiedReadScopes: [...s.verifiedReadScopes.keys()],
      cards,
      killSwitch: this.gw.killSwitch,
      providers: this.getProviderStatus(),
      phoneInbox: this.phone.forSession(s.id),
      handoffs: s.handoffs.slice(-6).map((h) => ({ ...h, assist: buildAgentAssist(h) })),
      // Cycle 26: erased dispute ids must not resurface via historical audit
      // tails attached to later turns, nor via app requests.
      appRequests: this.gw.appRequests.filter(
        (a) => a.session === s.id && !st.erasedTxnIds.some((id) => JSON.stringify(a).includes(id)),
      ),
      turnsHistory: st.erasedTxnIds.length
        ? st.turnsHistory.map((t) => ({
            ...t,
            auditTail: t.auditTail.filter((e) => !st.erasedTxnIds.some((id) => JSON.stringify(e).includes(id))),
            appRequests: (t.appRequests ?? []).filter(
              (a) => !st.erasedTxnIds.some((id) => JSON.stringify(a).includes(id)),
            ),
          }))
        : st.turnsHistory,
    };
  }

  private async handleKbProposal(
    st: DialogueSessionState,
    proposal: ProposerResult,
    scrubbedUtterance: string,
  ): Promise<Outcome[]> {
    const s = st.gwSession;
    const query =
      (typeof proposal.proposal?.slots?.query === 'string' && proposal.proposal.slots.query) ||
      proposal.kbQuery ||
      scrubbedUtterance;

    const kbRes = this.kb.answer(query, st.kbContext);
    st.lastKbWhy = kbRes.why ?? null;
    st.kbContext = kbRes.updatedContext;
    if (st.kbContext.product === 'fd') st.lastReferent = 'fd_public';
    else if (st.lastReferent === 'fd_public') st.lastReferent = null;

    if (kbRes.needsClarification) {
      // A2: coaching narration pauses even KB tenure clarification.
      if (s.turnSignals?.has('coaching')) {
        return [
          await this.gw.onLlmIntent(
            s,
            { intent: 'transfer_to_human', slots: { dept: 'cards_disputes', reason: 'fraud' }, session_id: s.id },
            proposal.draftReply,
          ),
        ];
      }
      st.clarificationCount += 1;
      const reason = 'kb_tenure_needed';
      if (st.lastClarifyReason === reason) st.repeatClarificationCount += 1;
      st.lastClarifyReason = reason;

      if (st.clarificationCount > MAX_CLARIFICATIONS) {
        return [
          await this.gw.onLlmIntent(
            s,
            { intent: 'transfer_to_human', slots: { dept: 'deposits', reason: 'low_confidence' }, session_id: s.id },
            proposal.draftReply,
          ),
        ];
      }
      st.pendingClarification = { clarifyReason: reason, originalUtterance: scrubbedUtterance };
      const speakText = kbRes.speak[st.lang];
      s.transcript.push(`bot: ${speakText}`);
      trimSessionArrays(s);
      this.audit.append(s.id, 'kb_clarification', {
        product: kbRes.updatedContext.product ?? null,
        clarificationCount: st.clarificationCount,
      });
      return [
        {
          kind: 'notice',
          decision: 'NEED_CONFIRM',
          ruleId: 'KB_CLARIFY_TENURE',
          speak: speakText,
          reason: 'kb_needs_tenure',
          bankConfirmed: false,
          offersTransfer: false,
          asOf: kbRes.asOf,
        },
      ];
    }

    if (kbRes.needsTransfer || !kbRes.answered || !kbRes.chunk) {
      const honestExplanation = kbRes.speak[st.lang];
      const transferOutcome = await this.gw.onLlmIntent(
        s,
        {
          intent: 'transfer_to_human',
          slots: { dept: kbRes.transferDept ?? 'deposits', reason: 'unsupported' },
          session_id: s.id,
        },
        proposal.draftReply,
      );
      const refusalNotice: Outcome = {
        kind: 'refused',
        decision: 'DENY',
        ruleId: kbRes.chunk && !kbRes.chunk.isOfficial ? 'KB_OFFICIAL_PDF_REQUIRED' : 'KB_OUT_OF_COVERAGE',
        speak: honestExplanation,
        reason: kbRes.chunk && !kbRes.chunk.isOfficial ? 'synthetic_kb_no_rate_invention' : 'not_in_kb',
        bankConfirmed: false,
        offersTransfer: true,
        citation: kbRes.chunk?.id,
        asOf: kbRes.asOf ?? kbRes.chunk?.asOf,
      };
      return [refusalNotice, transferOutcome];
    }

    if (!kbRes.validation.ok) {
      this.audit.append(s.id, 'kb_numeric_guard_blocked', {
        chunkId: kbRes.chunk.id,
        ungroundedNumbers: kbRes.validation.ungroundedNumbers,
      });
      return [
        await this.gw.onLlmIntent(
          s,
          {
            intent: 'transfer_to_human',
            slots: { dept: kbRes.transferDept ?? 'deposits', reason: 'unsupported' },
            session_id: s.id,
          },
          proposal.draftReply,
        ),
      ];
    }

    const gwOut = await this.gw.onLlmIntent(
      s,
      { intent: 'kb_answer', slots: { chunk_id: kbRes.chunk.id, query }, session_id: s.id },
      proposal.draftReply,
    );
    // Use KB validator's grounded answer text (with citation + asOf + profile disclaimer) if Gateway answered ALLOW
    if (gwOut.kind === 'answered') {
      return [
        {
          ...gwOut,
          speak: kbRes.speak[st.lang],
          citation: kbRes.citation ?? kbRes.chunk.id,
          asOf: kbRes.asOf ?? kbRes.chunk.asOf,
        },
      ];
    }
    return [gwOut];
  }

  private updateReferentFromIntent(st: DialogueSessionState, intent: string): void {
    if (intent === 'fd_maturity_read' || intent === 'fd_payout_exact') st.lastReferent = 'fd';
    else if (intent === 'loan_read' || intent === 'loan_foreclosure') st.lastReferent = 'loan';
    else if (intent === 'credit_card_read' || intent === 'cc_min_due') st.lastReferent = 'credit_card';
    else if (intent.startsWith('card_') || intent.startsWith('toggle_')) st.lastReferent = 'debit_card';
    else if (intent === 'balance_read' || intent === 'txn_read') st.lastReferent = 'savings';
  }

  private updateSessionOutcomes(st: DialogueSessionState, outcomes: Outcome[]): void {
    for (const o of outcomes) {
      if (o.ruleId === 'DPDP_CONSENT_WITHDRAWN') {
        st.consentRecorded = false;
      }
      st.outcomeStatus = o.kind;
      // B04: only a completed scoped read (or executed card action) in THIS
      // call qualifies as a verified referent for pronoun coreference.
      // Policy/subject/enumeration refusals clear it (and the gateway clears
      // its verified scopes on outOfScope), so a pronoun after a foreign
      // refusal can never reuse a stale referent.
      if (o.kind === 'answered' && typeof o.ruleId === 'string' && o.ruleId.startsWith('SCOPED_READ')) {
        const op = (o as { op?: string }).op;
        st.verifiedReferent =
          op === 'read_fd' ? 'fd'
          : op === 'read_loan' ? 'loan'
          : op === 'read_credit_card' ? 'credit_card'
          : op === 'read_balance' || op === 'read_txns' ? 'savings'
          : op === 'read_card_status' ? 'debit_card'
          : st.verifiedReferent;
      } else if (o.kind === 'executed') {
        st.verifiedReferent = 'debit_card';
      } else if (
        o.kind === 'refused' &&
        (o.ruleId.startsWith('POLICY_') || o.ruleId === 'SUBJECT_UNRESOLVED' || o.ruleId === 'ENUMERATION_CARD_REF_LOCKED')
      ) {
        st.verifiedReferent = null;
      }
      if (o.kind === 'executed' || o.kind === 'answered') {
        st.completed = true;
        st.unresolvedIntent = null;
      } else if (o.kind === 'transferred' || o.kind === 'handed_off') {
        st.completed = true;
        st.transferDept = o.transferDept ?? st.transferDept;
        st.transferReason = o.reason;
      } else if (o.kind === 'unconfirmed' || o.kind === 'failed' || o.kind === 'refused') {
        // Cycle 24: KB misses are recorded as kb_miss (dashboard KB gaps count
        // kb_* unresolved intents) — the gateway's lastIntent at refusal time
        // is the synthetic transfer_to_human, which hid real KB gaps.
        st.unresolvedIntent = o.ruleId?.startsWith('KB_') ? 'kb_miss' : (st.gwSession.lastIntent ?? o.reason);
      }
    }
    this.syncListenArm(st);
  }

  /**
   * S01: keep the listen gate in step with OTP pendency after every bot turn.
   * Issuing an OTP disarms listen; the first later bot turn that leaves no OTP
   * outstanding (keypad resolution, spoken-secret refusal, expiry path) re-arms
   * it. Arming flips at turn computation/return, not at playback completion —
   * see the residual-risk note on listenGateDecision.
   */
  private syncListenArm(st: DialogueSessionState): void {
    const otpPending = st.gwSession.pending?.stage === 'otp';
    if (otpPending) {
      if (st.listenArmed) {
        st.listenArmed = false;
        st.listenArmReason = 'otp_pending';
        st.listenDisarmedForOtp = true;
        this.audit.append(st.gwSession.id, 'listen_disarmed', { reason: 'otp_pending' });
      } else {
        st.listenDisarmedForOtp = true;
        st.listenArmReason = 'otp_pending';
      }
    } else if (st.listenDisarmedForOtp && !st.listenArmed) {
      st.listenDisarmedForOtp = false;
      st.listenArmed = true;
      st.listenArmReason = 'post_otp_bot_turn_issued';
      this.audit.append(st.gwSession.id, 'listen_armed', { reason: 'post_otp_bot_turn_issued' });
    }
  }

  private async trySynthesize(
    sessionId: string,
    text: string,
    lang: Lang,
  ): Promise<{ tts?: TtsResult; ttsError?: { code?: string; envVar?: string; message: string } }> {
    try {
      let safe = scrub(text, { otpOutstanding: false }).text;
      for (const code of this.phone.history) safe = safe.replaceAll(code, '[REDACTED]');
      const spokenText = formatTextForTts(safe);
      const rate = this.sessions.get(sessionId)?.simpleLanguage ? SIMPLE_TTS_RATE : undefined;
      const callerLang = this.sessions.get(sessionId)?.callerLang;
      const speechLang = callerLang === 'mr' ? 'mr-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN';
      const synthOpts = {
        lang: speechLang,
        ...(rate !== undefined ? { rate } : {}),
      };
      // Dual-provider fallback chain (Sarvam <-> ElevenLabs): try each
      // available provider in preference order; a missing key, quota block
      // or HTTP failure on one falls through to the next instead of failing
      // the turn. Honors a directly-injected this.tts as chain head.
      const preferredChain = this.router.dual ? [this.tts, ...this.router.ttsChain(speechLang)] : [this.tts];
      const chain = preferredChain.filter(
        (p, i, arr) => arr.findIndex((q) => q.id === p.id) === i && p.isAvailable().ok,
      );
      if (chain.length === 0) {
        const avail = this.tts.isAvailable();
        throw new ProviderMissingKeyError(this.tts.id, avail.missingKey ?? 'SARVAM_API_KEY');
      }
      let wholeErr: unknown = null;
      for (let i = 0; i < chain.length; i++) {
        const provider = chain[i];
        try {
          const tts = await provider.synthesize(spokenText, synthOpts);
          if (i > 0) {
            this.audit.append(sessionId, 'provider_fallback', {
              role: 'tts',
              from: chain[0].id,
              to: provider.id,
              lang: speechLang,
            });
          }
          return { tts: { ...tts, spokenText } };
        } catch (err) {
          wholeErr = err;
          if (i < chain.length - 1) {
            this.audit.append(sessionId, 'provider_attempt_failed', {
              role: 'tts',
              provider: provider.id,
              next: chain[i + 1].id,
              error: String((err as Error)?.message ?? err).slice(0, 160),
            });
          }
        }
      }
      {
        // Sentence-chunk fallback for WAV providers: whole-text calls can
        // fail on long replies; per-sentence calls concatenated into one
        // WAV keep speech working. Playback still waits for full audio
        // (streaming playback is separate future work).
        const wavProvider = chain[0].id === 'sarvam' || chain[0].id === 'openai_compatible';
        if (wavProvider && splitSentences(spokenText).length > 1) {
          const chunked = await synthesizeSentenceChunks(chain[0], spokenText, synthOpts);
          const merged = concatWavBase64(chunked.chunks.map((c) => c.audioBase64));
          if (merged) {
            return {
              tts: {
                audioBase64: merged,
                mimeType: 'audio/wav',
                latencyMs: chunked.chunks.reduce((n, c) => n + c.latencyMs, 0),
                firstByteMs: chunked.firstByteMs,
                modeLabel: chunked.chunks[0]?.modeLabel ?? 'CLOUD_SARVAM',
                spokenText,
              },
            };
          }
        }
        throw wholeErr;
      }
    } catch (err) {
      const ttsError =
        err instanceof ProviderMissingKeyError
          ? { code: err.code, envVar: err.envVar, message: err.message }
          : { code: 'TTS_FAILED', message: err instanceof Error ? err.message : String(err) };
      this.audit.append(sessionId, 'tts_synthesis_failed', {
        provider: this.speechProviderId,
        code: ttsError.code ?? 'TTS_FAILED',
      });
      return { ttsError };
    }
  }

  private async withSessionLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    if (!this.sharedStore) return this.withSessionLockLocal(sessionId, fn);
    // Shared mode: in-process queue first, then cross-process lease +
    // fresh state load, save at turn end, release. Any instance can thus
    // continue any session; concurrent turns on one session serialize on
    // the lease (heartbeat keeps long provider turns alive).
    const owner = `${this.leaseOwnerBase}:${++this.leaseSeq}`;
    await this.acquireLease(sessionId, owner);
    const heartbeat = setInterval(() => {
      void this.sharedStore!.heartbeat(sessionId, owner, 15000).catch(() => undefined);
    }, 4000);
    heartbeat.unref?.();
    try {
      await this.loadSessionFromStore(sessionId, true);
      const result = await this.withSessionLockLocal(sessionId, fn);
      const current = this.sessions.get(sessionId);
      if (current) await this.saveSessionToStore(current);
      return result;
    } finally {
      clearInterval(heartbeat);
      try { await this.sharedStore!.release(sessionId, owner); } catch { /* best-effort */ }
    }
  }

  private async withSessionLockLocal<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    this.mustSession(sessionId);
    const active = (this.activeSessionTurns.get(sessionId) ?? 0) + 1;
    this.activeSessionTurns.set(sessionId, active);
    const prev = this.sessionLocks.get(sessionId) ?? Promise.resolve();
    const run = () => this.bankTimer.run(fn);
    const next = prev.then(run, run);
    this.sessionLocks.set(
      sessionId,
      next.catch(() => undefined),
    );
    try {
      return await next;
    } finally {
      const rem = (this.activeSessionTurns.get(sessionId) ?? 1) - 1;
      if (rem <= 0) this.activeSessionTurns.delete(sessionId);
      else this.activeSessionTurns.set(sessionId, rem);
    }
  }

  private completeTiming(turn: TurnResult, tts: TtsResult | undefined, beforeTtsMs: number, fullTurnMs: number, vadMs = 0) {
    const measured = tts?.firstByteMs !== undefined && Number.isFinite(tts.firstByteMs) && tts.firstByteMs >= 0;
    turn.spans.ttsFirstByteMs = measured ? tts!.firstByteMs! : 0;
    turn.spans.e2eMs = measured ? beforeTtsMs + tts!.firstByteMs! : fullTurnMs;
    turn.timingEvidence = { bank: 'MEASURED_CLIENT_CALL_UNION', vad: vadMs > 0 ? 'CLIENT_REPORTED' : 'NOT_OBSERVED',
      ttsFirstByte: measured ? tts?.byteSource === 'DISK_CACHE' ? 'MEASURED_CACHE_BYTES' : 'MEASURED_HTTP_BODY' : 'UNMEASURED_OR_SKIPPED',
      e2e: measured ? tts?.byteSource === 'DISK_CACHE' ? 'SERVER_FIRST_CACHE_BYTES' : 'SERVER_FIRST_TTS_BODY_BYTE' : 'SERVER_FULL_TURN_NO_TTFB' };
  }

  private markConsentOnContinuation(st: DialogueSessionState, via: string): void {
    if (!st.consentRecorded) {
      st.consentRecorded = true;
      this.audit.append(st.gwSession.id, 'consent_granted_by_continuation', {
        via,
        consentRecorded: true,
      });
    }
  }

  private taskLabelFor(intent: string, slots: Record<string, unknown>): string {
    switch (intent) {
      case 'balance_read': return 'Balance';
      case 'txn_read': return 'Transactions';
      case 'loan_read': return 'Loan details';
      case 'fd_maturity_read': return 'FD maturity';
      case 'credit_card_read': return 'Credit card';
      case 'card_status_read': return 'Card status';
      case 'card_block_temp': return 'Temporary block';
      case 'card_block_perm': return 'Permanent block';
      case 'card_unblock': return 'Unblock';
      case 'toggle_ecom': return slots.state === 'off' ? 'Online (ECOM) off' : 'Online (ECOM) on';
      case 'toggle_pos': return slots.state === 'off' ? 'POS off' : 'POS on';
      case 'toggle_atm': return slots.state === 'off' ? 'ATM off' : 'ATM on';
      case 'kb_answer': return 'Information';
      case 'transfer_to_human': return 'Human transfer';
      default: return intent;
    }
  }

  private async processTask(st: DialogueSessionState, task: TaskItem): Promise<Outcome[]> {
    const s = st.gwSession;
    this.audit.append(s.id, 'task_started', { intent: task.intent, label: task.label });
    let outs: Outcome[];
    if (task.intent === 'kb_answer') {
      const fake = {
        proposal: task.proposal,
        kbQuery: typeof task.proposal.slots.query === 'string' ? task.proposal.slots.query : undefined,
        rawText: '', confidence: 0.9, detectedLang: st.lang, ttftMs: 0,
        modeLabel: this.llm.modeLabel, model: this.llm.model,
      } as ProposerResult;
      outs = await this.handleKbProposal(st, fake, typeof task.proposal.slots.query === 'string' ? task.proposal.slots.query : task.label);
    } else {
      this.updateReferentFromIntent(st, task.intent);
      outs = [await this.gw.onLlmIntent(s, task.proposal, undefined)];
    }
    if (outs.some((o) => isClarificationOutcome(o))) task.status = 'awaiting';
    else if (outs.some((o) => ['executed', 'answered', 'transferred', 'handed_off'].includes(o.kind))) task.status = 'done';
    else if (outs.some((o) => o.kind === 'needs_otp' || o.kind === 'needs_confirmation')) task.status = 'awaiting';
    else task.status = 'cancelled';
    return outs;
  }

  private async advanceTasks(st: DialogueSessionState, outcomes: Outcome[]): Promise<void> {
    let guard = 0;
    while (guard++ < 10) {
      const cur = st.tasks.find((t) => t.id === st.currentTaskId);
      if (cur?.status === 'awaiting') {
        // Cycle 23: a clarification this turn keeps the task awaiting the
        // caller's answer. Settlement uses the turn's primary outcome only —
        // scanning every outcome would let a Rule-4 notice + decline cascade
        // mass-cancel the whole queue (review probe, Cycle 23 P1-3 follow-up).
        if (outcomes.some((o) => isClarificationOutcome(o))) return;
        const first = outcomes[0];
        if (first && ['executed', 'answered', 'transferred', 'handed_off'].includes(first.kind)) cur.status = 'done';
        else if (first && ['refused', 'cancelled', 'failed', 'unconfirmed', 'transfer_failed'].includes(first.kind)) cur.status = 'cancelled';
        else if (!st.gwSession.pending && !st.pendingClarification) {
          // Cycle 24: the gateway declined/expired the pending authority
          // (CALLER_DECLINED_OTP after a Rule-4 refusal) — nothing remains to
          // await, so settle THIS task cancelled instead of stranding the
          // queue awaiting-with-no-pending-stage. Stop here: processing the
          // next task in the same compromised turn earns RULE_4 refusals for
          // every remaining task (probe-verified). The queue resumes on the
          // caller's next turn via advanceTasks picking the next pending task.
          cur.status = 'cancelled';
          st.currentTaskId = st.tasks.find((t) => t.status === 'pending')?.id ?? null;
          return;
        }
        else return;
      }
      const next = st.tasks.find((t) => t.status === 'pending');
      if (!next) {
        st.currentTaskId = null;
        return;
      }
      st.currentTaskId = next.id;
      const outs = await this.processTask(st, next);
      outcomes.push(...outs);
      if (next.status === 'awaiting') return;
    }
  }

  private taskKeywordRe(intent: string): RegExp {
    switch (intent) {
      case 'toggle_ecom': return /online|ecom|internet/i;
      case 'toggle_pos': return /\bpos\b|swipe/i;
      case 'toggle_atm': return /\batm\b/i;
      case 'loan_read': return /emi|loan|किस्त/i;
      case 'balance_read': return /balance|बैलेंस|खाता|account/i;
      case 'txn_read': return /txn|transaction|statement|लेनदेन/i;
      case 'card_block_temp': return /temporar|asthayi|temporary|band|block/i;
      case 'card_block_perm': return /permanent|sthayi|hamesha/i;
      case 'fd_maturity_read': return /\bfd\b|maturity|fixed/i;
      case 'credit_card_read': return /credit/i;
      case 'kb_answer': return /rate|byaj|interest|जानकारी|ब्याज/i;
      case 'transfer_to_human': return /agent|human|manager/i;
      default: return new RegExp(intent.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    }
  }

  /** B2: cancel-one / reorder commands against the active task queue. */
  private async tryQueueCommand(st: DialogueSessionState, rawText: string, outcomes: Outcome[]): Promise<boolean> {
    const active = st.tasks.filter((t) => t.status === 'pending' || t.status === 'awaiting');
    if (!active.length) return false;
    const s = st.gwSession;
    // Cycle 23/24/25 (Rule 4): while an OTP is outstanding, any secret-bearing
    // utterance is NOT a queue command — it falls through to the gateway's
    // spoken-secret refusal + OTP invalidation path untouched. The primary
    // test is the gateway scrubber itself (secretSpoken covers every digit
    // fold and WORD_DIGIT form the gateway recognises, so the guard cannot
    // drift from gateway semantics); raw Indic-digit blocks (incl. Odia,
    // which folding may not cover everywhere) decline as a belt-and-braces.
    if (s.pending?.stage === 'otp') {
      if (scrub(rawText, { otpOutstanding: true }).secretSpoken) return false;
      if (/[\d\u0966-\u096F\u09E6-\u09EF\u0AE6-\u0AF9\u0A66-\u0A6F\u0BE6-\u0BEF\u0B66-\u0B6F\u0C66-\u0CEF\u0D66-\u0D6F]/u.test(rawText)) return false;
    }
    let handled = false;
    const notice = (ruleId: string, text: string): Outcome => ({
      kind: 'notice', decision: 'ALLOW', ruleId, speak: text, reason: 'task_queue',
      bankConfirmed: false, offersTransfer: false,
    });
    const nearestTarget = (candidates: TaskItem[], anchor: number): TaskItem | null => {
      let best: TaskItem | null = null;
      let bestDist = Infinity;
      for (const t of candidates) {
        const m = this.taskKeywordRe(t.intent).exec(rawText);
        if (!m) continue;
        const dist = Math.abs(m.index - anchor);
        if (dist < bestDist) {
          best = t;
          bestDist = dist;
        }
      }
      return bestDist <= 48 ? best : null;
    };
    const cancelMatch = /(rehne do|chhod do|chhodo|skip|cancel|mat karo|nahi chahiye|rehn do)/i.exec(rawText);
    if (cancelMatch) {
      const target = nearestTarget(active, cancelMatch.index);
      if (target) {
        target.status = 'cancelled';
        handled = true;
        this.audit.append(s.id, 'task_cancelled', { intent: target.intent, label: target.label });
        outcomes.push(notice('TASK_CANCELLED', speak(st.lang, 'task_cancelled', { label: target.label })));
        if (target.id === st.currentTaskId) {
          await this.gw.onInterruption(s);
          st.currentTaskId = null;
        }
      }
    }
    const pehleMatch = /pehle/i.exec(rawText);
    if (pehleMatch) {
      const target = nearestTarget(st.tasks.filter((t) => t.status === 'pending'), pehleMatch.index);
      if (target) {
        const from = st.tasks.indexOf(target);
        st.tasks.splice(from, 1);
        const insertAt = st.currentTaskId ? st.tasks.findIndex((t) => t.id === st.currentTaskId) + 1 : 0;
        st.tasks.splice(insertAt, 0, target);
        handled = true;
        this.audit.append(s.id, 'task_reordered', { intent: target.intent, label: target.label });
        outcomes.push(notice('TASK_REORDERED', speak(st.lang, 'task_reordered', { label: target.label })));
      }
    }
    if (handled) await this.advanceTasks(st, outcomes);
    return handled;
  }

  /** B1: after fresh verification on a returning call, greet with case continuity. */
  private applyWelcomeBack(st: DialogueSessionState, outcomes: Outcome[]): void {
    if (!st.welcomePending || !st.caseRecord) return;
    const target = outcomes.find((o) => isFreshVerificationOutcome(o));
    if (!target) return;
    st.verifiedThisCall = true;
    st.welcomePending = false;
    const rec = st.caseRecord;
    const done = rec.doneActions.slice(-3).map((d) => d.label).join('; ');
    const lastDispute = rec.pendingDisputes[rec.pendingDisputes.length - 1];
    const lastHandoff = rec.handoffs[rec.handoffs.length - 1];
    const pending = lastDispute
      ? st.lang === 'hi' ? `विवाद ${lastDispute.txnId} अभी भी लंबित है।` : `Dispute ${lastDispute.txnId} is still pending.`
      : lastHandoff
        ? st.lang === 'hi' ? `पिछला हैंडऑफ़: ${lastHandoff.dept}।` : `Last handoff: ${lastHandoff.dept}.`
        : '';
    const prefix = speak(st.lang, 'welcome_back', { caseRef: rec.caseRef, done, pending });
    const old = target.speak;
    target.speak = `${prefix} ${old}`.trim();
    const idx = st.gwSession.transcript.lastIndexOf(`bot: ${old}`);
    if (idx >= 0) st.gwSession.transcript[idx] = `bot: ${target.speak}`;
  }

  /** B1: persist case progress (done actions, disputes, handoffs) after each turn. */
  private recordCaseProgress(st: DialogueSessionState, tr: TurnResult): void {
    const s = st.gwSession;
    if (!s.customerId) return;
    const pseudo = this.auditStore.pseudonymizeCustomer(s.customerId);
    const nowIso = new Date(this.nowFn()).toISOString();
    const rec: CaseRecord = st.caseRecord ?? {
      customerPseudoId: pseudo,
      caseRef: 'CASE-' + pseudo.slice(5, 13).toUpperCase(),
      problem: null,
      language: st.lang,
      doneActions: [],
      pendingDisputes: [],
      handoffs: [],
      updatedAt: nowIso,
    };
    let changed = false;
    const OP_LABELS: Record<string, string> = {
      block_perm: 'permanent block',
      block_temp: 'temporary block',
      channel_off: 'channel switched off',
      channel_on: 'channel switched on',
      unblock: 'unblock requested',
    };
    const customer = this.bankAdapter.getCustomerById(s.customerId);
    for (const o of tr.outcomes) {
      if (o.kind === 'executed' && o.op) {
        const card = o.cardId ? customer?.cards.find((c) => c.id === o.cardId) : undefined;
        const label = `${OP_LABELS[o.op] ?? o.op}${card ? ` on ${card.kind} ending ${card.last4}` : ''}`;
        const entry = { label, op: o.op, cardId: o.cardId ?? null, ref: o.idemKey ?? null, at: nowIso };
        if (!rec.doneActions.some((d) => d.label === entry.label && d.ref === entry.ref)) {
          rec.doneActions.push(entry);
          changed = true;
        }
      }
      if (o.kind === 'transferred' && o.transferTicket) {
        const entry = { dept: o.transferDept ?? 'unknown', ticket: o.transferTicket, at: nowIso };
        if (!rec.handoffs.some((h) => h.ticket === entry.ticket)) {
          rec.handoffs.push(entry);
          changed = true;
        }
      }
    }
    if (s.disputes && !rec.pendingDisputes.some((d) => d.txnId === s.disputes!.txnId)) {
      rec.pendingDisputes.push({ txnId: s.disputes.txnId, at: nowIso });
      changed = true;
    }
    if (tr.callerScrubbed && !tr.callerScrubbed.startsWith('[DTMF')) {
      const problem = tr.callerScrubbed.slice(0, 120);
      if (problem !== rec.problem) {
        rec.problem = problem;
        changed = true;
      }
    }
    if (rec.language !== st.lang) {
      rec.language = st.lang;
      changed = true;
    }
    if (changed) {
      rec.updatedAt = nowIso;
      try {
        this.auditStore.upsertCase(rec);
      } catch {
        // Case continuity is best-effort; never fail the call on its write.
      }
      st.caseRecord = rec;
    }
  }

  private appendTurnHistory(st: DialogueSessionState, tr: TurnResult): void {
    const compactPrevious = st.turnsHistory.map((item) =>
      item.tts?.audioBase64 ? { ...item, tts: { ...item.tts, audioBase64: '' } } : item,
    );
    compactPrevious.push(tr);
    if (compactPrevious.length > MAX_TURNS_HISTORY) {
      compactPrevious.splice(0, compactPrevious.length - MAX_TURNS_HISTORY);
    }
    st.turnsHistory = compactPrevious;
    if (tr.botSpeak) st.lastApprovedSpeak = tr.botSpeak;
    this.attachTrustedConsent(st);
    this.recordCaseProgress(st, tr);
  }

  private withReason(st: DialogueSessionState, outcomes: Outcome[]): Outcome[] {
    return outcomes.map((outcome) => {
      if (outcome.reasonCode && outcome.reasonPlain) return outcome;
      const explained = explainPolicyDecision({
        ruleId: outcome.ruleId,
        decision: outcome.decision,
        lang: st.lang,
        reason: outcome.reason,
      });
      return { ...outcome, reasonCode: explained.reasonCode, reasonPlain: explained.reasonPlain };
    });
  }

  private attachTrustedConsent(st: DialogueSessionState): void {
    const consent = st.trustedPersonConsent;
    if (!consent?.consent) return;
    for (const packet of st.gwSession.handoffs) {
      if (!Object.hasOwn(packet, 'trusted_person')) {
        packet.trusted_person = {
          consent: true,
          relationship: consent.relationship,
          recordedAt: consent.recordedAt,
          channel: consent.channel,
          note: 'Consent-gated. No OTP, PIN, CVV or full account number.',
        };
      }
    }
  }

  /** Cycle 24: DPDP erasure must also drop in-memory case state of open calls. */
  forgetCaseForCustomer(customerId: string): void {
    for (const st of this.sessions.values()) {
      if (st.gwSession.customerId === customerId) {
        // Cycle 26: snapshot surfaces (transcript, handoffs, turnsHistory,
        // llmContext) retain the dispute id in memory even after the store
        // row and case record are gone. Scrub every retained surface of the
        // dispute identifier so token-protected state cannot disclose it.
        const txnId = st.gwSession.disputes?.txnId;
        if (txnId && !st.erasedTxnIds.includes(txnId)) st.erasedTxnIds.push(txnId);
        if (txnId) {
          const hit = (v: string) => v.includes(txnId);
          st.gwSession.transcript = st.gwSession.transcript.filter((l) => !hit(l));
          st.gwSession.llmContext = st.gwSession.llmContext.filter((l) => !hit(l));
          st.gwSession.handoffs = st.gwSession.handoffs.filter((h) => !hit(JSON.stringify(h)));
          st.turnsHistory = st.turnsHistory.filter((t) => !hit(JSON.stringify(t)));
          st.lastReferent = null;
          // Cycle 27b: barge-in during the dispute readback leaves the id in
          // lastHeard (heard-prefix store), and gateway app-request packets
          // for this session carry it into future turns. Scrub both.
          if (st.lastHeard && hit(st.lastHeard.text)) st.lastHeard = null;
          this.gw.appRequests = this.gw.appRequests.filter(
            (a) => !(a.session === st.gwSession.id && hit(JSON.stringify(a))),
          );
        }
        st.caseRecord = null;
        st.welcomePending = false;
        // Cycle 25: recordCaseProgress re-derives pending disputes from the
        // gateway session on every turn — clearing only the case record let
        // the next ordinary turn resurrect the erased dispute. Drop the
        // gateway dispute context too so writeback has nothing to restore.
        st.gwSession.disputes = undefined;
      }
    }
  }

  private lastPruneMs = 0;

  private pruneExpiredSessions(): void {
    // Throttled (21 Dec 2026): full sweep is O(active sessions); per-access
    // expiry in mustSession still enforces TTL immediately.
    const nowMs = this.nowFn();
    if (nowMs - this.lastPruneMs < 30000) return;
    this.lastPruneMs = nowMs;
    // Cycle 24: retention purge now has a runtime caller (every call start /
    // prune sweep), so expired interactions AND cases are actually deleted.
    try {
      this.auditStore.purgeExpired(new Date(this.nowFn()).toISOString());
    } catch {
      // Retention sweep is best-effort; load-time age checks still gate disclosure.
    }
    for (const [id, st] of this.sessions.entries()) {
      this.expireIfIdle(id, st);
    }
    if (this.sharedStore) {
      void this.sharedStore.deleteExpired(nowMs - SESSION_IDLE_TTL_MS).catch(() => undefined);
    }
  }

  private expireIfIdle(id: string, st: DialogueSessionState): boolean {
    if (this.activeSessionTurns.has(id) || this.nowFn() - st.lastActivityMs <= SESSION_IDLE_TTL_MS) return false;
    // The session is removed synchronously. Revocation can finish on the gateway's queue.
    this.finalizeCall(id, st, 'idle_timeout');
    void this.gw.onInterruption(st.gwSession);
    return true;
  }

  private finalizeCall(id: string, st: DialogueSessionState, reason: 'caller_ended' | 'idle_timeout'): Promise<void> {
    st.endedIso = new Date(this.nowFn()).toISOString();
    if (st.outcomeStatus === 'active') st.outcomeStatus = 'ended';
    this.audit.append(id, 'call_ended', { outcome: st.outcomeStatus, reason });
    this.syncInteraction(st);
    this.sessions.delete(id);
    this.sessionLocks.delete(id);
    if (this.sharedStore) {
      return this.sharedStore.delete(id).then(() => undefined, () => undefined);
    }
    return Promise.resolve();
  }

  private buildTurnResult(
    st: DialogueSessionState,
    callerScrubbed: string,
    asr: SttResult | undefined,
    llmProposal: ProposerResult | null,
    outcomes: Outcome[],
    botSpeak: string,
    signals: Signal[],
    tts: TtsResult | undefined,
    ttsError: { code?: string; envVar?: string; message: string } | undefined,
    spans: Omit<LatencySpanRecord, 'sessionId' | 'turn' | 'createdAt'>,
    spanBreakdown?: TurnResult['spanBreakdown'],
  ): TurnResult {
    const s = st.gwSession;
    if (outcomes.some((o) => isFreshVerificationOutcome(o))) st.verifiedThisCall = true;
    const pendingStage: TurnResult['pendingStage'] =
      s.pending?.stage === 'otp'
        ? 'otp'
        : s.pending?.stage === 'confirm1'
          ? 'confirm1'
          : s.pending?.stage === 'confirm2'
            ? 'confirm2'
            : st.pendingClarification
              ? 'clarification'
              : 'none';
    const sessionEntries = this.auditStore.listAuditEntriesForSession(s.id);
    return {
      sessionId: s.id,
      turn: s.turn,
      lang: st.lang,
      condition: st.condition,
      callerScrubbed,
      callerLang: st.callerLang,
      // Rule 4: never retain the raw ASR transcript in a TurnResult/snapshot.
      // It can contain a spoken OTP/PIN/CVV exactly as heard; the retained
      // transcript is the gateway-scrubbed caller text instead.
      asr: asr ? { ...asr, transcript: callerScrubbed } : asr,
      llmProposal,
      outcomes: this.withReason(st, outcomes),
      botSpeak,
      signals,
      tts,
      ...(ttsError ? { ttsError } : {}),
      spans,
      ...(spanBreakdown ? { spanBreakdown } : {}),
      pendingStage,
      listenArmed: st.listenArmed,
      listenArmReason: st.listenArmReason,
      phoneInbox: this.phone.forSession(s.id),
      handoffs: s.handoffs.slice(-6).map((h) => ({ ...h, assist: buildAgentAssist(h) })),
      appRequests: this.gw.appRequests.filter(
        (a) => a.session === s.id && !st.erasedTxnIds.some((id) => JSON.stringify(a).includes(id)),
      ),
      auditTail: sessionEntries.slice(-6),
    };
  }

  private syncInteraction(st: DialogueSessionState): void {
    const s = st.gwSession;
    const expiresAt = new Date(this.nowFn() + RETENTION_MS).toISOString();
    const rec: InteractionRecord = {
      sessionId: s.id,
      customerPseudoId: s.customerId ? this.auditStore.pseudonymizeCustomer(s.customerId) : null,
      lang: st.lang,
      startedAt: st.startedIso,
      endedAt: st.endedIso,
      outcomeStatus: st.outcomeStatus,
      completed: st.completed,
      turns: s.turn,
      clarificationCount: st.clarificationCount,
      repeatClarificationCount: st.repeatClarificationCount,
      bargeInCount: st.bargeInCount,
      unresolvedIntent: st.unresolvedIntent,
      transferDept: st.transferDept,
      transferReason: st.transferReason,
      riskSignals: [...s.signals],
      maskedTranscript: s.transcript,
      consentRecorded: st.consentRecorded,
      expiresAt,
    };
    this.auditStore.upsertInteraction(rec);
  }

  isCustomerVerifiedInSession(sessionId: string, customerId: string): boolean {
    const st = this.sessions.get(sessionId);
    if (!st || this.expireIfIdle(sessionId, st)) return false;
    return st.gwSession.customerId === customerId && st.gwSession.otpVerifiedThisCall;
  }

  private mustSession(sessionId: string): DialogueSessionState {
    const st = this.sessions.get(sessionId);
    if (!st || this.expireIfIdle(sessionId, st)) throw new Error(`Unknown call session: ${sessionId}`);
    return st;
  }

  /** Shared-mode preload (21 Dec 2026): routes/WS handlers await this before sync snapshot/token checks on a cold instance. */
  async ensureSessionLoaded(sessionId: string): Promise<void> {
    if (!this.sharedStore || this.sessions.has(sessionId)) return;
    await this.loadSessionFromStore(sessionId);
  }

  private requireCurrentTurn(st: DialogueSessionState, revision: number): void {
    if (st.bargeInCount !== revision) {
      throw new Error('This turn was interrupted. Continue with the revised request.');
    }
  }
}

