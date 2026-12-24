import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { SarvamAIClient } from 'sarvamai';
import { ProviderMissingKeyError, type SttStreamResult, type StreamingSttProvider } from './interfaces.ts';
import { SarvamSttProvider } from './speechProviders.ts';
import { UsageBlockedError, UsageLedger, quotaFetch, serviceLimits } from './quotaClient.ts';

/**
 * Sarvam long-audio (Batch) and realtime streaming STT, built on the
 * official sarvamai JS SDK (docs.sarvam.ai, Dec 2026). Both paths go
 * through the local quota ledger first: one reserve per batch job /
 * realtime session, host pinned by configuration, verified-services gate
 * identical to quotaFetch. SDK-internal HTTP calls are not individually
 * ledgered; the job/session reservation is the accounting unit.
 */
async function paceBeforeReserve(): Promise<void> {
  const limits = serviceLimits('sarvam');
  const ledger = new UsageLedger();
  let waitMs = 0;
  try { waitMs = ledger.intervalDelayMs('sarvam', limits.interval); } finally { ledger.close(); }
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
}

function reserveSarvamSession(units: number): UsageLedger {
  const verified = (process.env.AUREKA_VERIFIED_FREE_SERVICES ?? '').split(',').map((s) => s.trim());
  if (!verified.includes('sarvam')) throw new UsageBlockedError('BLOCKED_BILLING', 'sarvam');
  const limits = serviceLimits('sarvam');
  const ledger = new UsageLedger();
  try {
    ledger.reserve('sarvam', units, limits.cap, limits.calls, 0, limits.interval);
  } catch (err) {
    ledger.close();
    throw err;
  }
  return ledger;
}

export interface SarvamBatchFileResult {
  fileName: string;
  status: string;
  transcriptExcerpt: string;
}

export interface SarvamBatchResult {
  jobId?: string;
  transcript: string;
  langDetected?: string;
  files: SarvamBatchFileResult[];
}

interface BatchJobLike {
  uploadFiles(filePaths: string[]): Promise<unknown>;
  start(): Promise<unknown>;
  waitUntilComplete(pollIntervalSeconds?: number, timeoutSeconds?: number): Promise<unknown>;
  getFileResults(): Promise<{
    successful: Array<{ file_name: string; status: string; error_message?: string; output_file?: string }>;
    failed: Array<{ file_name: string; status: string; error_message?: string; output_file?: string }>;
  }>;
  downloadOutputs(outputDir: string): Promise<boolean>;
}

interface BatchClientLike {
  speechToTextJob: {
    createJob(params: Record<string, unknown>): Promise<BatchJobLike>;
  };
}

export class SarvamBatchSttProvider {
  readonly id = 'sarvam' as const;
  readonly modeLabel = 'CLOUD_SARVAM' as const;
  private apiKey: string;
  private clientFactory: () => BatchClientLike;

  constructor(opts: { apiKey?: string; clientFactory?: () => BatchClientLike } = {}) {
    this.apiKey = (opts.apiKey ?? process.env.SARVAM_API_KEY ?? '').trim();
    this.clientFactory = opts.clientFactory ?? (() => new SarvamAIClient({ apiSubscriptionKey: this.apiKey }) as unknown as BatchClientLike);
  }

  isAvailable() {
    return this.apiKey ? { ok: true } : { ok: false, missingKey: 'SARVAM_API_KEY' };
  }

