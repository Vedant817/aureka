import { UsageLedger, UsageBlockedError, serviceLimits } from './quotaClient.ts';
import { performance } from 'node:perf_hooks';

/** Local model override (e.g. OLLAMA_MODEL=qwen2.5:7b for the size comparison); default qwen3:4b. */
export const LOCAL_MODEL = /^[A-Za-z0-9][\w.\-]*(:[\w.\-]+)?$/.test(process.env.OLLAMA_MODEL?.trim() ?? '')
  ? (process.env.OLLAMA_MODEL as string).trim()
  : 'qwen3:4b';
export function ollamaEndpoint(raw = process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434'): string {
  const url = new URL(raw);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/') throw new UsageBlockedError('BLOCKED_LOCAL_TRANSPORT', 'ollama');
  return url.origin;
}

/** No key, cloud endpoint, cloud model, redirects, retries or fallback. Local GPU/CPU inference only. */
export async function localModelFetch(base: string, body: string): Promise<Response> {
  const origin = ollamaEndpoint(base);
  const units = Buffer.byteLength(body) + 512;
  if (units > 8000) throw new UsageBlockedError('BLOCKED_CONTEXT_CAP', 'ollama');
  if (!(await checkLocalModel(origin)).ok) throw new UsageBlockedError('BLOCKED_LOCAL_MODEL', 'ollama');
  const limits = serviceLimits('ollama'), ledger = new UsageLedger();
  let reserved = false;
  try {
    ledger.reserve('ollama', units, limits.cap, limits.calls); reserved = true;
    const started = performance.now();
    const response = await fetch(origin + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body, redirect: 'error', signal: AbortSignal.timeout(60000) });
    if (response.status === 429 || response.status === 402) {
      ledger.finish('ollama', true); reserved = false; await response.body?.cancel(); throw new UsageBlockedError('BLOCKED_QUOTA', 'ollama');
    }
    const chunks: Uint8Array[] = []; let size = 0, firstByteMs: number | null = null;
    const reader = response.body?.getReader();
    if (reader) try {
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        if (value.length && firstByteMs === null) firstByteMs = performance.now() - started;
        size += value.length;
        if (size > 131072) { await reader.cancel(); throw new UsageBlockedError('BLOCKED_RESPONSE_CAP', 'ollama'); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const headers = new Headers(response.headers);
    headers.set('x-aureka-first-byte-ms', firstByteMs === null ? '' : String(firstByteMs));
    return new Response(response.status === 204 ? null : Buffer.concat(chunks), { status: response.status, headers });
  } catch (error) {
    if (error instanceof UsageBlockedError) throw error;
    throw new UsageBlockedError('BLOCKED_LOCAL_RUNTIME', 'ollama');
  } finally { if (reserved) ledger.finish('ollama'); ledger.close(); }
}

export async function checkLocalModel(base = ollamaEndpoint()): Promise<{ ok: boolean; reason?: string; digest?: string }> {
  try {
    const response = await fetch(ollamaEndpoint(base) + '/api/tags', { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) return { ok: false, reason: 'LOCAL_RUNTIME_UNAVAILABLE' };
    const tags = await response.json() as { models?: { name: string; size: number; digest: string; remote_model?: string; remote_host?: string }[] };
    const model = tags.models?.find((v) => v.name === LOCAL_MODEL);
    if (!model || model.remote_model || model.remote_host || model.size < 1000000000 || !/^[a-f0-9]{64}$/.test(model.digest)) return { ok: false, reason: 'LOCAL_MODEL_NOT_INSTALLED' };
    return { ok: true, digest: model.digest };
  } catch { return { ok: false, reason: 'LOCAL_RUNTIME_UNAVAILABLE' }; }
}

/** One explicit empty-prompt model load, separately bounded from inference. Never retries. */
export async function prepareLocalModel() {
  const base = ollamaEndpoint(), probe = await checkLocalModel(base);
  if (!probe.ok) throw new UsageBlockedError('BLOCKED_LOCAL_MODEL', 'ollama');
  const seconds = Number(process.env.OLLAMA_PRELOAD_SECONDS_CAP ?? 180);
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 180) throw new UsageBlockedError('BLOCKED_CONFIG', 'ollama');
  const ledger = new UsageLedger(), limits = serviceLimits('ollama'); let reserved = false;
  const started = performance.now();
  try {
    ledger.reserve('ollama', 0, limits.cap, limits.calls); reserved = true;
    const response = await fetch(base + '/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: LOCAL_MODEL, prompt: '', stream: false, keep_alive: '30m', options: { num_ctx: 8192 } }),
      redirect: 'error', signal: AbortSignal.timeout(seconds * 1000) });
    if (response.status === 429 || response.status === 402) {
      ledger.finish('ollama', true); reserved = false; await response.body?.cancel(); throw new UsageBlockedError('BLOCKED_QUOTA', 'ollama');
    }
    if (!response.ok) { await response.body?.cancel(); throw new UsageBlockedError('BLOCKED_LOCAL_RUNTIME', 'ollama'); }
    const output = await response.json() as { done?: boolean; response?: string };
    if (output.done !== true || output.response !== '') throw new UsageBlockedError('BLOCKED_PRELOAD_RESPONSE', 'ollama');
    return { status: 'LOADED_NO_GENERATION', model: LOCAL_MODEL, digest: probe.digest, loadMs: performance.now() - started };
  } catch (error) { if (error instanceof UsageBlockedError) throw error; throw new UsageBlockedError('BLOCKED_LOCAL_PRELOAD', 'ollama'); }
  finally { if (reserved) ledger.finish('ollama'); ledger.close(); }
}
