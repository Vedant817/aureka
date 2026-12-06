import type { Lang } from '../types.ts';

/** Encodes Float32 PCM mono samples to a 16-bit PCM WAV buffer as base64. */
export function encodeFloat32WavBase64(samples: Float32Array, sampleRate = 16000): string {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function downsampleTo16k(input: Float32Array, inRate: number): Float32Array {
  if (inRate === 16000) return input;
  const ratio = inRate / 16000;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    out[i] = input[Math.min(input.length - 1, Math.floor(i * ratio))];
  }
  return out;
}

export class SpeechPlayer {
  private currentAudio: HTMLAudioElement | null = null;
  private speaking = false;
  private startedAt = 0;
  private activeText = '';

  heardProgress(): { ratio: number; source: 'audio_element' | 'speech_synthesis_clock_estimate' | 'not_measured' } {
    if (this.currentAudio && Number.isFinite(this.currentAudio.duration) && this.currentAudio.duration > 0) {
      return {
        ratio: Math.min(1, Math.max(0, this.currentAudio.currentTime / this.currentAudio.duration)),
        source: 'audio_element',
      };
    }
    if (this.speaking && this.startedAt > 0 && this.activeText) {
      const elapsed = performance.now() - this.startedAt;
      const expectedMs = Math.max(800, this.activeText.length * 62);
      return { ratio: Math.min(1, Math.max(0, elapsed / expectedMs)), source: 'speech_synthesis_clock_estimate' };
    }
    return { ratio: 0, source: 'not_measured' };
  }

  isSpeaking(): boolean {
    return (
      this.speaking ||
      (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking)
    );
  }

  stop(): number {
    const t0 = performance.now();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.currentTime = 0;
      this.currentAudio = null;
    }
    this.speaking = false;
    return Math.round(performance.now() - t0);
  }

  async play(
    text: string,
    lang: Lang,
    tts?: { audioBase64: string; mimeType: string; isSilentOffline?: boolean; spokenText?: string },
  ): Promise<void> {
    this.stop();
    this.activeText = tts?.spokenText ?? text;
    this.startedAt = performance.now();
    if (tts && !tts.isSilentOffline && tts.audioBase64) {
      const url = `data:${tts.mimeType};base64,${tts.audioBase64}`;
      const audio = new Audio(url);
      this.currentAudio = audio;
      this.speaking = true;
      audio.onended = () => {
        this.speaking = false;
        this.currentAudio = null;
      };
      audio.onerror = () => {
        this.speaking = false;
        this.currentAudio = null;
      };
      await audio.play().catch(() => {
        this.speaking = false;
      });
      return;
    }

    const spoken = tts?.spokenText ?? text;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && spoken) {
      const u = new SpeechSynthesisUtterance(spoken);
      u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
      u.rate = 1.02;
      this.speaking = true;
      u.onend = () => {
        this.speaking = false;
      };
      u.onerror = () => {
        this.speaking = false;
      };
      window.speechSynthesis.speak(u);
    }
  }
}

export interface VadCallbacks {
  onRms: (rms: number) => void;
  onBargeIn: (stopLatencyMs: number, heard?: { ratio: number; source: string }) => void;
  onAudioTurn: (wavBase64: string, vadMs: number) => void;
  onBrowserTranscript: (text: string) => void;
  onError: (msg: string) => void;
}

interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort?: () => void;
}

/**
 * Real browser WebAudio RMS VAD + barge-in controller.
 * Sustains >0.032 RMS for ~240ms before firing barge-in (tolerates brief backchannel noise)
 * and captures either Web SpeechRecognition text (offline browser_local) or 16 kHz PCM WAV (cloud STT).
 */
