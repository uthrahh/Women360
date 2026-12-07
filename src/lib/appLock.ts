/**
 * The app lock: a PIN that keeps Women360 closed on this device to anyone who picks up the phone (many phones are shared in a family).
 *
 * The PIN never leaves the device and is never stored: only a PBKDF2-SHA256 hash of it (200,000 rounds, a random salt), per account, in
 * this browser's storage. It is a screen lock against a casual look, not encryption: someone with the phone's developer tools could get
 * past it, so the phone's own screen lock still matters (Settings says so). Five wrong tries sign her out, which removes the lock; her
 * password brings her back in.
 */

export const PIN_LENGTH = { min: 4, max: 6 };
export const MAX_TRIES = 5;
const ROUNDS = 200_000;
const KEY = (userId: string) => `w360_lock_${userId}`;

export interface LockStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

interface Saved {
  salt: string;
  hash: string;
  /** Minutes away before it locks again (0 = every time the app is hidden). */
  after: number;
  tries: number;
}

const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf instanceof Uint8Array ? buf : new Uint8Array(buf))));
const fromB64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const validPin = (pin: string) => new RegExp(`^\\d{${PIN_LENGTH.min},${PIN_LENGTH.max}}$`).test(pin);

async function derive(pin: string, salt: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ROUNDS }, key, 256);
  return b64(bits);
}

function read(store: LockStore, userId: string): Saved | null {
  try {
    const raw = store.getItem(KEY(userId));
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

export const hasLock = (store: LockStore, userId: string) => read(store, userId) !== null;
export const lockAfterMinutes = (store: LockStore, userId: string) => read(store, userId)?.after ?? 1;

export async function setLock(store: LockStore, userId: string, pin: string, after: number): Promise<void> {
  if (!validPin(pin)) throw new Error(`Use ${PIN_LENGTH.min} to ${PIN_LENGTH.max} digits.`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  store.setItem(KEY(userId), JSON.stringify({ salt: b64(salt), hash: await derive(pin, salt), after, tries: 0 } satisfies Saved));
}

export const removeLock = (store: LockStore, userId: string) => store.removeItem(KEY(userId));

/**
 * Checks a PIN. Right: the count of wrong tries resets. Wrong: it goes up, and on the fifth the lock reports "signOut" (the caller signs
 * her out, and the lock is removed with it).
 */
export async function checkPin(store: LockStore, userId: string, pin: string): Promise<"ok" | "wrong" | "signOut"> {
  const saved = read(store, userId);
  if (!saved) return "ok";
  const ok = (await derive(pin, fromB64(saved.salt))) === saved.hash;
  if (ok) {
    store.setItem(KEY(userId), JSON.stringify({ ...saved, tries: 0 }));
    return "ok";
  }
  const tries = saved.tries + 1;
  if (tries >= MAX_TRIES) {
    removeLock(store, userId);
    return "signOut";
  }
  store.setItem(KEY(userId), JSON.stringify({ ...saved, tries }));
  return "wrong";
}

export const triesLeft = (store: LockStore, userId: string) => MAX_TRIES - (read(store, userId)?.tries ?? 0);

/** A storage that never throws (private windows can refuse storage): the lock is then simply off. */
export const safeStore: LockStore = {
  getItem: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* the lock stays off */
    }
  },
  removeItem: (k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* nothing to remove */
    }
  },
};
