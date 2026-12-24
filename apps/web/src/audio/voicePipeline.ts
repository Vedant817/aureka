import { degradeToTelephony, resample } from '../../../../packages/voice/src/telephony.ts';
import type { Lang, SessionSnapshot } from '../types.ts';

const ASR_SAMPLE_RATE = 16000;
const CAPTURE_WORKLET_NAME = 'aureka-mic-capture';
const CAPTURE_WORKLET_SOURCE = `
class AurekaMicCaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0]?.[0];
    if (ch && ch.length) {
      const copy = new Float32Array(ch.length);
      copy.set(ch);
      this.port.postMessage(copy, [copy.buffer]);
    }
    return true;
  }
}
registerProcessor('${CAPTURE_WORKLET_NAME}', AurekaMicCaptureProcessor);
`;
const BARGE_IN_VOICED_MS = 240;
const BARGE_IN_PAUSE_MS = 120;
const MAX_VAD_FRAME_GAP_MS = 65;
const RECOGNITION_RETRY_MS = 250;
const MAX_RECOGNITION_RETRIES = 2;
const MIN_RECOGNITION_RUN_MS = 1000;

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

export class SpeechPlayer {
  private currentAudio: HTMLAudioElement | null = null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private playbackGen = 0;
  private speaking = false;
  private startedAt = 0;
  private activeText = '';
  private readonly onError: (message: string) => void;

  constructor(onError: (message: string) => void = () => undefined) {
    this.onError = onError;
  }

  heardProgress(): { ratio: number; source: 'audio_element' | 'speech_synthesis_clock_estimate' | 'not_measured' } {
    if (!this.speaking) return { ratio: 0, source: 'not_measured' };
    if (this.currentAudio && Number.isFinite(this.currentAudio.duration) && this.currentAudio.duration > 0) {
      return {
        ratio: Math.min(1, Math.max(0, this.currentAudio.currentTime / this.currentAudio.duration)),
        source: 'audio_element',
      };
    }
    if (this.currentUtterance && this.activeText) {
      const elapsed = performance.now() - this.startedAt;
      const expectedMs = Math.max(800, this.activeText.length * 62);
      return { ratio: Math.min(1, Math.max(0, elapsed / expectedMs)), source: 'speech_synthesis_clock_estimate' };
    }
    return { ratio: 0, source: 'not_measured' };
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  stop(): number {
    const t0 = performance.now();
    const audio = this.currentAudio;
    const utterance = this.currentUtterance;
    this.finishPlayback(this.playbackGen);
    audio?.pause();
    if (utterance) window.speechSynthesis.cancel();
    return Math.round(performance.now() - t0);
  }

  private finishPlayback(generation: number): boolean {
    if (generation !== this.playbackGen) return false;
    this.playbackGen++;
    if (this.currentAudio) {
      this.currentAudio.onended = null;
      this.currentAudio.onerror = null;
    }
    if (this.currentUtterance) {
      this.currentUtterance.onstart = null;
      this.currentUtterance.onend = null;
      this.currentUtterance.onerror = null;
    }
    this.currentAudio = null;
    this.currentUtterance = null;
    this.speaking = false;
    this.startedAt = 0;
    this.activeText = '';
    return true;
  }

  async play(
    text: string,
    lang: Lang,
    tts?: { audioBase64: string; mimeType: string; isSilentOffline?: boolean; spokenText?: string },
  ): Promise<void> {
    this.stop();
    const generation = this.playbackGen;
    const spoken = tts?.spokenText ?? text;
    const fail = () => {
      if (this.finishPlayback(generation)) this.onError('Speech playback is unavailable. Read the reply in the transcript.');
    };
    if (tts && !tts.isSilentOffline && tts.audioBase64) {
      try {
        const audio = new Audio(`data:${tts.mimeType};base64,${tts.audioBase64}`);
        this.currentAudio = audio;
        audio.onended = () => { this.finishPlayback(generation); };
        audio.onerror = fail;
        await audio.play();
        if (generation === this.playbackGen) this.speaking = true;
      } catch {
        fail();
      }
      return;
    }

    if (!spoken) return;
    if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance !== 'function') {

      fail();
      return;
    }

    try {
      const u = new SpeechSynthesisUtterance(spoken);
      u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
      u.rate = 1.02;
      this.currentUtterance = u;
      u.onstart = () => {
        if (generation !== this.playbackGen) return;
        this.activeText = spoken;
        this.startedAt = performance.now();
        this.speaking = true;
      };
      u.onend = () => { this.finishPlayback(generation); };
      u.onerror = fail;
      window.speechSynthesis.speak(u);
    } catch {
      fail();
    }
  }

