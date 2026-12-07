import { describe, expect, it } from "vitest";
import { MAX_TRIES, checkPin, hasLock, removeLock, setLock, triesLeft, validPin, type LockStore } from "./appLock";

function memory(): LockStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

describe("the app lock", () => {
  it("accepts 4 to 6 digits only", () => {
    expect(validPin("1234")).toBe(true);
    expect(validPin("123456")).toBe(true);
    expect(validPin("123")).toBe(false);
    expect(validPin("1234567")).toBe(false);
    expect(validPin("12a4")).toBe(false);
  });

  it("stores a salted hash, never the PIN, and checks it", async () => {
    const s = memory();
    await setLock(s, "u1", "2580", 1);
    const raw = [...s.data.values()][0];
    expect(raw).not.toContain("2580");
    expect(hasLock(s, "u1")).toBe(true);
    expect(hasLock(s, "u2")).toBe(false); // per account
    expect(await checkPin(s, "u1", "2580")).toBe("ok");
    expect(await checkPin(s, "u1", "0000")).toBe("wrong");
    expect(triesLeft(s, "u1")).toBe(MAX_TRIES - 1);
    // A right PIN resets the count.
    expect(await checkPin(s, "u1", "2580")).toBe("ok");
    expect(triesLeft(s, "u1")).toBe(MAX_TRIES);
  });

  it("signs her out after five wrong tries and removes the lock", async () => {
    const s = memory();
    await setLock(s, "u1", "2580", 1);
    for (let i = 1; i < MAX_TRIES; i++) expect(await checkPin(s, "u1", "1111")).toBe("wrong");
    expect(await checkPin(s, "u1", "1111")).toBe("signOut");
    expect(hasLock(s, "u1")).toBe(false);
  });

  it("two locks of the same PIN don't look alike (random salt)", async () => {
    const a = memory();
    const b = memory();
    await setLock(a, "u1", "2580", 1);
    await setLock(b, "u1", "2580", 1);
    expect([...a.data.values()][0]).not.toBe([...b.data.values()][0]);
    removeLock(a, "u1");
    expect(hasLock(a, "u1")).toBe(false);
  });
});
