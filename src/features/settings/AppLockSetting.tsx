import { useState, type FormEvent } from "react";
import { useApp } from "@/context/AppContext";
import { PIN_LENGTH, checkPin, hasLock, removeLock, safeStore, setLock, validPin } from "@/lib/appLock";
import { ToggleRow } from "@/components/ui/ToggleRow";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { SegmentedChoice } from "@/components/ui/SegmentedChoice";
import { useToast } from "@/components/ui/Toast";

function PinInput({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <input
        id={id}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        pattern="[0-9]*"
        maxLength={PIN_LENGTH.max}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        className="px-4 py-3 rounded-xl border border-[var(--w360-border)] bg-[var(--w360-bg-raised)] text-[var(--w360-text)] text-xl tracking-[0.4em] tabular-nums"
      />
    </div>
  );
}

/**
 * Settings > Features: lock Women360 on this device with a PIN. Turning it on asks for the PIN twice (there is no way to see it, so a typo
 * would lock her out) and when to lock again; turning it off asks for the PIN, so someone holding an unlocked phone can't quietly remove it.
 */
export function AppLockSetting() {
  const { auth } = useApp();
  const userId = auth.user?.id ?? "";
  const [on, setOn] = useState(() => hasLock(safeStore, userId));
  const [dialog, setDialog] = useState<"set" | "remove" | null>(null);
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [after, setAfter] = useState<"0" | "1" | "5">("1");
  const [error, setError] = useState("");
  const toast = useToast();

  const open = (d: "set" | "remove") => {
    setPin("");
    setAgain("");
    setError("");
    setDialog(d);
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!validPin(pin)) return setError(`Use ${PIN_LENGTH.min} to ${PIN_LENGTH.max} digits.`);
    if (pin !== again) return setError("The two PINs don't match.");
    await setLock(safeStore, userId, pin, Number(after));
    setOn(true);
    setDialog(null);
    toast.show("Women360 will ask for your PIN on this device");
  }

  async function remove(e: FormEvent) {
    e.preventDefault();
    const result = await checkPin(safeStore, userId, pin);
    if (result === "wrong") return setError("That PIN isn't right.");
    removeLock(safeStore, userId);
    setOn(false);
    setDialog(null);
    if (result === "signOut") auth.logout();
    else toast.show("The PIN lock is off");
  }

  return (
    <>
      <ToggleRow
        title="Lock with a PIN on this device"
        description="Asks for a PIN when Women360 opens and after you've been away, so someone who picks up your phone can't read your records. It works with your phone's own screen lock, not instead of it."
        checked={on}
        onChange={() => open(on ? "remove" : "set")}
      />
      <Modal open={dialog === "set"} onClose={() => setDialog(null)} title="Set a PIN" size="sm">
        <form className="flex flex-col gap-4" onSubmit={save}>
          <PinInput id="lock-pin" label={`New PIN (${PIN_LENGTH.min} to ${PIN_LENGTH.max} digits)`} value={pin} onChange={setPin} />
          <PinInput id="lock-pin-again" label="The same PIN again" value={again} onChange={setAgain} />
          <SegmentedChoice<"0" | "1" | "5">
            label="Lock again when I've been away"
            options={[{ value: "0", label: "Straight away" }, { value: "1", label: "1 minute" }, { value: "5", label: "5 minutes" }]}
            value={after}
            onChange={setAfter}
          />
          <p className="text-xs text-[var(--w360-text-muted)]">The PIN stays on this device and isn't sent anywhere. If you forget it, sign out and in again with your password.</p>
          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <Button type="submit">Turn on the lock</Button>
        </form>
      </Modal>
      <Modal open={dialog === "remove"} onClose={() => setDialog(null)} title="Turn off the PIN lock" size="sm">
        <form className="flex flex-col gap-4" onSubmit={remove}>
          <PinInput id="lock-pin-off" label="Your PIN" value={pin} onChange={(v) => { setError(""); setPin(v); }} />
          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <Button type="submit" disabled={pin.length < PIN_LENGTH.min}>Turn off</Button>
        </form>
      </Modal>
    </>
  );
}