  /**
   * Incremental playback of a streaming-TTS event source (Sarvam chunk
   * events). Uses MediaSource when available so audio starts at the first
   * chunk; otherwise collects chunks and plays the completed blob.
   * Returns first-byte timing so callers can surface real streaming latency.
   */
  async playStream(
    text: string,
    events: AsyncIterable<{ chunk: string } | { done: true; mimeType?: string }>,
  ): Promise<{ firstByteMs: number; chunks: number }> {
    this.stop();
    const generation = this.playbackGen;
    const startedAt = performance.now();
    const fail = () => {
      if (this.finishPlayback(generation)) this.onError('Speech playback is unavailable. Read the reply in the transcript.');
    };
    const collected: Uint8Array[] = [];
    let firstByteMs = 0;
    let chunkCount = 0;
    let mimeType = 'audio/mpeg';
    const decode = (b64: string): Uint8Array => {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    };

    let mediaSource: MediaSource | null = null;
    let sourceBuffer: SourceBuffer | null = null;
    let audio: HTMLAudioElement | null = null;
    let playAttempted = false;
    const queue: Uint8Array[] = [];
    let streamEnded = false;
    const tryPlay = () => {
      if (audio && sourceBuffer && !playAttempted) {
        playAttempted = true;
        this.speaking = true;
        this.startedAt = performance.now();
        this.activeText = text;
        void audio.play().catch(() => undefined);
      }
    };
    const pump = () => {
      if (!sourceBuffer || sourceBuffer.updating) return;
      const next = queue.shift();
      if (!next) {
        if (streamEnded && mediaSource?.readyState === 'open') {
          try {
            mediaSource.endOfStream();
          } catch {
            // Already ended.
          }
        }
        return;
      }
      try {
        sourceBuffer.appendBuffer(next.buffer.slice(next.byteOffset, next.byteOffset + next.byteLength) as ArrayBuffer);
        tryPlay();
      } catch {
        fail();
      }
    };
    if (typeof window !== 'undefined' && 'MediaSource' in window && MediaSource.isTypeSupported('audio/mpeg')) {
      try {
        mediaSource = new MediaSource();
        const msUrl = URL.createObjectURL(mediaSource);
        audio = new Audio(msUrl);
        this.currentAudio = audio;
        const releaseMsUrl = () => URL.revokeObjectURL(msUrl);
        audio.onended = () => {
          releaseMsUrl();
          this.finishPlayback(generation);
        };
        audio.onerror = () => {
          releaseMsUrl();
          fail();
        };
        mediaSource.addEventListener(
          'sourceopen',
          () => {
            try {
              sourceBuffer = mediaSource!.addSourceBuffer('audio/mpeg');
            } catch {
              fail();
              return;
            }
            sourceBuffer.addEventListener('updateend', pump);
            pump();
          },
          { once: true },
        );
      } catch {
        mediaSource = null;
        audio = null;
      }
    }

    try {
      for await (const ev of events) {
        if (generation !== this.playbackGen) return { firstByteMs, chunks: chunkCount };
        if ('done' in ev) {
          if (ev.mimeType) mimeType = ev.mimeType;
          break;
        }
        const bytes = decode(ev.chunk);
        if (firstByteMs === 0) firstByteMs = performance.now() - startedAt;
        chunkCount++;
        collected.push(bytes);
        if (mediaSource && audio) {
          queue.push(bytes);
          pump();
        }
      }
    } catch (err) {
      // Unsupported-provider errors must reach the caller untouched so it
      // can fall back to whole-clip replay without an error banner.
      if ((err as { code?: string })?.code === 'STREAMING_TTS_UNSUPPORTED') throw err;
      fail();
      throw new Error('TTS_STREAM_PLAYBACK_FAILED');
    }
    streamEnded = true;
    if (generation !== this.playbackGen) return { firstByteMs, chunks: chunkCount };
    if (mediaSource && audio) {
      pump();
      return { firstByteMs, chunks: chunkCount };
    }
    try {
      const blob = new Blob(
        collected.map((b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer),
        { type: mimeType },
      );
      const blobUrl = URL.createObjectURL(blob);
      const el = new Audio(blobUrl);
      this.currentAudio = el;
      const releaseBlobUrl = () => URL.revokeObjectURL(blobUrl);
      el.onended = () => {
        releaseBlobUrl();
        this.finishPlayback(generation);
      };
      el.onerror = () => {
        releaseBlobUrl();
        fail();
      };
      await el.play();
      if (generation === this.playbackGen) {
        this.speaking = true;
        this.startedAt = performance.now();
        this.activeText = text;
      }
    } catch {
      fail();
    }
    return { firstByteMs, chunks: chunkCount };
  }
}

/** Encodes Float32 PCM mono samples to raw 16-bit PCM base64 (no WAV header, for streaming STT frames). */
export function encodePcm16Base64(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export interface VadCallbacks {
  onRms: (rms: number) => void;
  onBargeIn: (stopLatencyMs: number, heard?: { ratio: number; source: string }) => void;
  onAudioTurn: (wavBase64: string, vadMs: number) => void;
  onBrowserTranscript: (text: string) => void;
  onError: (msg: string) => void;
  /** Streaming STT (Sarvam realtime): when useStreaming() is true at utterance start, PCM16 chunks stream via onStreamingChunk and onStreamingEnd replaces onAudioTurn for that utterance. */
  useStreaming?: () => boolean;
  onStreamingStart?: () => void;
  onStreamingChunk?: (pcmBase64: string) => void;
  onStreamingEnd?: () => void;
}

interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort?: () => void;
}

interface BargeInCandidate {
  startedAt: number;
  lastVoicedAt: number;
  voicedMs: number;
  previousFrameVoiced: boolean;
}

/**
 * Real browser WebAudio RMS VAD + barge-in controller.
 * Accumulates >=240ms above 0.032 RMS, allowing short pauses between voiced frames,
 * and captures either Web SpeechRecognition text (offline browser_local) or 16 kHz PCM WAV (cloud STT).
 */
export class BrowserMicVadController {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private processor: AudioNode | null = null;
  private workletUrl: string | null = null;
  private rafId = 0;
  private recognition: SpeechRecLike | null = null;
  private recognitionRestart: ReturnType<typeof setTimeout> | null = null;
  private recognitionRetries = 0;
  private mutedForKeypad = false;
  private listenDisarmed = false;
  private active = false;
  private captureGen = 0;
  private startInFlight: Promise<void> | null = null;
  private bargeInCandidate: BargeInCandidate | null = null;
  private speechActive = false;
  private silenceAt = 0;
  private recordedChunks: Float32Array[] = [];
  private streamedBlocks = 0;
  private streamingActive = false;
  private sampleRate = 16000;
  private player: SpeechPlayer;
  private cb: VadCallbacks;
  private bargeInTriggeredThisUtterance = false;
  private mode: 'browser_local' | 'cloud' = 'browser_local';
  private lang: Lang = 'en';
  private condition: SessionSnapshot['condition'] = 'clean';

