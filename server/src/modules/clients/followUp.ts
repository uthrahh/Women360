/**
 * Small pure rules for the coach's loop with a client: how a suggested habit is going, and where a client stands for follow-up.
 * Unit-tested; no database.
 */

const DAY = 86_400_000;
const toUtc = (iso: string) => Date.parse(iso + "T00:00:00Z");
export const addDays = (iso: string, n: number) => new Date(toUtc(iso) + n * DAY).toISOString().slice(0, 10);

/**
 * A suggested habit she took up, over the last 14 days (or since she added it, if that is shorter): the days she did it and the
 * days it was meant for (days a week, scaled to the window). "Did it" follows the habit's own rule: an amount habit counts once the
 * amount reaches its target.
 */
export function adherence(
  logs: { date: string; amount: number | null }[],
  habit: { target: number | null; daysPerWeek: number; addedOn: string },
  today: string
): { done: number; expected: number; window: number } {
  const from = [addDays(today, -13), habit.addedOn].sort()[1];
  const window = Math.max(1, Math.round((toUtc(today) - toUtc(from)) / DAY) + 1);
  const doneDays = new Set(logs.filter((l) => l.date >= from && l.date <= today && (habit.target === null || (l.amount ?? 0) >= habit.target)).map((l) => l.date));
  return { done: doneDays.size, expected: Math.max(1, Math.round((habit.daysPerWeek * window) / 7)), window };
}

export type FollowUpState = { state: "overdue" | "today" | "soon"; date: string; daysLate: number } | null;

/**
 * Where a client stands for follow-up, from the latest consultation this coach can see: due today, overdue (the date passed and no
 * consultation has been recorded since), or due within the next 7 days. Null when there is nothing to follow up.
 */
export function followUpOf(consultations: { date: string; nextFollowUp: string | null }[], today: string): FollowUpState {
  if (consultations.length === 0) return null;
  const latest = [...consultations].sort((a, b) => b.date.localeCompare(a.date))[0];
  const next = latest.nextFollowUp;
  if (!next) return null;
  if (next === today) return { state: "today", date: next, daysLate: 0 };
  if (next < today) return { state: "overdue", date: next, daysLate: Math.round((toUtc(today) - toUtc(next)) / DAY) };
  if (next <= addDays(today, 7)) return { state: "soon", date: next, daysLate: 0 };
  return null;
}

/** The averages a coach can pre-fill the lifestyle section from: her own last 14 days, only from days she logged that measure. */
export function lifestyleFromLogs(days: { sleepHours?: number; waterMl?: number; activeMinutes?: number }[]) {
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const sleep = days.map((d) => d.sleepHours).filter((x): x is number => typeof x === "number");
  const water = days.map((d) => d.waterMl).filter((x): x is number => typeof x === "number");
  const active = days.filter((d) => typeof d.activeMinutes === "number" && d.activeMinutes > 0).length;
  const sleepAvg = avg(sleep);
  const waterAvg = avg(water);
  return {
    // Rounded to the form's own steps (half hours; quarter litres), and only when there are enough days to mean something.
    sleepHours: sleep.length >= 3 && sleepAvg !== null ? Math.round(sleepAvg * 2) / 2 : null,
    waterLitres: water.length >= 3 && waterAvg !== null ? Math.round((waterAvg / 1000) * 4) / 4 : null,
    activeDaysPerWeek: days.length > 0 ? Math.round((active / 14) * 7 * 10) / 10 : null,
    basis: { sleepNights: sleep.length, waterDays: water.length, activeDays: active },
  };
}
