import { performance } from 'node:perf_hooks';
import { quotaFetch, fixtureTransport, UsageBlockedError } from './quotaClient.ts';
import { LOCAL_MODEL, localModelFetch, ollamaEndpoint } from './ollamaTransport.ts';
import { GROQ_MODEL, requireGroqFreeAccount, paceGroq } from './groqGuard.ts';
import { StructuredCloudLlmProposer } from './structuredProposer.ts';
import {
  ProviderMissingKeyError,
  type LlmProposer,
  type LlmProviderId,
  type ProposerContext,
  type ProposerResult,
} from './interfaces.ts';
import {
  SYSTEM_PROMPT,
  buildUserPrompt,
  detectLanguageHeuristic,
  parseJsonModelReply,
  resolveSecureBaseUrl,
  resolveSelfCorrection,
} from './llmCommon.ts';
import { OfflineDeterministicProposer } from './offlineProposer.ts';

export { detectLanguageHeuristic, resolveSelfCorrection, OfflineDeterministicProposer };

export class OpenAiFormatLlmProposer implements LlmProposer {
  readonly id: LlmProviderId;
  readonly modeLabel: ProposerResult['modeLabel'];
  readonly model: string;
  private apiKey: string;
  private baseUrl: string;
  private envKeyName: string;
  private sendSarvamHeader: boolean;

  constructor(opts: {
    id: LlmProviderId;
    modeLabel: ProposerResult['modeLabel'];
    apiKey: string;
    baseUrl: string;
    model: string;
    envKeyName: string;
    sendSarvamHeader?: boolean;
  }) {
    this.id = opts.id;
    this.modeLabel = opts.modeLabel;
    this.apiKey = opts.apiKey.trim();
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.model = opts.model;
    this.envKeyName = opts.envKeyName;
    this.sendSarvamHeader = !!opts.sendSarvamHeader;
  }

  isAvailable() {
    return this.apiKey ? { ok: true } : { ok: false, missingKey: this.envKeyName };
  }

  async propose(ctx: ProposerContext): Promise<ProposerResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError(this.id, this.envKeyName);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.apiKey}`,
    };
    if (this.sendSarvamHeader) headers['api-subscription-key'] = this.apiKey;

    const t0 = performance.now();
    const res = await quotaFetch(this.id, `${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: this.model,
        temperature: 0,
        max_tokens: 220,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: buildUserPrompt(ctx) },
        ],
      }),
    });
    const totalMs = performance.now() - t0;
    if (!res.ok) {
      throw new Error(`LLM (${this.id}) HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string | Array<{ type?: string; text?: string }> } }[];
    };
    // OpenAI-compatible APIs may return content as an array of text parts;
    // normalize to a single string (non-text parts ignored) before parsing.
    const rawContent = json.choices?.[0]?.message?.content ?? '';
    const rawText = Array.isArray(rawContent)
      ? rawContent.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('')
      : typeof rawContent === 'string'
        ? rawContent
        : '';
    const parsed = parseJsonModelReply(rawText, ctx.sessionId, detectLanguageHeuristic(ctx.scrubbedText, ctx.lang));
    return {
      ...parsed,
      ttftMs: totalMs,
      totalMs,
      modeLabel: this.modeLabel,
      model: this.model,
    };
  }
}

export class GeminiLlmProposer implements LlmProposer {
  readonly id: LlmProviderId = 'gemini';
  readonly modeLabel = 'CLOUD_GEMINI' as const;
  readonly model: string;
  private apiKey: string;
  private baseUrl: string;

  constructor(opts: { apiKey?: string; model?: string; baseUrl?: string; allowInsecureTestTransport?: boolean } = {}) {
    this.apiKey = (opts.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
    this.model = opts.model ?? process.env.GEMINI_MODEL ?? 'gemini-2.5-flash';
    const rawBase = opts.baseUrl ?? process.env.GEMINI_BASE_URL ?? 'https://generativelanguage.googleapis.com';
    this.baseUrl = resolveSecureBaseUrl(rawBase, opts.allowInsecureTestTransport === true);
  }

  isAvailable() {
    return this.apiKey ? { ok: true } : { ok: false, missingKey: 'GEMINI_API_KEY' };
  }

  async propose(ctx: ProposerContext): Promise<ProposerResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError('gemini', 'GEMINI_API_KEY');
    const t0 = performance.now();
    const url = `${this.baseUrl}/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const thinkingConfig = /^gemini-3/i.test(this.model)
      ? { thinkingLevel: 'minimal' }
      : /^gemini-2\.5/i.test(this.model)
        ? { thinkingBudget: 0 }
        : undefined;
    const res = await quotaFetch(this.id, url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: buildUserPrompt(ctx) }] }],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 1024,
          responseMimeType: 'application/json',
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
      }),
    });
    const totalMs = performance.now() - t0;
    if (!res.ok) {
      throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const json = (await res.json()) as {
      candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
    };
    const finishReason = json.candidates?.[0]?.finishReason;
    if (finishReason === 'MAX_TOKENS') {
      throw new Error(`Gemini (${this.model}) stopped with finishReason=MAX_TOKENS before emitting valid JSON.`);
    }
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const parsed = parseJsonModelReply(rawText, ctx.sessionId, detectLanguageHeuristic(ctx.scrubbedText, ctx.lang));
    return { ...parsed, ttftMs: totalMs, totalMs, modeLabel: this.modeLabel, model: this.model };
  }
}

