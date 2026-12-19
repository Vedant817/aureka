import type { SpeechProviderId, SttProvider, StreamingSttProvider, StreamingTtsProvider, TtsProvider } from './interfaces.ts';
import { SarvamRealtimeSttProvider } from './sarvamStreaming.ts';
import { createSpeechProviders } from './speechProviders.ts';

/**
 * Role-based speech routing for using Sarvam and ElevenLabs together
 * efficiently (20 Dec 2026):
 *
 * - STT and TTS resolve independently (STT_PROVIDER / TTS_PROVIDER env
 *   override the combined SPEECH_PROVIDER), so e.g. Sarvam codemix STT can
 *   pair with ElevenLabs TTS and vice versa.
 * - With AUREKA_DUAL_PROVIDER=1, each role gets a language-aware preference
 *   chain and the caller falls through to the next provider on failure
 *   (HTTP/quota errors, missing keys, unsupported streaming):
 *     STT  hi* -> sarvam (realtime/codemix) -> elevenlabs (Scribe batch)
 *     STT  en  -> elevenlabs (Scribe) -> sarvam
 *     TTS  hi* -> sarvam (Bulbul pace + pronunciation dict) -> elevenlabs
 *     TTS  en  -> elevenlabs (disk-cached) -> sarvam
 *     TTS  mr* -> elevenlabs (multilingual) -> sarvam
 *   Rationale: Sarvam is Indic-first (codemix, pace, dict); ElevenLabs
 *   TTS is disk-cached so repeated English lines cost zero credits after
 *   first synthesis. Chains are availability-filtered: a provider with no
 *   key never enters a chain, so a missing key degrades to the other
 *   vendor instead of failing the turn.
 * - With dual off (default), chains contain exactly the resolved primary,
 *   preserving previous single-provider behavior.
 */

const SPEECH_IDS: SpeechProviderId[] = ['sarvam', 'elevenlabs', 'openai_compatible', 'browser_local'];

function normalizeId(value: string | undefined): SpeechProviderId | undefined {
  if (!value) return undefined;
  const v = value.trim() as SpeechProviderId;
  return SPEECH_IDS.includes(v) ? v : undefined;
}

export interface ResolvedSpeechRoles {
  sttId: SpeechProviderId;
  ttsId: SpeechProviderId;
  dual: boolean;
}

export function resolveSpeechRoles(
  speechProviderId: SpeechProviderId,
  env: NodeJS.ProcessEnv = process.env,
): ResolvedSpeechRoles {
  return {
    sttId: normalizeId(env.STT_PROVIDER) ?? speechProviderId,
    ttsId: normalizeId(env.TTS_PROVIDER) ?? speechProviderId,
    dual: env.AUREKA_DUAL_PROVIDER === '1',
  };
}

export function preferredSttOrder(lang: string, dual: boolean, primaryId: SpeechProviderId): SpeechProviderId[] {
  if (!dual) return [primaryId];
  return lang.startsWith('hi') ? ['sarvam', 'elevenlabs'] : ['elevenlabs', 'sarvam'];
}

export function preferredTtsOrder(lang: string, dual: boolean, primaryId: SpeechProviderId): SpeechProviderId[] {
  if (!dual) return [primaryId];
  if (lang.startsWith('hi')) return ['sarvam', 'elevenlabs'];
  if (lang.startsWith('mr')) return ['elevenlabs', 'sarvam'];
  return ['elevenlabs', 'sarvam'];
}

interface ProviderPair {
  stt: SttProvider;
  tts: TtsProvider;
}

export class SpeechProviderRouter {
  readonly dual: boolean;
  readonly primarySttId: SpeechProviderId;
  readonly primaryTtsId: SpeechProviderId;
  private pairs = new Map<SpeechProviderId, ProviderPair>();

  constructor(opts: { dual: boolean; sttId: SpeechProviderId; ttsId: SpeechProviderId }) {
    this.dual = opts.dual;
    this.primarySttId = opts.sttId;
    this.primaryTtsId = opts.ttsId;
  }

  /** Construct (once) and return the provider pair for an id. Sarvam STT is the realtime-streaming instance. */
  providersFor(id: SpeechProviderId): ProviderPair {
    const existing = this.pairs.get(id);
    if (existing) return existing;
    const created = createSpeechProviders(id);
    const pair: ProviderPair = {
      stt: id === 'sarvam' ? new SarvamRealtimeSttProvider() : created.stt,
      tts: created.tts,
    };
    this.pairs.set(id, pair);
    return pair;
  }

  /** Test/DI seam: prime a provider pair (e.g. fakes) without env or keys. */
  prime(id: SpeechProviderId, pair: Partial<ProviderPair>): void {
    const base = this.providersFor(id);
    this.pairs.set(id, { stt: pair.stt ?? base.stt, tts: pair.tts ?? base.tts });
  }

  sttFor(id: SpeechProviderId): SttProvider {
    return this.providersFor(id).stt;
  }

  ttsFor(id: SpeechProviderId): TtsProvider {
    return this.providersFor(id).tts;
  }

  private availableChain<T extends { isAvailable(): { ok: boolean } }>(
    ids: SpeechProviderId[],
    pick: (pair: ProviderPair) => T,
  ): T[] {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const provider = pick(this.providersFor(id));
      if (provider.isAvailable().ok) out.push(provider);
    }
    return out;
  }

  /** Ordered, availability-filtered STT chain (primary first when dual is off). */
  sttChain(lang: string): SttProvider[] {
    return this.availableChain(preferredSttOrder(lang, this.dual, this.primarySttId), (p) => p.stt);
  }

  /** Ordered, availability-filtered TTS chain (primary first when dual is off). */
  ttsChain(lang: string): TtsProvider[] {
    return this.availableChain(preferredTtsOrder(lang, this.dual, this.primaryTtsId), (p) => p.tts);
  }

  /** Streaming STT for a language: Sarvam realtime is the only streaming STT today. */
  streamingSttFor(lang: string): StreamingSttProvider | null {
    void lang;
    const stt = this.providersFor('sarvam').stt;
    return typeof (stt as StreamingSttProvider).transcribeStream === 'function'
      ? (stt as StreamingSttProvider)
      : null;
  }

  /** Streaming TTS for a language: Sarvam Bulbul HTTP stream is the only streaming TTS today. */
  streamingTtsFor(lang: string): StreamingTtsProvider | null {
    void lang;
    const tts = this.providersFor('sarvam').tts;
    return typeof (tts as StreamingTtsProvider).synthesizeStream === 'function'
      ? (tts as StreamingTtsProvider)
      : null;
  }
}
