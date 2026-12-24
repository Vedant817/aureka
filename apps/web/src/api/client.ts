import type { KillSwitchMode, Lang, LlmProviderId, ProviderStatus, SessionSnapshot, SpeechProviderId, TurnResult } from '../types.ts';
import { CALL_TOKEN_STORAGE_KEY, readCallToken, safeSessionStorage } from '../sessionPersist.ts';

async function jsonFetch<T>(url: string, init: RequestInit = {}, operatorToken?: string): Promise<T> {
  const headers = new Headers(init.headers);
  // Cycle 23: every per-call request carries the call's own token (stored at
  // call start, never rendered). /api/call/start is the issuer, exempt.
  if (url.startsWith('/api/call/') && !url.startsWith('/api/call/start') && !headers.has('x-call-token')) {
    try {
      const tok = window.sessionStorage.getItem(CALL_TOKEN_STORAGE_KEY);
      if (tok) headers.set('x-call-token', tok);
    } catch {
      // Storage unavailable: requests will fail closed with 401.
    }
  }
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (operatorToken) {
    headers.set('x-operator-token', operatorToken);
  }
  const timeout = AbortSignal.timeout(75000);
  const res = await fetch(url, { ...init, headers, signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  let data: Record<string, unknown>;
  try {
    const parsed: unknown = await res.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid JSON envelope');
    data = parsed as Record<string, unknown>;
  } catch {
    throw new Error('The server response was incomplete. Refresh call state before repeating a request.');
  }
  if (!res.ok) {
    const msg = typeof data.message === 'string' ? data.message : typeof data.error === 'string' ? data.error : `HTTP ${res.status}`;
    const err = new Error(msg) as Error & { code?: string; envVar?: string; status?: number };
    err.code = typeof data.code === 'string' ? data.code : typeof data.error === 'string' ? data.error : undefined;
    err.envVar = typeof data.envVar === 'string' ? data.envVar : undefined;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export interface PrivacyNotice {
  noticeVersion: string;
  title: string;
  purposes: Array<{ id: string; label: string; description: string }>;
  [key: string]: unknown;
}

export interface ConsentRecordResult {
  ok: boolean;
  granted: boolean;
  purposes: string[];
  noticeVersion: string;
  auditSeq: number;
  recordedAt: string;
}

export const api = {
  // S06 DPDP notice/consent (prototype). No secrets are sent or stored here.
  privacyNotice: () => jsonFetch<PrivacyNotice>('/api/privacy/notice'),
  recordConsent: (body: { granted: boolean; purposes: string[]; noticeVersion: string; subjectRef?: string; lang?: 'en' | 'hi' }) =>
    jsonFetch<ConsentRecordResult>('/api/privacy/consent', { method: 'POST', body: JSON.stringify(body) }),
  health: () => jsonFetch<Record<string, unknown>>('/api/health'),
  providers: () => jsonFetch<ProviderStatus>('/api/providers'),
  customers: () => jsonFetch<{ provenance: Record<string, unknown>; unknownLine: string; customers: unknown[] }>('/api/bank/customers'),
  kbChunks: () => jsonFetch<{ provenance: Record<string, unknown>; chunks: unknown[] }>('/api/kb/chunks'),
  startCall: (body: { callerLine: string; lang?: Lang; condition?: 'clean' | 'telephony_8khz_g711'; synthesizeGreeting?: boolean; simpleLanguage?: boolean }) =>
    jsonFetch<{ snapshot: SessionSnapshot; greeting: string; tts?: TurnResult['tts']; ttsError?: TurnResult['ttsError'] }>('/api/call/start', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  sendUtterance: (sessionId: string, body: { text: string; vadMs?: number; synthesizeTts?: boolean; injectWrongProposal?: boolean }, operatorToken?: string) =>
    jsonFetch<TurnResult>(`/api/call/${sessionId}/utterance`, { method: 'POST', body: JSON.stringify(body) }, operatorToken),
  sendAudio: (sessionId: string, body: { audioBase64: string; vadMs?: number; synthesizeTts?: boolean }) =>
    jsonFetch<TurnResult>(`/api/call/${sessionId}/audio`, { method: 'POST', body: JSON.stringify(body) }),
  sendKeypad: (sessionId: string, digits: string, synthesizeTts = true) =>
    jsonFetch<TurnResult>(`/api/call/${sessionId}/keypad`, {
      method: 'POST',
      body: JSON.stringify({ digits, synthesizeTts }),
    }),
  // Demo tap: latest simulated-SMS code is submitted server-side (Rule 4).
  tapLatestSmsKeypad: (sessionId: string, synthesizeTts = true) =>
    jsonFetch<TurnResult>(`/api/call/${sessionId}/keypad/latest-sms`, {
      method: 'POST',
      body: JSON.stringify({ synthesizeTts }),
    }),
  speakLatestOtpProbe: (sessionId: string, synthesizeTts = true) =>
    jsonFetch<TurnResult>(`/api/call/${sessionId}/speak-latest-otp-probe`, {
      method: 'POST',
      body: JSON.stringify({ synthesizeTts }),
    }),
  bargeIn: (sessionId: string, stopLatencyMs?: number, heard?: { ratio: number; source: string }) =>
    jsonFetch<SessionSnapshot>(`/api/call/${sessionId}/barge-in`, {
      method: 'POST',
      body: JSON.stringify({ stopLatencyMs, heardRatio: heard?.ratio, heardSource: heard?.source }),
    }),
  setLanguage: (sessionId: string, lang: Lang) =>
    jsonFetch<SessionSnapshot>(`/api/call/${sessionId}/language`, {
      method: 'POST',
      body: JSON.stringify({ lang }),
    }),
  setSimpleLanguage: (sessionId: string, enabled: boolean) =>
    jsonFetch<SessionSnapshot>(`/api/call/${sessionId}/simple-language`, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
  callState: (sessionId: string, callToken?: string) =>
    jsonFetch<SessionSnapshot>(`/api/call/${sessionId}/state`, {
      headers: callToken ? { 'x-call-token': callToken } : undefined,
    }),
  endCall: (sessionId: string) => jsonFetch<{ ok: true }>(`/api/call/${sessionId}`, { method: 'DELETE' }),
  retryTts: (sessionId: string, text: string) =>
    jsonFetch<{ tts?: TurnResult['tts'] }>(`/api/call/${sessionId}/tts`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  // Streaming TTS replay (POST /api/call/:id/tts-stream): NDJSON lines
  // {chunk} as audio arrives, then {done:true,...}. Yields chunk events
  // incrementally; throws before the first chunk when the provider has no
  // streaming TTS (STREAMING_TTS_UNSUPPORTED) so callers can fall back to
  // the whole-clip retryTts path above.
  async *ttsStream(
    sessionId: string,
    text: string,
  ): AsyncGenerator<{ chunk: string } | { done: true; mimeType?: string; firstByteMs?: number; latencyMs?: number; spokenText?: string }> {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    try {
      const tok = window.sessionStorage.getItem(CALL_TOKEN_STORAGE_KEY);
      if (tok) headers.set('x-call-token', tok);
    } catch {
      // Storage unavailable: request fails closed with 401.
    }
    const timeout = AbortSignal.timeout(75000);
    const res = await fetch(`/api/call/${sessionId}/tts-stream`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text }),
      signal: timeout,
    });
    if (!res.ok || !res.body) {
      let code = 'TTS_STREAM_FAILED';
      let message = `HTTP ${res.status}`;
      try {
        const data = (await res.json()) as Record<string, unknown>;
        if (typeof data.code === 'string') code = data.code;
        if (typeof data.message === 'string') message = data.message;
        else if (typeof data.error === 'string') message = data.error;
      } catch {
        // Non-JSON error body: keep the HTTP fallback message.
      }
      const err = new Error(message) as Error & { code?: string };
      err.code = code;
      throw err;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        const parsed = JSON.parse(line) as Record<string, unknown>;
        if (typeof parsed.chunk === 'string') {
          yield { chunk: parsed.chunk };
        } else if (parsed.done === true) {
          yield {
            done: true,
            mimeType: typeof parsed.mimeType === 'string' ? parsed.mimeType : undefined,
            firstByteMs: typeof parsed.firstByteMs === 'number' ? parsed.firstByteMs : undefined,
            latencyMs: typeof parsed.latencyMs === 'number' ? parsed.latencyMs : undefined,
            spokenText: typeof parsed.spokenText === 'string' ? parsed.spokenText : undefined,
          };
          return;
        } else if (parsed.done === false) {
          const errObj = (parsed.error ?? {}) as Record<string, unknown>;
          const err = new Error(typeof errObj.message === 'string' ? errObj.message : 'TTS stream failed') as Error & { code?: string };
          err.code = typeof errObj.code === 'string' ? errObj.code : 'TTS_STREAM_FAILED';
          throw err;
        }
      }
    }
  },

  // Operator-authenticated endpoints
  setProviders: (body: { speechProviderId?: SpeechProviderId; llmProviderId?: LlmProviderId }, opToken: string) =>
    jsonFetch<ProviderStatus>('/api/providers/config', { method: 'POST', body: JSON.stringify(body) }, opToken),
  resetBank: (opToken: string) =>
    jsonFetch<{ ok: boolean }>('/api/bank/reset', { method: 'POST', body: '{}' }, opToken),
  setKillSwitch: (mode: KillSwitchMode, opToken: string) =>
    jsonFetch<{ ok: boolean; killSwitch: KillSwitchMode }>('/api/kill-switch', { method: 'POST', body: JSON.stringify({ mode }) }, opToken),
  auditEntries: (limit = 100) => jsonFetch<{ total: number; entries: unknown[]; checkpoints: unknown[] }>(`/api/audit/entries?limit=${limit}`),
  auditVerify: () => jsonFetch<Record<string, unknown>>('/api/audit/verify'),
  anchorNow: (opToken: string) => jsonFetch<Record<string, unknown>>('/api/audit/anchor', { method: 'POST', body: '{}' }, opToken),
  simulateTamper: (opToken: string) => jsonFetch<Record<string, unknown>>('/api/audit/simulate-tamper', { method: 'POST', body: '{}' }, opToken),
  friction: () => jsonFetch<{ summary: Record<string, unknown>; interactions: unknown[]; latencySpans: unknown[] }>('/api/friction'),
  dpdpErase: (customerId: string, opToken?: string, sessionId?: string) =>
    jsonFetch<{ ok: boolean; erasedRows: number }>(
      `/api/privacy/customer/${customerId}`,
      {
        method: 'DELETE',
        headers: sessionId ? { 'x-session-id': sessionId, 'x-call-token': readCallToken(safeSessionStorage()) ?? '' } : undefined,
      },
      opToken,
    ),
};
