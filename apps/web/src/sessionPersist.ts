export const SESSION_STORAGE_KEY = "aureka_session_id";
export const CALL_TOKEN_STORAGE_KEY = "aureka_call_token";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Stored call session id for reload-resume; null when absent or storage unavailable. */
export function readStoredSessionId(storage: StorageLike): string | null {
  try {
    const value = storage.getItem(SESSION_STORAGE_KEY);
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

export function storeSessionId(storage: StorageLike, sessionId: string): void {
  try {
    storage.setItem(SESSION_STORAGE_KEY, sessionId);
  } catch {
    // Storage unavailable (private mode); the call still works without resume.
  }
}

export function clearStoredSessionId(storage: StorageLike): void {
  try {
    storage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore unavailable storage.
  }
  try {
    storage.removeItem(CALL_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}

/** Per-call bearer token for GET state (B1); issued at call start, never rendered. */
export function storeCallToken(storage: StorageLike, token: string): void {
  try {
    storage.setItem(CALL_TOKEN_STORAGE_KEY, token);
  } catch {
    // Storage unavailable (private mode); state reads will prompt a refresh.
  }
}

export function readCallToken(storage: StorageLike): string | null {
  try {
    const value = storage.getItem(CALL_TOKEN_STORAGE_KEY);
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

/** Safe generic stored-value access (same never-throw contract). */
export function getStoredValue(storage: StorageLike, key: string): string | null {
  try {
    const value = storage.getItem(key);
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

export function setStoredValue(storage: StorageLike, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Storage unavailable (private mode); the call still works without it.
  }
}

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

/**
 * Returns the real sessionStorage, or an in-memory stand-in when merely
 * accessing it throws (denied cookies / sandboxed frame raise SecurityError
 * on the getter itself, before any method-level try/catch can run).
 */
export function safeSessionStorage(
  provider: () => StorageLike = () => sessionStorage,
): StorageLike {
  try {
    return provider();
  } catch {
    return memoryStorage();
  }
}
