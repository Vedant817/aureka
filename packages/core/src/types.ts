/** Browser-safe shared wire types (no Node built-ins). */
export type Lang = 'en' | 'hi';
export type KillSwitchMode = 'normal' | 'info_only' | 'human_only';
export type SpeechProviderId = 'elevenlabs' | 'sarvam' | 'openai_compatible' | 'browser_local';
export type LlmProviderId =
  | 'nvidia'
  | 'groq'
  | 'ollama'
  | 'sarvam'
  | 'gemini'
  | 'anthropic'
  | 'openai_compatible'
  | 'offline_deterministic';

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
  runtimeSummaryText?: string;
  configuredKeys?: {
    sarvam: boolean;
    gemini: boolean;
    anthropic: boolean;
    openai_compatible: boolean;
  };
}
