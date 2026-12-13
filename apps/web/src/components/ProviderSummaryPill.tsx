import type {
  ProviderStatus,
  ProviderSummary,
  RoleProviderState,
} from "../types.ts";

function roleStateFromStatus(
  available: boolean,
  modeLabel: string,
): RoleProviderState {
  if (!available) return "MISSING_KEY";
  if (modeLabel === "FIXTURE") return "FIXTURE";
  return modeLabel === "OFFLINE_DEV" ? "OFFLINE_DEV" : "LIVE";
}

export function deriveProviderSummary(
  providers: ProviderStatus | null,
  explicitSummary?: ProviderSummary | null,
): {
  asr: RoleProviderState;
  tts: RoleProviderState;
  llm: RoleProviderState;
  liveCount: number;
  text: string;
} {
  if (explicitSummary) {
    const asr = explicitSummary.asr.runtimeState ?? explicitSummary.asr.state;
    const tts = explicitSummary.tts.runtimeState ?? explicitSummary.tts.state;
    const llm = explicitSummary.llm.runtimeState ?? explicitSummary.llm.state;
    return {
      asr,
      tts,
      llm,
      liveCount: [asr, tts, llm].filter((state) => state === "LIVE").length,
      text: `Providers: ASR ${asr} · TTS ${tts} · LLM ${llm}`,
    };
  }
  const speechState: RoleProviderState = providers
    ? roleStateFromStatus(
        providers.speech.available,
        providers.speech.modeLabel,
      )
    : "OFFLINE_DEV";
  const llmState: RoleProviderState = providers
    ? roleStateFromStatus(providers.llm.available, providers.llm.modeLabel)
    : "OFFLINE_DEV";
  const ttsState = providers?.tts
    ? roleStateFromStatus(providers.tts.available, providers.tts.modeLabel)
    : speechState;
  const liveCount = [speechState, ttsState, llmState].filter(
    (s) => s === "LIVE",
  ).length;
  return {
    asr: speechState,
    tts: ttsState,
    llm: llmState,
    liveCount,
    text: `Providers: ASR ${speechState} · TTS ${ttsState} · LLM ${llmState}`,
  };
}

export function ProviderSummaryPill(props: {
  providers: ProviderStatus | null;
  providerSummary?: ProviderSummary | null;
}) {
  if (!props.providers && !props.providerSummary) {
    return <span className="pill" data-testid="provider-summary-pill">Provider health unavailable</span>;
  }
  const s = deriveProviderSummary(props.providers, props.providerSummary);
  const pillClass = [s.asr, s.tts, s.llm].some(
    (state) => state === "MISSING_KEY" || state === "BLOCKED",
  )
    ? "pill warn"
    : s.liveCount > 0
      ? "pill ok"
      : "pill info";
  return (
    <span
      className={pillClass}
      data-testid="provider-summary-pill"
      data-status-evidence={props.providerSummary ? 'RUNTIME_GUARDED' : 'CONFIGURED_ONLY'}
      title="Runtime badges include local free-entitlement and budget guards. LIVE means enabled, not a connectivity, speech-quality or accuracy result. Legacy configuration-only summaries do not establish live acceptance."
    >
      {s.text}
      {!props.providerSummary && s.liveCount > 0
        ? " · CONFIGURED_ONLY (runtime unverified)"
        : ""}
    </span>
  );
}