  async transcribeFiles(
    filePaths: string[],
    opts: {
      lang?: string;
      mode?: string;
      diarization?: boolean;
      numSpeakers?: number;
      keyterms?: string[];
      durationSecTotal?: number;
      pollIntervalSec?: number;
      timeoutSec?: number;
    } = {},
  ): Promise<SarvamBatchResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError('sarvam', 'SARVAM_API_KEY');
    if (filePaths.length === 0) throw new Error('Sarvam batch requires at least one audio file');
    const units = Math.max(0.1, ((opts.durationSecTotal ?? 60) / 60) * 0.59);
    await paceBeforeReserve();
    const ledger = reserveSarvamSession(units);
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aureka-batch-'));
    let reserved = true;
    try {
      const client = this.clientFactory();
      const job = await client.speechToTextJob.createJob({
        model: 'saaras:v4',
        mode: opts.mode ?? 'codemix',
        languageCode: opts.lang ?? 'hi-IN',
        withDiarization: opts.diarization ?? false,
        ...(opts.numSpeakers ? { numSpeakers: opts.numSpeakers } : {}),
        ...(opts.keyterms ? { keyterms: opts.keyterms } : {}),
      });
      await job.uploadFiles(filePaths);
      await job.start();
      await job.waitUntilComplete(opts.pollIntervalSec ?? 5, opts.timeoutSec ?? 600);
      const results = await job.getFileResults();
      const files: SarvamBatchFileResult[] = [];
      let transcript = '';
      let langDetected: string | undefined;
      if (results.successful.length > 0) {
        await job.downloadOutputs(outDir);
      }
      const downloaded = fs.existsSync(outDir) ? fs.readdirSync(outDir).filter((f) => f.endsWith('.json')) : [];
      const used = new Set<string>();
      for (const ok of results.successful) {
        let text = '';
        // SDK downloads land as <input-filename>.json; output_file is the
        // logical name (e.g. 0.json). Resolve either, then any unused json.
        const candidates = [
          ok.output_file ? path.join(outDir, ok.output_file) : '',
          path.join(outDir, `${ok.file_name}.json`),
        ];
        const found = candidates.find((c) => c && fs.existsSync(c))
          ?? downloaded.map((f) => path.join(outDir, f)).find((c) => !used.has(c));
        if (found) {
          used.add(found);
          try {
            const parsed = JSON.parse(fs.readFileSync(found, 'utf8')) as {
              transcript?: string;
              language_code?: string;
            };
            text = parsed.transcript ?? '';
            langDetected ??= parsed.language_code;
          } catch {
            text = '';
          }
        }
        files.push({ fileName: ok.file_name, status: ok.status, transcriptExcerpt: text.replace(/\s+/g, ' ').slice(0, 220) });
        transcript = transcript ? `${transcript}\n${text}` : text;
      }
      for (const bad of results.failed) {
        files.push({ fileName: bad.file_name, status: bad.status, transcriptExcerpt: `FAILED: ${bad.error_message ?? 'unknown error'}` });
      }
      ledger.finish('sarvam');
      reserved = false;
      return { transcript, langDetected, files };
    } finally {
      if (reserved) ledger.finish('sarvam');
      ledger.close();
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  }
}

interface RealtimeSocketLike {
  on(event: 'message' | 'open' | 'close' | 'error', callback: (arg: never) => void): void;
  sendRealtimeAudioInput(message: { event: 'audio_input'; audio: string }): void;
  sendRealtimeEnd(message: { event: 'end' }): void;
  close(): void;
}

interface RealtimeClientLike {
  speechToTextRealtimeStreaming: {
    connect(args: Record<string, unknown>): Promise<RealtimeSocketLike>;
  };
}

export class SarvamRealtimeSttProvider extends SarvamSttProvider implements StreamingSttProvider {
  private clientFactory: () => RealtimeClientLike;
  private requireWebsocketFlag: boolean;

  constructor(opts: { apiKey?: string; baseUrl?: string; model?: string; clientFactory?: () => RealtimeClientLike } = {}) {
    super({ apiKey: opts.apiKey, baseUrl: opts.baseUrl, model: opts.model, mode: 'codemix' });
    this.requireWebsocketFlag = !opts.clientFactory;
    this.clientFactory = opts.clientFactory ?? (() => new SarvamAIClient({ apiSubscriptionKey: this.apiKey }) as unknown as RealtimeClientLike);
  }

