import { UsageLedger, UsageBlockedError, serviceLimits } from './quotaClient.ts';
import { performance } from 'node:perf_hooks';

export const LOCAL_MODEL = 'qwen3:4b';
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
