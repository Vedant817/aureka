import * as SecureStore from 'expo-secure-store';
import type { CustomerSummary, Lang, SessionSnapshot, TurnResult } from './types';

export const DEFAULT_API_BASE = 'https://aureka-rouge.vercel.app';
export const LOCAL_EMULATOR_API_BASE = 'http://10.0.2.2:3001';

const CALL_TOKEN_KEY = 'aureka_call_token';
const API_BASE_KEY = 'aureka_api_base';

let memoryToken: string | null = null;

async function readSecret(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return key === CALL_TOKEN_KEY ? memoryToken : null;
  }
}

async function writeSecret(key: string, value: string | null): Promise<void> {
  if (key === CALL_TOKEN_KEY) memoryToken = value;
  try {
    if (value === null) await SecureStore.deleteItemAsync(key);
    else await SecureStore.setItemAsync(key, value);
  } catch {
    // Web / unsupported fallback keeps token strictly in memory
  }
}

function normalizeSafeApiBase(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '');
  if (!clean) return '';
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error('Enter a valid server URL (for example https://aureka-rouge.vercel.app).');
  }
  const host = parsed.hostname.toLowerCase();
  const isLocalDev = host === 'localhost' || host === '127.0.0.1' || host === '10.0.2.2' || host === '::1' || host === '[::1]';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalDev)) {
    throw new Error('Server URL must use HTTPS (HTTP is only allowed for localhost or 10.0.2.2).');
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
}

export async function getApiBase(): Promise<string> {
  const saved = await readSecret(API_BASE_KEY);
  const candidate = saved || process.env.EXPO_PUBLIC_API_BASE || DEFAULT_API_BASE;
  try {
    return normalizeSafeApiBase(candidate) || DEFAULT_API_BASE;
  } catch {
    return DEFAULT_API_BASE;
  }
}

export async function setApiBase(url: string): Promise<string> {
  const trimmed = url.trim();
  if (!trimmed) {
    await writeSecret(API_BASE_KEY, null);
    return DEFAULT_API_BASE;
  }
  const clean = normalizeSafeApiBase(trimmed);
  await writeSecret(API_BASE_KEY, clean);
  return clean;
}

export async function storeCallToken(token: string | undefined): Promise<void> {
  await writeSecret(CALL_TOKEN_KEY, token ?? null);
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  opts: { requiresCallToken?: boolean } = {},
): Promise<T> {
  const base = await getApiBase();
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (opts.requiresCallToken) {
    const token = memoryToken ?? (await readSecret(CALL_TOKEN_KEY));
    if (token) headers.set('x-call-token', token);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      throw new Error('Server returned an incomplete response.');
    }
    if (!res.ok) {
      const msg =
        typeof data.message === 'string'
          ? data.message
          : typeof data.error === 'string'
            ? data.error
            : `Request failed (${res.status})`;
      throw new Error(msg);
    }
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

export const mobileApi = {
  health: () => request<{ ok: boolean; chainOk: boolean; kbProvenance?: { chunkCount?: number } }>('/api/health'),
  customers: () => request<{ customers: CustomerSummary[]; unknownLine: string }>('/api/bank/customers'),
  startCall: (callerLine: string, lang: Lang, simpleLanguage = false) =>
    request<{ snapshot: SessionSnapshot; greeting: string; tts?: TurnResult['tts'] }>('/api/call/start', {
      method: 'POST',
      body: JSON.stringify({ callerLine, lang, synthesizeGreeting: true, simpleLanguage }),
    }),
  sendUtterance: (sessionId: string, text: string, synthesizeTts = true) =>
    request<TurnResult>(
      `/api/call/${encodeURIComponent(sessionId)}/utterance`,
      { method: 'POST', body: JSON.stringify({ text, synthesizeTts }) },
      { requiresCallToken: true },
    ),
  /** Voice message: recorded audio (base64) to the server audio turn path. */
  sendAudio: (sessionId: string, audioBase64: string) =>
    request<TurnResult>(
      `/api/call/${encodeURIComponent(sessionId)}/audio`,
      { method: 'POST', body: JSON.stringify({ audioBase64, synthesizeTts: false }) },
      { requiresCallToken: true },
    ),
  /** Rule 4: keypad digits go straight to gateway; never logged, rendered, or stored. */
  sendKeypad: (sessionId: string, digits: string, synthesizeTts = true) =>
    request<TurnResult>(
      `/api/call/${encodeURIComponent(sessionId)}/keypad`,
      { method: 'POST', body: JSON.stringify({ digits, synthesizeTts }) },
      { requiresCallToken: true },
    ),
  tapLatestSmsKeypad: (sessionId: string, synthesizeTts = true) =>
    request<TurnResult>(
      `/api/call/${encodeURIComponent(sessionId)}/keypad/latest-sms`,
      { method: 'POST', body: JSON.stringify({ synthesizeTts }) },
      { requiresCallToken: true },
    ),
  callState: (sessionId: string) =>
    request<SessionSnapshot>(`/api/call/${encodeURIComponent(sessionId)}/state`, {}, { requiresCallToken: true }),
  setLanguage: (sessionId: string, lang: Lang) =>
    request<SessionSnapshot>(
      `/api/call/${encodeURIComponent(sessionId)}/language`,
      { method: 'POST', body: JSON.stringify({ lang }) },
      { requiresCallToken: true },
    ),
  setSimpleLanguage: (sessionId: string, enabled: boolean) =>
    request<SessionSnapshot>(
      `/api/call/${encodeURIComponent(sessionId)}/simple-language`,
      { method: 'POST', body: JSON.stringify({ enabled }) },
      { requiresCallToken: true },
    ),
  bargeIn: (sessionId: string) =>
    request<SessionSnapshot>(
      `/api/call/${encodeURIComponent(sessionId)}/barge-in`,
      { method: 'POST', body: JSON.stringify({}) },
      { requiresCallToken: true },
    ),
  endCall: (sessionId: string) =>
    request<{ ok: true }>(`/api/call/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }, { requiresCallToken: true }),
};