  async transcribeStream(
    chunks: AsyncIterable<Buffer>,
    opts: { lang?: string; mode?: string; streamType?: string; expectedDurationSec?: number; onPartial?: (text: string) => void } = {},
  ): Promise<SttStreamResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError('sarvam', 'SARVAM_API_KEY');
    // Node >=22: built-in WebSocket drops connection headers, so the SDK
    // sends no subscription key and the server closes 401 (found live
    // 20 Dec; Sarvam docs prescribe --no-experimental-websocket).
    if (this.requireWebsocketFlag) {
      const argv = [...process.execArgv, ...(process.env.NODE_OPTIONS ?? '').split(/\s+/)];
      const flagPresent = argv.includes('--no-experimental-websocket');
      const nodeMajor = Number((process.version.match(/^v(\d+)/)?.[1] ?? '0'));
      if (nodeMajor >= 22 && !flagPresent) {
        throw new Error('SARVAM_REALTIME_NODE_FLAG_REQUIRED: start Node with --no-experimental-websocket (or NODE_OPTIONS=--no-experimental-websocket) so the SDK can send the subscription-key header on the realtime WebSocket.');
      }
    }
    const units = Math.max(0.1, ((opts.expectedDurationSec ?? 30) / 60) * 0.59);
    await paceBeforeReserve();
    const ledger = reserveSarvamSession(units);
    let reserved = true;
    const started = performance.now();
    let socket: RealtimeSocketLike | undefined;
    try {
      const client = this.clientFactory();
      socket = await client.speechToTextRealtimeStreaming.connect({
        language_code: opts.lang ?? 'hi-IN',
        model: this.model,
        stream_type: opts.streamType ?? 'fast',
        mode: opts.mode ?? 'codemix',
        encoding: 'linear16',
        sample_rate: '16000',
        'Api-Subscription-Key': this.apiKey,
      });
      const ws = socket;
      // SDK connect() resolves before the socket opens; sending audio
      // early throws "Socket is not open" (found live 20 Dec). Await open.
      await new Promise<void>((resolveOpen, rejectOpen) => {
        const timer = setTimeout(() => rejectOpen(new Error('Sarvam realtime STT: socket open timeout (15s)')), 15000);
        ws.on('open', (() => { clearTimeout(timer); resolveOpen(); }) as never);
        ws.on('error', ((err: Error) => { clearTimeout(timer); rejectOpen(err instanceof Error ? err : new Error(String(err))); }) as never);
        ws.on('close', ((ev: { code?: number }) => { clearTimeout(timer); rejectOpen(new Error(`Sarvam realtime STT: socket closed before open (code ${ev?.code ?? '?'})`)); }) as never);
      });
      const partials: string[] = [];
      let finalText = '';
      let langDetected: string | undefined;
      let fatalError: string | null = null;
      let resolveDone: (() => void) | null = null;
      const done = new Promise<void>((resolve) => {
        resolveDone = resolve;
      });
      // Socket dying without session.end must not hang until the 30s race
      // timeout: close resolves completion (partial fallback applies).
      socket.on('close', (() => { resolveDone?.(); }) as never);
      socket.on('message', ((msg: {
        event?: string;
        text?: string;
        language?: string;
        code?: string;
        message?: string;
        is_fatal?: boolean;
      }) => {
        if (msg.event === 'transcript.partial' && typeof msg.text === 'string') {
          partials.push(msg.text);
          opts.onPartial?.(msg.text);
        } else if (msg.event === 'transcript.final' && typeof msg.text === 'string') {
          finalText = msg.text;
          langDetected ??= msg.language;
        } else if (msg.event === 'session.end') {
          resolveDone?.();
        } else if (msg.event === 'error') {
          if (msg.is_fatal) {
            fatalError = `${msg.code ?? 'error'}: ${msg.message ?? 'realtime STT error'}`;
            resolveDone?.();
          }
        }
      }) as never);
      for await (const chunk of chunks) {
        if (fatalError) break;
        try {
          socket.sendRealtimeAudioInput({ event: 'audio_input', audio: Buffer.from(chunk).toString('base64') });
        } catch {
          break; // socket closed (e.g. fatal auth error) — handled below
        }
      }

      if (!fatalError) {
        try { socket.sendRealtimeEnd({ event: 'end' }); } catch { /* closed already */ }
      }
      let doneTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([done, new Promise<void>((resolve) => { doneTimer = setTimeout(resolve, 30000); })]);
      } finally { if (doneTimer) clearTimeout(doneTimer); }
      if (fatalError) throw new Error(`Sarvam realtime STT: ${fatalError}`);
      if (!finalText && partials.length > 0) finalText = partials[partials.length - 1] ?? '';
      ledger.finish('sarvam');
      reserved = false;
      return {
        transcript: finalText,
        langDetected,
        latencyMs: performance.now() - started,
        partialCount: partials.length,
        partials,
      };
    } finally {
      try { socket?.close(); } catch { /* already closed */ }
      if (reserved) ledger.finish('sarvam');
      ledger.close();
    }
  }
}

/**
 * Pronunciation dictionary management (POST /text-to-speech/pronunciation-dictionary).
 * Sarvam docs warn the Node SDK upload is rejected (octet-stream part), so
 * this uses fetch multipart with an explicit application/json file part,
 * ledgered through quotaFetch like every other Sarvam REST call.
 */
export type PronunciationMap = Record<string, Record<string, string>>;