  constructor(player: SpeechPlayer, cb: VadCallbacks) {
    this.player = player;
    this.cb = cb;
  }

  setMode(mode: 'browser_local' | 'cloud', lang: Lang, condition: SessionSnapshot['condition'] = 'clean') {
    const modeChanged = this.mode !== mode;
    const langChanged = this.lang !== lang;
    const conditionChanged = this.condition !== condition;
    this.mode = mode;
    this.lang = lang;
    this.condition = condition;

    if (modeChanged || conditionChanged) {
      this.resetUtteranceBuffer();
    }
    if (!this.active) return;

    if (modeChanged || langChanged) {
      this.recognitionRetries = 0;
      this.stopRecognition();
    }
    this.startRecognition();
  }

  private effectiveMuted() {
    return this.mutedForKeypad || this.listenDisarmed;
  }

  /**
   * S01 web half: gate capture/recognition on the server listen-arm state.
   * The server disarms listen before the greeting is issued and while an OTP
   * is outstanding; while disarmed the mic track is disabled, no cloud WAV is
   * captured and browser_local recognition is not started. Independent of
   * the keypad mute — either one mutes.
   */
  setListenArmed(armed: boolean) {
    const disarmed = !armed;
    if (this.listenDisarmed === disarmed) return;
    this.listenDisarmed = disarmed;
    this.stream?.getAudioTracks().forEach((track) => { track.enabled = !this.effectiveMuted(); });
    this.resetUtteranceBuffer();
    if (!this.active) return;

    if (this.effectiveMuted()) {
      this.stopRecognition();
    } else if (this.mode === 'browser_local') {
      this.startRecognition();
    }
  }

