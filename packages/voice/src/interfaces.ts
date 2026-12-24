import type { Lang } from '@aureka/gateway';

export type ProviderModeLabel = 'CLOUD_NVIDIA' | 'CLOUD_GROQ' | 'BLOCKED' | 'LOCAL_LIVE' | 'CLOUD_SARVAM' | 'CLOUD_OPENAI_COMPAT' | 'CLOUD_GEMINI' | 'CLOUD_ANTHROPIC' | 'CLOUD_ELEVENLABS' | 'FIXTURE' | 'OFFLINE_DEV';

export type SpeechProviderId = 'elevenlabs' | 'sarvam' | 'openai_compatible' | 'browser_local';
export type LlmProviderId = 'nvidia' | 'groq' | 'ollama' | 'sarvam' | 'gemini' | 'anthropic' | 'openai_compatible' | 'offline_deterministic';

export class ProviderMissingKeyError extends Error {
  readonly code = 'PROVIDER_KEY_MISSING';
  readonly envVar: string;
  readonly provider: string;

  constructor(provider: string, envVar: string, message?: string) {
    super(message ?? `Cannot use provider "${provider}": missing ${envVar} in environment.`);
    this.name = 'ProviderMissingKeyError';
    this.provider = provider;
    this.envVar = envVar;
  }
}

export interface SttResult {
  transcript: string;
  langDetected?: string;
  langConfidence?: number;
  latencyMs: number;
  modeLabel: ProviderModeLabel;
}

export interface SttStreamResult {
  transcript: string;
  langDetected?: string;
  latencyMs: number;
  partialCount: number;
  partials: string[];
}

export interface StreamingSttProvider extends SttProvider {
  transcribeStream(
    chunks: AsyncIterable<Buffer>,
    opts?: { lang?: string; mode?: string; streamType?: string; expectedDurationSec?: number; onPartial?: (text: string) => void },
  ): Promise<SttStreamResult>;
}

export interface SttProvider {
  readonly id: SpeechProviderId;
  readonly modeLabel: ProviderModeLabel;
  isAvailable(): { ok: boolean; missingKey?: string };
  transcribe(
    wavBuf: Buffer,
    opts?: { lang?: string; mode?: string; keyterms?: string[]; languageCode?: string },
  ): Promise<SttResult>;
}

export interface TtsResult {
  audioBase64: string;
  mimeType: string;
  latencyMs: number;
  firstByteMs?: number;
  byteSource?: 'HTTP_BODY' | 'DISK_CACHE';
  modeLabel: ProviderModeLabel;
  isSilentOffline?: boolean;
  spokenText?: string;
  /** Set when the caller asked for a speech rate and the provider echoed it. */
  rate?: number;
}

export interface TtsProvider {
  readonly id: SpeechProviderId | 'elevenlabs';
  readonly modeLabel: ProviderModeLabel;
  isAvailable(): { ok: boolean; missingKey?: string };
  synthesize(
    text: string,
    opts: { lang: string; speaker?: string; sampleRate?: number; rate?: number },
  ): Promise<TtsResult>;
}

export interface TtsStreamResult {
  /** base64 audio chunks in arrival order (mp3 frames by default). */
  chunksBase64: string[];
  mimeType: string;
  /** ms until first audio chunk arrived (first-byte playback readiness). */
  firstByteMs: number;
  latencyMs: number;
}

export interface StreamingTtsProvider extends TtsProvider {
  synthesizeStream(
    text: string,
    opts: { lang: string; speaker?: string; sampleRate?: number; rate?: number; codec?: string; dictId?: string; onChunk?: (chunkBase64: string) => void },
  ): Promise<TtsStreamResult>;
}

export interface ProposerContext {
  sessionId: string;
  callerCustomerRef?: string;
  scrubbedText: string;
  lang: Lang;
  llmHistory: string[];
  lastReferent: 'fd' | 'fd_public' | 'loan' | 'savings' | 'credit_card' | 'debit_card' | null;
  /**
   * Referent whose read was freshly *verified* (OTP-completed answer or
   * executed action) on THIS call for THIS line-matched customer. Pronoun
   * follow-ups ("uska amount...") may corefer only to this; a merely
   * proposed/staged or refused referent never qualifies.
   */
  verifiedReferent?: 'fd' | 'loan' | 'savings' | 'credit_card' | 'debit_card' | null;
  availableCardKinds: ('debit' | 'credit')[];
  availableSavingsLast4s: string[];
  availableSavingsAccounts?: { type: string; last4: string }[];
  hasPendingConfirmation: boolean;
  hasPendingOtp: boolean;
  /** Card resolved earlier on this call (correction continuity for card-less follow-ups). */
  selectedCard?: { kind: string; last4: string };
  pendingClarification?: {
    clarifyReason: string;
    originalUtterance: string;
  } | null;
}

export interface ProposerResult {
  proposal: {
    intent: string;
    slots: Record<string, unknown>;
    session_id: string;
    subject?: unknown;
  } | null;
  /** B2: multiple intents detected in one turn (split compound utterances). */
  tasks?: Array<{ intent: string; slots: Record<string, unknown>; session_id: string; subject?: unknown }>;
  diagnostic?: { protocol: string; status: string; reason?: string };
  rawText: string;
  draftReply?: string;
  confidence: number;
  detectedLang: Lang;
  needsClarification?: boolean;
  clarifyPrompt?: { en: string; hi: string };
  clarifyReason?: string;
  offTopic?: boolean;
  offTopicPrompt?: { en: string; hi: string };
  /** Caller asked the agent to reveal an OTP/PIN/CVV or a full card/account number. */
  secretDisclosure?: boolean;
  kbQuery?: string;
  ttftMs: number;
  totalMs: number;
  modeLabel: ProviderModeLabel;
  model: string;
  /** True when the rule-based ensemble disagrees or text is ambiguous */
  ensembleDisagreed?: boolean;
}

export interface LlmProposer {
  readonly id: LlmProviderId;
  readonly modeLabel: ProviderModeLabel;
  readonly model: string;
  isAvailable(): { ok: boolean; missingKey?: string };
  propose(ctx: ProposerContext): Promise<ProposerResult>;
}