export class AnthropicLlmProposer implements LlmProposer {
  readonly id: LlmProviderId = 'anthropic';
  readonly modeLabel = 'CLOUD_ANTHROPIC' as const;
  readonly model: string;
  private apiKey: string;
  private baseUrl: string;

  constructor(opts: { apiKey?: string; model?: string; baseUrl?: string; allowInsecureTestTransport?: boolean } = {}) {
    this.apiKey = (opts.apiKey ?? process.env.ANTHROPIC_API_KEY ?? '').trim();
    this.model = opts.model ?? process.env.ANTHROPIC_MODEL ?? 'claude-haiku-4-5-20251001';
    const rawBase = opts.baseUrl ?? process.env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com';
    this.baseUrl = resolveSecureBaseUrl(rawBase, opts.allowInsecureTestTransport === true);
  }

  isAvailable() {
    return this.apiKey ? { ok: true } : { ok: false, missingKey: 'ANTHROPIC_API_KEY' };
  }

  async propose(ctx: ProposerContext): Promise<ProposerResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError('anthropic', 'ANTHROPIC_API_KEY');
    const t0 = performance.now();
    const res = await quotaFetch(this.id, `${this.baseUrl}/v1/messages`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 256,
        temperature: 0,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: buildUserPrompt(ctx) }],
      }),
    });
    const totalMs = performance.now() - t0;
    if (!res.ok) {
      throw new Error(`Anthropic HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    const json = (await res.json()) as { content?: { text?: string }[] };
    const rawText = json.content?.[0]?.text ?? '';
    const parsed = parseJsonModelReply(rawText, ctx.sessionId, detectLanguageHeuristic(ctx.scrubbedText, ctx.lang));
    return { ...parsed, ttftMs: totalMs, totalMs, modeLabel: this.modeLabel, model: this.model };
  }
}

export class GroqLlmProposer implements LlmProposer {
  readonly id = 'groq' as const;
  readonly modeLabel;
  readonly model: string;
  private apiKey: string;
  private base: string;
  constructor(opts: { apiKey?: string; baseUrl?: string; model?: string } = {}) {
    this.apiKey = (opts.apiKey ?? process.env.GROQ_API_KEY ?? '').trim();
    this.model = opts.model ?? process.env.GROQ_MODEL ?? GROQ_MODEL;
    this.base = (opts.baseUrl ?? 'https://api.groq.com/openai/v1').replace(/\/$/, '');
    const fixture = fixtureTransport(this.base);
    if (!fixture && this.base !== 'https://api.groq.com/openai/v1') throw new UsageBlockedError('BLOCKED_TRANSPORT', this.id);
    this.modeLabel = fixture ? 'FIXTURE' as const : 'CLOUD_GROQ' as const;
    if (this.model !== GROQ_MODEL) throw new UsageBlockedError('BLOCKED_MODEL', this.id);
  }
  isAvailable() { return this.apiKey ? { ok: true } : { ok: false, missingKey: 'GROQ_API_KEY' }; }
  async propose(ctx: ProposerContext): Promise<ProposerResult> {
    if (!this.apiKey) throw new ProviderMissingKeyError(this.id, 'GROQ_API_KEY');
    const body = JSON.stringify({ model: this.model, temperature: 0, max_completion_tokens: 1024,
      reasoning_effort: 'low', response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: buildUserPrompt(ctx) }],
    });
    const units = Buffer.byteLength(body) + 1024;
    const started = performance.now();
    if (this.modeLabel !== 'FIXTURE') { requireGroqFreeAccount(this.apiKey); await paceGroq(units); }
    const response = await quotaFetch(this.id, this.base + '/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` }, body,
    }, units);
    if (!response.ok) throw new Error(`Groq LLM HTTP ${response.status}`); // Never echo provider bodies.
    const result = await response.json() as { choices?: { finish_reason?: string; message?: { content?: string } }[] };
    if (result.choices?.[0]?.finish_reason !== 'stop') throw new Error('Groq response incomplete');
    const rawText = result.choices[0].message?.content ?? '';
    const totalMs = performance.now() - started;
    return { ...parseJsonModelReply(rawText, ctx.sessionId, ctx.lang), rawText, totalMs,
      ttftMs: Number(response.headers.get('x-aureka-first-byte-ms') ?? totalMs), modeLabel: this.modeLabel, model: this.model };
  }
}

