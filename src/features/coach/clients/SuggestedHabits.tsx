import type { SuggestionItem } from "@/types/clients";
import { shortDate } from "@/types/clients";
import { ProgressBar } from "@/components/ui/ProgressBar";

const often = (n: number) => (n === 7 ? "every day" : `${n} days a week`);

/**
 * Habits suggested at consultations in this coach's specialities: whether she took each up and, once she has, how often she actually did
 * it (from her own ticks). The coach sees the habit, never anything else about her other habits.
 */
export function SuggestedHabits({ items, usesApp }: { items: SuggestionItem[]; usesApp: boolean }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="cr-sugg" className="flex flex-col gap-3 border-t border-[var(--w360-border)] pt-5">
      <h3 id="cr-sugg" className="font-display text-lg font-semibold">Habits you suggested</h3>
      {!usesApp && <p className="text-xs text-[var(--w360-text-muted)]">She'll see these once she uses the app.</p>}
      <ul className="flex flex-col gap-4">
        {items.map((s) => (
          <li key={s.id} className="flex flex-col gap-1 text-sm">
            <p>
              <span className="font-medium">{s.title}</span>{" "}
              <span className="text-[var(--w360-text-muted)]">
                · {often(s.daysPerWeek)}
                {s.target ? `, ${s.target} ${s.unit ?? ""}` : ""} · {shortDate(s.suggestedOn)}
                {!s.mine && s.coach ? ` · ${s.coach}` : ""}
              </span>
            </p>
            {s.status === "OFFERED" && <p className="text-[var(--w360-text-muted)]">Waiting for her to add it.</p>}
            {s.status === "DECLINED" && <p className="text-[var(--w360-text-muted)]">She chose not to add it.</p>}
            {s.status === "ACCEPTED" && s.progress && (
              <div className="flex flex-col gap-1 max-w-sm">
                <p className="tabular-nums">
                  Done on {s.progress.done} of {s.progress.expected} planned {s.progress.expected === 1 ? "day" : "days"}
                  <span className="text-[var(--w360-text-muted)]">{s.progress.window < 14 ? ` since she added it` : " in the last 14 days"}</span>
                  {s.stillHasHabit === false && <span className="text-[var(--w360-text-muted)]"> (she has since archived it)</span>}
                </p>
                <ProgressBar value={(s.progress.done / s.progress.expected) * 100} label={`${s.title}: done ${s.progress.done} of ${s.progress.expected}`} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
