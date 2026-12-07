import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Lock } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { MAX_TRIES, PIN_LENGTH, checkPin, hasLock, lockAfterMinutes, removeLock, safeStore, triesLeft } from "@/lib/appLock";
import { Button } from "@/components/ui/Button";

/** Locks the app when it opens and after she has been away, if she set a PIN on this device. Nothing behind it is rendered while locked. */
export function AppLockGate({ children }: { children: ReactNode }) {
  const { auth } = useApp();
  const userId = auth.user?.id ?? null;
  const [locked, setLocked] = useState(() => !!userId && hasLock(safeStore, userId));
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => {
    if (!userId) return;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
        return;
      }
      if (hiddenAt.current !== null && hasLock(safeStore, userId) && Date.now() - hiddenAt.current >= lockAfterMinutes(safeStore, userId) * 60_000) {
        setLocked(true);
      }
      hiddenAt.current = null;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [userId]);

  if (locked && userId) return <LockScreen userId={userId} onUnlock={() => setLocked(false)} />;
  return <>{children}</>;
}

/** Deliberately says nothing about what is inside: a person glancing at the phone sees only that an app is locked. */
function LockScreen({ userId, onUnlock }: { userId: string; onUnlock: () => void }) {
  const { auth } = useApp();
  const nav = useNavigate();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pin) return;
    setBusy(true);
    const result = await checkPin(safeStore, userId, pin);
    setBusy(false);
    if (result === "ok") return onUnlock();
    setPin("");
    if (result === "signOut") {
      auth.logout();
      nav("/login", { replace: true });
      return;
    }
    const left = triesLeft(safeStore, userId);
    setError(`That PIN isn't right. ${left} ${left === 1 ? "try" : "tries"} left before you're signed out.`);
    input.current?.focus();
  }

  return (
    <main className="min-h-screen grid place-items-center px-6 bg-[var(--w360-bg)]">
      <form onSubmit={submit} className="w-full max-w-xs flex flex-col items-center gap-5 text-center">
        <span aria-hidden className="grid place-items-center w-14 h-14 rounded-2xl bg-[var(--w360-text)] text-[var(--w360-bg)]">
          <Lock size={24} />
        </span>
        <h1 className="font-display text-2xl font-semibold">Women360 is locked</h1>
        <label htmlFor="app-lock-pin" className="sr-only">Your PIN</label>
        <input
          id="app-lock-pin"
          ref={input}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]*"
          maxLength={PIN_LENGTH.max}
          value={pin}
          onChange={(e) => {
            setError("");
            setPin(e.target.value.replace(/\D/g, ""));
          }}
          aria-invalid={!!error}
          aria-describedby={error ? "app-lock-error" : undefined}
          placeholder="PIN"
          className="w-full text-center text-2xl tracking-[0.5em] tabular-nums px-4 py-3 rounded-xl border border-[var(--w360-border)] bg-[var(--w360-bg-raised)] text-[var(--w360-text)] placeholder:tracking-normal placeholder:text-base placeholder:text-[var(--w360-text-muted)]"
        />
        {error && (
          <p id="app-lock-error" role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <Button type="submit" fullWidth disabled={busy || pin.length < PIN_LENGTH.min}>
          {busy ? "Checking…" : "Unlock"}
        </Button>
        <button
          type="button"
          className="text-sm text-[var(--w360-text-muted)] underline underline-offset-4"
          onClick={() => {
            // Her password is the way back in, so the forgotten PIN goes with the sign-out.
            removeLock(safeStore, userId);
            auth.logout();
            nav("/login", { replace: true });
          }}
        >
          Forgot your PIN? Sign out and in again
        </button>
        <p className="text-xs text-[var(--w360-text-muted)]">After {MAX_TRIES} wrong tries you're signed out, and the PIN is removed.</p>
      </form>
    </main>
  );
}
