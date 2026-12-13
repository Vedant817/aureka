export const SESSION_STORAGE_KEY = "aureka_session_id";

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
}