export class BrowserMicVadController {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private rafId = 0;
  private recognition: SpeechRecLike | null = null;
  private mutedForKeypad = false;
  private active = false;
  private captureGen = 0;
  private startInFlight: Promise<void> | null = null;
  private speechOnsetAt = 0;
  private speechActive = false;
  private silenceAt = 0;
  private recordedChunks: Float32Array[] = [];
  private sampleRate = 16000;
  private player: SpeechPlayer;
  private cb: VadCallbacks;
  private bargeInTriggeredThisUtterance = false;
  private mode: 'browser_local' | 'cloud' = 'browser_local';
  private lang: Lang = 'en';

  constructor(player: SpeechPlayer, cb: VadCallbacks) {
    this.player = player;
    this.cb = cb;
  }

  setMode(mode: 'browser_local' | 'cloud', lang: Lang) {
    const modeChanged = this.mode !== mode;
    const langChanged = this.lang !== lang;
    this.mode = mode;
    this.lang = lang;

    if (modeChanged) {
      this.resetUtteranceBuffer();
    }
    if (!this.active) return;

    if (mode === 'cloud') {
      this.stopRecognition();
    } else if (!this.mutedForKeypad && (modeChanged || langChanged || !this.recognition)) {
      this.stopRecognition();
      this.startRecognition();
    }
  }

  /** Rule 4: Mute mic & ASR immediately whenever keypad drawer is open, and resume cleanly when closed. */
  setKeypadMuted(muted: boolean) {
    if (this.mutedForKeypad === muted) return;
    this.mutedForKeypad = muted;
    this.stream?.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    this.resetUtteranceBuffer();
    if (!this.active) return;

    if (muted) {
      this.stopRecognition();
    } else if (this.mode === 'browser_local') {
      this.startRecognition();
    }
  }

  isRunning() {
    return this.active;
  }

