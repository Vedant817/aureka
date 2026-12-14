import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CALL_TOKEN_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  clearStoredSessionId,
  getStoredValue,
  readCallToken,
  readStoredSessionId,
  safeSessionStorage,
  setStoredValue,
  storeCallToken,
  storeSessionId,
} from "../src/sessionPersist.ts";

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    map,
  };
}

const throwingStorage = {
  getItem: (): string => {
    throw new Error("denied");
  },
  setItem: (): void => {
    throw new Error("denied");
  },
  removeItem: (): void => {
    throw new Error("denied");
  },
};

describe("session persistence for reload-resume (F2)", () => {
  it("round-trips a stored session id", () => {
    const storage = fakeStorage();
    assert.equal(readStoredSessionId(storage), null);
    storeSessionId(storage, "S-0042");
    assert.equal(storage.map.get(SESSION_STORAGE_KEY), "S-0042");
    assert.equal(readStoredSessionId(storage), "S-0042");
  });

  it("round-trips the call token and clearing removes it with the session id (B1)", () => {
    const storage = fakeStorage();
    storeCallToken(storage, "tok-123");
    assert.equal(storage.map.get(CALL_TOKEN_STORAGE_KEY), "tok-123");
    assert.equal(readCallToken(storage), "tok-123");
    storeSessionId(storage, "S-9");
    clearStoredSessionId(storage);
    assert.equal(readCallToken(storage), null);
    assert.equal(readStoredSessionId(storage), null);
  });

  it("clearing removes the stored id (End Call / new call)", () => {
    const storage = fakeStorage({ [SESSION_STORAGE_KEY]: "S-0042" });
    clearStoredSessionId(storage);
    assert.equal(readStoredSessionId(storage), null);
  });

  it("treats an empty stored value as absent", () => {
    const storage = fakeStorage({ [SESSION_STORAGE_KEY]: "" });
    assert.equal(readStoredSessionId(storage), null);
  });

  it("safeSessionStorage survives a throwing storage getter (Review F2)", () => {
    const denied = () => {
      throw new Error("SecurityError: access denied");
    };
    const storage = safeSessionStorage(denied);
    assert.doesNotThrow(() => storeSessionId(storage, "S-1"));
    assert.equal(readStoredSessionId(storage), "S-1");
    const real = fakeStorage();
    assert.equal(safeSessionStorage(() => real), real);
  });

  it("generic stored values round-trip and never throw", () => {
    const storage = fakeStorage();
    setStoredValue(storage, "k", "v");
    assert.equal(getStoredValue(storage, "k"), "v");
    assert.equal(getStoredValue(throwingStorage, "k"), null);
    assert.doesNotThrow(() => setStoredValue(throwingStorage, "k", "v"));
  });

  it("never throws when storage is unavailable", () => {
    assert.equal(readStoredSessionId(throwingStorage), null);
    assert.doesNotThrow(() => storeSessionId(throwingStorage, "S-0001"));
    assert.doesNotThrow(() => clearStoredSessionId(throwingStorage));
  });
});