  isListenArmed() {
    return !this.listenDisarmed;
  }

  /** Rule 4: Mute mic & ASR immediately whenever keypad drawer is open, and resume cleanly when closed. */
  setKeypadMuted(muted: boolean) {
    if (this.mutedForKeypad === muted) return;
    this.mutedForKeypad = muted;
    this.stream?.getAudioTracks().forEach((track) => { track.enabled = !this.effectiveMuted(); });
    this.resetUtteranceBuffer();
    if (!this.active) return;

    if (this.effectiveMuted()) {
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
        this.cb.onError('Microphone access is unavailable in this browser. Type your message to continue.');
        return;
      }

      let acquiredStream: MediaStream | null = null;
      let createdCtx: AudioContext | null = null;
      let createdProc: AudioNode | null = null;
      let createdWorkletUrl: string | null = null;
      const disposeProc = (node: AudioNode | null, url: string | null) => {
        if (node && 'port' in node) {
          (node as AudioWorkletNode).port.onmessage = null;
        }
        node?.disconnect();
        if (url) URL.revokeObjectURL(url);
      };

      try {
        acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        acquiredStream.getAudioTracks().forEach((track) => { track.enabled = !this.effectiveMuted(); });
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

        const pushChunk = (ch: Float32Array) => {
          if (myGen !== this.captureGen || !this.active || this.effectiveMuted() || !this.speechActive || this.mode !== 'cloud') {
            return;
          }
          this.recordedChunks.push(ch);
        };

        if (typeof AudioWorkletNode === 'function' && createdCtx.audioWorklet) {
          try {
            const blob = new Blob([CAPTURE_WORKLET_SOURCE], { type: 'application/javascript' });
            createdWorkletUrl = URL.createObjectURL(blob);
            await createdCtx.audioWorklet.addModule(createdWorkletUrl);
            const worklet = new AudioWorkletNode(createdCtx, CAPTURE_WORKLET_NAME, {
              numberOfInputs: 1,
              numberOfOutputs: 1,
              outputChannelCount: [1],
              channelCount: 1,
            });
            worklet.port.onmessage = (ev: MessageEvent<Float32Array>) => {
              if (ev.data instanceof Float32Array) pushChunk(ev.data);
            };
            src.connect(worklet);
            worklet.connect(createdCtx.destination);
            createdProc = worklet;
          } catch {
            if (createdWorkletUrl) {
              URL.revokeObjectURL(createdWorkletUrl);
              createdWorkletUrl = null;
            }
          }
        }
        if (!createdProc) {
          const fallback = createdCtx.createScriptProcessor(2048, 1, 1);
          fallback.onaudioprocess = (ev) => {
            pushChunk(new Float32Array(ev.inputBuffer.getChannelData(0)));
          };
          src.connect(fallback);
          fallback.connect(createdCtx.destination);
          createdProc = fallback;
        }

        if (myGen !== this.captureGen) {
          disposeProc(createdProc, createdWorkletUrl);
          createdCtx.close().catch(() => undefined);
          acquiredStream.getTracks().forEach((t) => t.stop());
          return;
        }

        this.stream = acquiredStream;
        this.ctx = createdCtx;
        this.processor = createdProc;
        this.workletUrl = createdWorkletUrl;
        this.active = true;
        this.resetUtteranceBuffer();

        if (this.mode === 'browser_local' && !this.effectiveMuted()) {
          this.startRecognition();
        }
        if (myGen !== this.captureGen) return;

        const timeData = new Float32Array(analyser.fftSize);
        const tick = () => {
          if (!this.active || myGen !== this.captureGen) return;
          analyser.getFloatTimeDomainData(timeData);
          let sum = 0;
          for (let i = 0; i < timeData.length; i++) sum += timeData[i] * timeData[i];
          const rms = this.effectiveMuted() ? 0 : Math.sqrt(sum / timeData.length);
          this.cb.onRms(rms);

          const now = performance.now();
          const SPEECH_THRESH = 0.032;
          const END_SILENCE_MS = 650;
          const voiced = !this.effectiveMuted() && rms > SPEECH_THRESH;

          if (voiced) {
            if (!this.speechActive) {
              this.speechActive = true;
              this.bargeInTriggeredThisUtterance = false;
              this.recordedChunks = [];
              this.streamedBlocks = 0;
              this.streamingActive = this.cb.useStreaming?.() ?? false;
              if (this.streamingActive) this.cb.onStreamingStart?.();
            }
            this.silenceAt = now;
          }
          this.observeBargeIn(now, voiced);
          if (this.speechActive && this.streamingActive) {
            while (this.streamedBlocks < this.recordedChunks.length) {
              const block = this.recordedChunks[this.streamedBlocks++];
              const cleanBlock = resample(block, this.sampleRate, ASR_SAMPLE_RATE);
              const pcmBlock = this.condition === 'telephony_8khz_g711' ? degradeToTelephony(cleanBlock).samples : cleanBlock;
              this.cb.onStreamingChunk?.(encodePcm16Base64(pcmBlock));
            }
          }
          if (this.speechActive && now - this.silenceAt >= END_SILENCE_MS) {
            const totalSamples = this.recordedChunks.reduce((n, c) => n + c.length, 0);
            if (this.streamingActive) {
              while (this.streamedBlocks < this.recordedChunks.length) {
                const block = this.recordedChunks[this.streamedBlocks++];
                const cleanBlock = resample(block, this.sampleRate, ASR_SAMPLE_RATE);
                const pcmBlock = this.condition === 'telephony_8khz_g711' ? degradeToTelephony(cleanBlock).samples : cleanBlock;
                this.cb.onStreamingChunk?.(encodePcm16Base64(pcmBlock));
              }
              this.cb.onStreamingEnd?.();
              this.streamingActive = false;
            } else if (!this.effectiveMuted() && this.mode === 'cloud' && totalSamples > this.sampleRate * 0.25) {
              const merged = new Float32Array(totalSamples);
              let off = 0;
              for (const c of this.recordedChunks) {
                merged.set(c, off);
                off += c.length;
              }
              const clean = resample(merged, this.sampleRate, ASR_SAMPLE_RATE);
              const pcm = this.condition === 'telephony_8khz_g711' ? degradeToTelephony(clean).samples : clean;
              this.cb.onAudioTurn(encodeFloat32WavBase64(pcm, ASR_SAMPLE_RATE), Math.round(now - this.silenceAt));
            }
            this.speechActive = false;
            this.recordedChunks = [];
            this.streamedBlocks = 0;
          }
          this.rafId = requestAnimationFrame(tick);
        };
        this.rafId = requestAnimationFrame(tick);
      } catch (err) {
        disposeProc(createdProc, createdWorkletUrl);
        createdCtx?.close().catch(() => undefined);
        acquiredStream?.getTracks().forEach((t) => t.stop());
        if (myGen !== this.captureGen) return;
        this.active = false;
        throw err;
      }
    })();