  async start(): Promise<void> {
    if (this.active) return;
    if (this.startInFlight) return this.startInFlight;

    const myGen = ++this.captureGen;
    const run = (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        this.cb.onError('Browser navigator.mediaDevices.getUserMedia is unavailable.');
        return;
      }

      let acquiredStream: MediaStream | null = null;
      let createdCtx: AudioContext | null = null;
      let createdProc: ScriptProcessorNode | null = null;

      try {
        acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        acquiredStream.getAudioTracks().forEach((track) => { track.enabled = !this.mutedForKeypad; });
        if (myGen !== this.captureGen) {
          acquiredStream.getTracks().forEach((t) => t.stop());
          return;
        }

        createdCtx = new AudioContext();
        this.sampleRate = createdCtx.sampleRate;
        const src = createdCtx.createMediaStreamSource(acquiredStream);
        const analyser = createdCtx.createAnalyser();
        analyser.fftSize = 1024;
        src.connect(analyser);

        createdProc = createdCtx.createScriptProcessor(2048, 1, 1);
        createdProc.onaudioprocess = (ev) => {
          if (myGen !== this.captureGen || !this.active || this.mutedForKeypad || !this.speechActive || this.mode !== 'cloud') {
            return;
          }
          const ch = ev.inputBuffer.getChannelData(0);
          this.recordedChunks.push(new Float32Array(ch));
        };
        src.connect(createdProc);
        createdProc.connect(createdCtx.destination);

        if (myGen !== this.captureGen) {
          createdProc.disconnect();
          createdCtx.close().catch(() => undefined);
          acquiredStream.getTracks().forEach((t) => t.stop());
          return;
        }

        this.stream = acquiredStream;
        this.ctx = createdCtx;
        this.processor = createdProc;
        this.active = true;
        this.resetUtteranceBuffer();

        if (this.mode === 'browser_local' && !this.mutedForKeypad) {
          this.startRecognition();
        }

        const timeData = new Float32Array(analyser.fftSize);
        const tick = () => {
          if (!this.active || myGen !== this.captureGen) return;
          analyser.getFloatTimeDomainData(timeData);
          let sum = 0;
          for (let i = 0; i < timeData.length; i++) sum += timeData[i] * timeData[i];
          const rms = this.mutedForKeypad ? 0 : Math.sqrt(sum / timeData.length);
          this.cb.onRms(rms);

          const now = performance.now();
          const SPEECH_THRESH = 0.032;
          const BARGE_IN_MS = 240;
          const END_SILENCE_MS = 650;

          if (!this.mutedForKeypad && rms > SPEECH_THRESH) {
            if (!this.speechActive) {
              this.speechActive = true;
              this.speechOnsetAt = now;
              this.bargeInTriggeredThisUtterance = false;
              this.recordedChunks = [];
            }
            this.silenceAt = now;
            if (this.player.isSpeaking() && !this.bargeInTriggeredThisUtterance && now - this.speechOnsetAt >= BARGE_IN_MS) {
              this.bargeInTriggeredThisUtterance = true;
              const heard = this.player.heardProgress();
              const stopMs = this.player.stop();
              this.cb.onBargeIn(Math.max(stopMs, Math.round(now - this.speechOnsetAt)), heard);
            }
          } else if (this.speechActive && now - this.silenceAt >= END_SILENCE_MS) {
            const totalSamples = this.recordedChunks.reduce((n, c) => n + c.length, 0);
            if (!this.mutedForKeypad && this.mode === 'cloud' && totalSamples > this.sampleRate * 0.25) {
              const merged = new Float32Array(totalSamples);
              let off = 0;
              for (const c of this.recordedChunks) {
                merged.set(c, off);
                off += c.length;
              }
              const ds = downsampleTo16k(merged, this.sampleRate);
              this.cb.onAudioTurn(encodeFloat32WavBase64(ds, 16000), END_SILENCE_MS);
            }
            this.speechActive = false;
            this.recordedChunks = [];
          }
          this.rafId = requestAnimationFrame(tick);
        };
        this.rafId = requestAnimationFrame(tick);
      } catch (err) {
        createdProc?.disconnect();
        createdCtx?.close().catch(() => undefined);
        acquiredStream?.getTracks().forEach((t) => t.stop());
        this.active = false;
        throw err;
      }
    })();

    this.startInFlight = run.finally(() => {
      if (this.startInFlight === run) this.startInFlight = null;
    });
    return this.startInFlight;
  }

  stop() {
    this.captureGen += 1;
    this.active = false;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.stopRecognition();
    this.resetUtteranceBuffer();
    this.processor?.disconnect();
    this.processor = null;
    this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.cb.onRms(0);
  }

  private resetUtteranceBuffer() {
    this.speechActive = false;
    this.recordedChunks = [];
    this.speechOnsetAt = 0;
    this.silenceAt = 0;
    this.bargeInTriggeredThisUtterance = false;
  }

  private startRecognition() {
    if (this.recognition || !this.active || this.mutedForKeypad || this.mode !== 'browser_local') return;
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    const SpeechRec = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const myGen = this.captureGen;
    try {
      const rec = new (SpeechRec as new () => SpeechRecLike)();
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = this.lang === 'hi' ? 'hi-IN' : 'en-IN';
      rec.onresult = (ev) => {
        if (myGen !== this.captureGen || !this.active || this.mutedForKeypad || this.mode !== 'browser_local') {
          return;
        }
        const last = ev.results[ev.results.length - 1];
        const text = last?.[0]?.transcript?.trim();
        if (text) this.cb.onBrowserTranscript(text);
      };
      rec.onerror = () => {
        // Ignore non-fatal browser speech idle timeouts
      };
      rec.onend = () => {
        if (this.recognition !== rec) return;
        this.recognition = null;
        if (myGen === this.captureGen && this.active && !this.mutedForKeypad && this.mode === 'browser_local') {
          this.startRecognition();
        }
      };
      rec.start();
      this.recognition = rec;
    } catch {
      this.recognition = null;
    }
  }

  private stopRecognition() {
    const rec = this.recognition;
    if (!rec) return;
    this.recognition = null;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    try {
      if (typeof rec.abort === 'function') rec.abort();
      else rec.stop();
    } catch {
      // ignore stopped state
    }
  }
}