export async function createSarvamPronunciationDictionary(
  pronunciations: PronunciationMap,
  opts: {
    apiKey?: string;
    baseUrl?: string;
    fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  } = {},
): Promise<{ dictionaryId: string }> {
  const apiKey = (opts.apiKey ?? process.env.SARVAM_API_KEY ?? '').trim();
  if (!apiKey) throw new ProviderMissingKeyError('sarvam', 'SARVAM_API_KEY');
  const baseUrl = (opts.baseUrl ?? process.env.SARVAM_BASE_URL ?? 'https://api.sarvam.ai').replace(/\/+$/, '');
  const form = new FormData();
  form.append(
    'file',
    new Blob([JSON.stringify({ pronunciations })], { type: 'application/json' }),
    'pronunciations.json',
  );
  const doFetch = opts.fetchImpl ?? ((url: string, init: RequestInit) => quotaFetch('sarvam', url, init, 0.1));
  const res = await doFetch(`${baseUrl}/text-to-speech/pronunciation-dictionary`, {
    method: 'POST',
    headers: { 'api-subscription-key': apiKey },
    body: form,
  });
  if (!res.ok) {
    throw new Error(`Sarvam pronunciation dictionary HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  const json = (await res.json()) as { dictionary_id?: string };
  if (!json.dictionary_id) throw new Error('Sarvam pronunciation dictionary response missing dictionary_id');
  return { dictionaryId: json.dictionary_id };
}

export async function listSarvamPronunciationDictionaries(
  opts: { apiKey?: string; baseUrl?: string; fetchImpl?: (url: string, init: RequestInit) => Promise<Response> } = {},
): Promise<string[]> {
  const apiKey = (opts.apiKey ?? process.env.SARVAM_API_KEY ?? '').trim();
  if (!apiKey) throw new ProviderMissingKeyError('sarvam', 'SARVAM_API_KEY');
  const baseUrl = (opts.baseUrl ?? process.env.SARVAM_BASE_URL ?? 'https://api.sarvam.ai').replace(/\/+$/, '');
  const doFetch = opts.fetchImpl ?? ((url: string, init: RequestInit) => quotaFetch('sarvam', url, init, 0.1));
  const res = await doFetch(`${baseUrl}/text-to-speech/pronunciation-dictionary`, {
    method: 'GET',
    headers: { 'api-subscription-key': apiKey },
  });
  if (!res.ok) {
    throw new Error(`Sarvam pronunciation dictionary list HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  const json = (await res.json()) as { dictionaries?: string[] };
  return json.dictionaries ?? [];
}

/**
 * Sarvam Translate (Mayura / sarvam-translate:v1) via POST /translate,
 * ledgered through quotaFetch. Input cap is 1000 chars (mayura:v1) /
 * 2000 (sarvam-translate:v1); callers chunk longer texts. Used for KB
 * localization into caller languages (stage F).
 */
export async function translateSarvamText(
  input: string,
  opts: {
    source: string;
    target: string;
    speakerGender?: string;
    mode?: string;
    apiKey?: string;
    baseUrl?: string;
    fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  },
): Promise<{ translatedText: string }> {
  if (!input.trim()) throw new Error('translateSarvamText requires non-empty input');
  const apiKey = (opts.apiKey ?? process.env.SARVAM_API_KEY ?? '').trim();
  if (!apiKey) throw new ProviderMissingKeyError('sarvam', 'SARVAM_API_KEY');
  const baseUrl = (opts.baseUrl ?? process.env.SARVAM_BASE_URL ?? 'https://api.sarvam.ai').replace(/\/+$/, '');
  const body: Record<string, unknown> = {
    input,
    source_language_code: opts.source,
    target_language_code: opts.target,
  };
  if (opts.speakerGender) body.speaker_gender = opts.speakerGender;
  if (opts.mode) body.mode = opts.mode;
  const doFetch = opts.fetchImpl ?? ((url: string, init: RequestInit) => quotaFetch('sarvam', url, init, undefined, input.length));
  const res = await doFetch(`${baseUrl}/translate`, {
    method: 'POST',
    headers: { 'api-subscription-key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Sarvam translate HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  const json = (await res.json()) as { translated_text?: string };
  if (!json.translated_text) throw new Error('Sarvam translate response missing translated_text');
  return { translatedText: json.translated_text };
}

/** Normalize Devanagari digits (०-९) to ASCII for numeric-token comparison. */
export function normalizeNumericTokens(text: string): string[] {
  const ascii = text.replace(/[\u0966-\u096F]/g, (d) => String(d.codePointAt(0)! - 0x0966));
  return ascii.match(/\d+(?:\.\d+)?/g) ?? [];
}
