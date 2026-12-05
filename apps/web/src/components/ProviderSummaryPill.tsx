import type { ProviderStatus, ProviderSummary, RoleProviderState } from '../types.ts';

function roleStateFromStatus(available: boolean, modeLabel: string): RoleProviderState {
  if (!available) return 'MISSING_KEY';
  return modeLabel === 'OFFLINE_DEV' ? 'OFFLINE_DEV' : 'LIVE';
}

export function deriveProviderSummary(
  providers: ProviderStatus | null,
  explicitSummary?: ProviderSummary | null,
): { asr: RoleProviderState; tts: RoleProviderState; llm: RoleProviderState; liveCount: number; text: string } {
  if (explicitSummary) {
    const asr = explicitSummary.asr.state;
    const tts = explicitSummary.tts.state;
    const llm = explicitSummary.llm.state;
    return {
      asr,
      tts,
      llm,
      liveCount: explicitSummary.liveCount,
      text: `Providers: ASR ${asr} · TTS ${tts} · LLM ${llm}`,
    };
  }
  const speechState: RoleProviderState = providers
    ? roleStateFromStatus(providers.speech.available, providers.speech.modeLabel)
    : 'OFFLINE_DEV';
  const llmState: RoleProviderState = providers
    ? roleStateFromStatus(providers.llm.available, providers.llm.modeLabel)
    : 'OFFLINE_DEV';
  const liveCount = [speechState, speechState, llmState].filter((s) => s === 'LIVE').length;
  return {
    asr: speechState,
    tts: speechState,
    llm: llmState,
    liveCount,
    text: `Providers: ASR ${speechState} · TTS ${speechState} · LLM ${llmState}`,
  };
}

export function ProviderSummaryPill(props: {
  providers: ProviderStatus | null;
  providerSummary?: ProviderSummary | null;
}) {
  const s = deriveProviderSummary(props.providers, props.providerSummary);
  const pillClass =
    s.asr === 'MISSING_KEY' || s.tts === 'MISSING_KEY' || s.llm === 'MISSING_KEY'
      ? 'pill warn'
      : s.liveCount > 0
        ? 'pill ok'
        : 'pill info';
  return (
    <span className={pillClass} data-testid="provider-summary-pill" title="LIVE means a cloud adapter with a configured key; connectivity and accuracy are not checked by this badge.">
      {s.text}
    </span>
  );
}
