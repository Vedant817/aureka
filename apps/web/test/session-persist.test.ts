import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SESSION_STORAGE_KEY,
  clearStoredSessionId,
  readStoredSessionId,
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

  it("clearing removes the stored id (End Call / new call)", () => {
    const storage = fakeStorage({ [SESSION_STORAGE_KEY]: "S-0042" });
    clearStoredSessionId(storage);
    assert.equal(readStoredSessionId(storage), null);
  });

  it("treats an empty stored value as absent", () => {
    const storage = fakeStorage({ [SESSION_STORAGE_KEY]: "" });
    assert.equal(readStoredSessionId(storage), null);
  });

  it("never throws when storage is unavailable", () => {
    assert.equal(readStoredSessionId(throwingStorage), null);
    assert.doesNotThrow(() => storeSessionId(throwingStorage, "S-0001"));
    assert.doesNotThrow(() => clearStoredSessionId(throwingStorage));
  });
});