    const pendingStart = run.finally(() => {
      if (this.startInFlight === pendingStart) this.startInFlight = null;
    });
    this.startInFlight = pendingStart;
    return pendingStart;
  }

  stop() {
    this.captureGen += 1;
    this.active = false;
    this.startInFlight = null;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.stopRecognition();
    this.recognitionRetries = 0;
    this.resetUtteranceBuffer();
    if (this.processor && 'port' in this.processor) {
      (this.processor as AudioWorkletNode).port.onmessage = null;
    }
    this.processor?.disconnect();
    this.processor = null;
    if (this.workletUrl) {
      URL.revokeObjectURL(this.workletUrl);
      this.workletUrl = null;
    }
    this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.cb.onRms(0);
  }

  private resetUtteranceBuffer() {
    // An active streaming utterance must be ended explicitly (e.g. listen
    // disarm after barge-in, keypad mute, stop) or the server stream is
    // orphaned until its safety timeout.
    if (this.streamingActive) {
      this.streamingActive = false;
      this.cb.onStreamingEnd?.();
    }
    this.speechActive = false;
    this.recordedChunks = [];
    this.streamedBlocks = 0;
    this.streamingActive = false;
    this.bargeInCandidate = null;
    this.silenceAt = 0;
    this.bargeInTriggeredThisUtterance = false;
  }

  private observeBargeIn(now: number, voiced: boolean) {
    if (this.effectiveMuted() || !this.player.isSpeaking() || this.bargeInTriggeredThisUtterance) {
      this.bargeInCandidate = null;
      return;
    }

    const candidate = this.bargeInCandidate;
    const gap = candidate ? now - candidate.lastVoicedAt : Infinity;
    if (!voiced) {
      if (candidate) candidate.previousFrameVoiced = false;
      if (gap > BARGE_IN_PAUSE_MS) this.bargeInCandidate = null;
      return;
    }

    // Do not carry voice evidence across a throttled frame gap or separated noise.
    if (!candidate || gap > BARGE_IN_PAUSE_MS || (candidate.previousFrameVoiced && gap > MAX_VAD_FRAME_GAP_MS)) {
      this.bargeInCandidate = { startedAt: now, lastVoicedAt: now, voicedMs: 0, previousFrameVoiced: true };
      return;
    }
    if (candidate.previousFrameVoiced) candidate.voicedMs += gap;
    candidate.lastVoicedAt = now;
    candidate.previousFrameVoiced = true;
    if (candidate.voicedMs < BARGE_IN_VOICED_MS) return;

    this.bargeInTriggeredThisUtterance = true;
    const heard = this.player.heardProgress();
    const stopMs = this.player.stop();
    this.cb.onBargeIn(Math.round(now - candidate.startedAt) + stopMs, heard);
  }

  private canRecognize() {
    return this.active && !this.effectiveMuted() && this.mode === 'browser_local';
  }

  private startRecognition() {
    if (this.recognition || this.recognitionRestart !== null || !this.canRecognize()) return;
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    const SpeechRec = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (typeof SpeechRec !== 'function') {
      this.failRecognition('This browser does not offer speech recognition. Type your message to continue.');
      return;
    }

    const myGen = this.captureGen;
    const startedAt = performance.now();
    try {
      const rec = new (SpeechRec as new () => SpeechRecLike)();
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = this.lang === 'hi' ? 'hi-IN' : 'en-IN';
      rec.onresult = (ev) => {
        if (this.recognition !== rec || myGen !== this.captureGen || !this.canRecognize()) {
          return;
        }
        const finalTranscripts: string[] = [];
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const result = ev.results[i];
          if (result.isFinal && result[0]?.transcript) finalTranscripts.push(result[0].transcript.trim());
        }
        const text = finalTranscripts.filter(Boolean).join(' ');
        if (text) {
          this.recognitionRetries = 0;
          this.cb.onBrowserTranscript(text);
        }
      };
      rec.onerror = ({ error }) => {
        if (this.recognition !== rec || error === 'no-speech') return;
        if (error === 'network' || error === 'aborted') {
          this.stopRecognition();
          this.scheduleRecognitionRestart(myGen, true);
        } else {
          this.failRecognition('Browser speech recognition stopped. Type your message or enable the microphone again.');
        }
      };
      rec.onend = () => {
        if (this.recognition !== rec) return;
        this.recognition = null;
        // Normal idle endings can rearm. Rapid end/restart loops count as failures.
        this.scheduleRecognitionRestart(myGen, performance.now() - startedAt < MIN_RECOGNITION_RUN_MS);
      };
      this.recognition = rec;
      rec.start();
    } catch (error) {
      if (error instanceof Error && ['AbortError', 'NetworkError', 'InvalidStateError'].includes(error.name)) {
        this.stopRecognition();
        this.scheduleRecognitionRestart(myGen, true);
      } else {
        this.failRecognition('Browser speech recognition could not start. Type your message or enable the microphone again.');
      }
    }
  }

  private scheduleRecognitionRestart(generation: number, failed: boolean) {
    if (generation !== this.captureGen || !this.canRecognize()) return;
    if (failed && this.recognitionRetries >= MAX_RECOGNITION_RETRIES) {
      this.failRecognition('Browser speech recognition could not recover. Type your message or enable the microphone again.');
      return;
    }
    const timer = setTimeout(() => {
      if (timer !== this.recognitionRestart) return;
      this.recognitionRestart = null;
      if (generation !== this.captureGen || !this.canRecognize()) return;
      if (failed) this.recognitionRetries++;
      this.startRecognition();
    }, RECOGNITION_RETRY_MS);
    this.recognitionRestart = timer;
  }

  private failRecognition(message: string) {
    this.stop();
    this.cb.onError(message);
  }

  private stopRecognition() {
    if (this.recognitionRestart !== null) {
      clearTimeout(this.recognitionRestart);
      this.recognitionRestart = null;
    }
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