export class OllamaLlmProposer implements LlmProposer {
  readonly id = 'ollama' as const;
  readonly modeLabel: ProposerResult['modeLabel'];
  readonly model = LOCAL_MODEL;
  private base: string;
  constructor(opts: { baseUrl?: string } = {}) {
    this.base = ollamaEndpoint(opts.baseUrl);
    this.modeLabel = fixtureTransport(this.base) ? 'FIXTURE' : 'LOCAL_LIVE';
  }
  // Configuration only: asynchronous model/runtime preflight is separately exposed in health/evaluators.
  isAvailable() { return { ok: true }; }
  async propose(ctx: ProposerContext): Promise<ProposerResult> {
    const started = performance.now();
    const response = await localModelFetch(this.base, JSON.stringify({ model: this.model, stream: false, think: false,
      format: 'json', keep_alive: '10m', options: { temperature: 0, seed: 730121, num_predict: 512, num_ctx: 8192 },
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: buildUserPrompt(ctx) }],
    }));
    if (!response.ok) throw new Error(`Local Ollama HTTP ${response.status}`);
    const body = await response.json() as { message?: { content?: string }; done?: boolean; done_reason?: string };
    if (!body.done || body.done_reason === 'length') throw new Error('Local model response incomplete');
    const rawText = body.message?.content ?? '';
    const totalMs = performance.now() - started;
    return { ...parseJsonModelReply(rawText, ctx.sessionId, ctx.lang), rawText, totalMs,
      ttftMs: Number(response.headers.get('x-aureka-first-byte-ms')), modeLabel: this.modeLabel, model: this.model }; // Measured first HTTP body byte; buffered JSON, not token-stream latency.
  }
}

export function createLlmProposer(id: LlmProviderId): LlmProposer {
  switch (id) {
    case 'groq': return new StructuredCloudLlmProposer('groq');
    case 'nvidia': return new StructuredCloudLlmProposer('nvidia');
    case 'ollama': return new OllamaLlmProposer();
    case 'sarvam':
      return new OpenAiFormatLlmProposer({
        id: 'sarvam',
        modeLabel: 'CLOUD_SARVAM',
        apiKey: process.env.SARVAM_API_KEY || process.env.LLM_API_KEY || '',
        baseUrl: process.env.LLM_BASE_URL || `${(process.env.SARVAM_BASE_URL || 'https://api.sarvam.ai').replace(/\/$/, '')}/v1`,
        model: process.env.SARVAM_LLM_MODEL || process.env.LLM_MODEL || 'sarvam-105b-conversations',
        envKeyName: 'SARVAM_API_KEY / LLM_API_KEY',
        sendSarvamHeader: true,
      });
    case 'gemini':
      return new GeminiLlmProposer();
    case 'anthropic':
      return new AnthropicLlmProposer();
    case 'openai_compatible':
      return new OpenAiFormatLlmProposer({
        id: 'openai_compatible',
        modeLabel: 'CLOUD_OPENAI_COMPAT',
        apiKey: process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || '',
        baseUrl: process.env.LLM_BASE_URL || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
        model: process.env.LLM_MODEL || 'gpt-4o-mini',
        envKeyName: 'LLM_API_KEY / OPENAI_API_KEY',
      });
    case 'offline_deterministic':
      return new OfflineDeterministicProposer();
  }
}

