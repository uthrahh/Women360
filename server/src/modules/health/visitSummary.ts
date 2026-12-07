import { prisma } from "@/lib/prisma";
import { ageOn } from "@/lib/age";
import { detectPeriods } from "@/modules/cycle/cycle.service";

/**
 * "For my appointment": the facts from her own logs that a doctor usually asks for, on one page. Only what she recorded, counted and
 * dated: no interpretation, no ranges, no "normal" or "abnormal", nothing inferred. Period lengths appear only where she logged every
 * day of the period; a cycle length is the days between two period starts she logged.
 */

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const round1 = (n: number) => Math.round(n * 10) / 10;

export interface VisitSummaryInput {
  today: string;
  name: string;
  dateOfBirth: string | null;
  cycleTracking: boolean;
  usualCycleLength: number | null;
  periodDays: { date: Date; flow: "SPOTTING" | "LIGHT" | "MEDIUM" | "HEAVY" | null }[];
  symptomDays: { date: Date; symptoms: string[] }[];
  medicines: { name: string; dose: string; schedule: string; times: string[]; createdAt: Date; taken30: number }[];
  vitals: { type: "WEIGHT" | "BLOOD_PRESSURE" | "RESTING_HR"; value: string; date: Date }[];
  sleep30: { durationHours: number; quality: number }[];
  mood30: number[];
  conditions: string[];
}

const MOOD = ["struggling", "low", "okay", "good", "great"];

export function buildVisitSummary(i: VisitSummaryInput) {
  const today = new Date(i.today + "T00:00:00Z");
  const periods = i.cycleTracking ? detectPeriods(i.periodDays.map((d) => ({ date: d.date, flow: d.flow }))) : [];
  const recent = periods.slice(-7);
  const cycleLengths = recent.slice(1).map((p, n) => Math.round((p.start.getTime() - recent[n].start.getTime()) / DAY));
  const last = recent[recent.length - 1];

  const since = new Date(today.getTime() - 89 * DAY);
  const counts = new Map<string, number>();
  for (const d of i.symptomDays) if (d.date >= since) for (const s of new Set(d.symptoms)) counts.set(s, (counts.get(s) ?? 0) + 1);

  const latest = (type: VisitSummaryInput["vitals"][number]["type"]) =>
    i.vitals.filter((v) => v.type === type).sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 3).map((v) => ({ date: iso(v.date), value: v.value }));

  const sleep = i.sleep30.length ? { nights: i.sleep30.length, averageHours: round1(i.sleep30.reduce((a, s) => a + s.durationHours, 0) / i.sleep30.length), averageQuality: round1(i.sleep30.reduce((a, s) => a + s.quality, 0) / i.sleep30.length) } : null;
  // The mood she logged most often (a lower one wins a tie): moods are categories, so they are counted, not averaged.
  const moodCounts = [0, 1, 2, 3, 4].map((m) => i.mood30.filter((x) => x === m).length);
  const typicalMood = i.mood30.length ? moodCounts.indexOf(Math.max(...moodCounts)) : null;

  return {
    generatedOn: i.today,
    name: i.name,
    age: i.dateOfBirth ? ageOn(i.dateOfBirth, i.today) : null,
    cycle: i.cycleTracking
      ? {
          lastPeriodStart: last ? iso(last.start) : null,
          daysSinceLastStart: last ? Math.round((today.getTime() - last.start.getTime()) / DAY) : null,
          // Oldest first, as a doctor reads a history.
          periods: recent.map((p) => ({ start: iso(p.start), lengthDays: p.lengthKnown ? Math.round((p.end.getTime() - p.start.getTime()) / DAY) + 1 : null })),
          cycleLengths,
          usualCycleLength: i.usualCycleLength,
        }
      : null,
    symptoms90: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12).map(([symptom, days]) => ({ symptom, days })),
    medicines: i.medicines.map((m) => {
      // Doses she recorded as taken, against the doses her schedule asked for in the last 30 days (or since she added the medicine).
      const days = Math.min(30, Math.max(1, Math.round((today.getTime() - m.createdAt.getTime()) / DAY) + 1));
      const expected = m.times.length * days;
      return { name: m.name, dose: m.dose, schedule: m.schedule, takenPercent: expected > 0 ? Math.min(100, Math.round((m.taken30 / expected) * 100)) : null };
    }),
    measurements: { bloodPressure: latest("BLOOD_PRESSURE"), weight: latest("WEIGHT"), restingHeartRate: latest("RESTING_HR") },
    sleep30: sleep,
    mood30: typicalMood === null ? null : { days: i.mood30.length, typical: MOOD[typicalMood] },
    conditions: i.conditions,
  };
}

export type VisitSummary = ReturnType<typeof buildVisitSummary>;

export async function visitSummaryFor(userId: string, today: string): Promise<VisitSummary> {
  const end = new Date(today + "T00:00:00Z");
  const from30 = new Date(end.getTime() - 29 * DAY);
  const [user, profile, periodDays, symptomDays, meds, vitals, sleep, mood, conditions] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true, dateOfBirth: true, cycleTracking: true } }),
    prisma.cycleProfile.findUnique({ where: { userId }, select: { averageCycleLength: true } }),
    prisma.cycleEntry.findMany({ where: { userId, isPeriod: true, date: { gte: new Date(end.getTime() - 400 * DAY) } }, select: { date: true, flow: true } }),
    prisma.cycleEntry.findMany({ where: { userId, date: { gte: new Date(end.getTime() - 89 * DAY) }, NOT: { symptoms: { isEmpty: true } } }, select: { date: true, symptoms: true } }),
    prisma.medication.findMany({
      where: { userId },
      orderBy: { name: "asc" },
      select: { name: true, dose: true, schedule: true, times: true, createdAt: true, _count: { select: { logs: { where: { status: "TAKEN", scheduledFor: { gte: from30 } } } } } },
    }),
    prisma.vitalMeasurement.findMany({ where: { userId }, orderBy: { date: "desc" }, take: 60, select: { type: true, value: true, date: true } }),
    prisma.sleepEntry.findMany({ where: { userId, date: { gte: from30, lte: end } }, select: { durationHours: true, quality: true } }),
    prisma.wellbeingEntry.findMany({ where: { userId, date: { gte: from30, lte: end } }, select: { mood: true } }),
    prisma.userCondition.findMany({ where: { userId }, select: { condition: true } }),
  ]);
  return buildVisitSummary({
    today,
    name: user.name,
    dateOfBirth: user.dateOfBirth ? iso(user.dateOfBirth) : null,
    cycleTracking: user.cycleTracking,
    usualCycleLength: profile?.averageCycleLength ?? null,
    periodDays: periodDays.map((d) => ({ date: d.date, flow: d.flow })),
    symptomDays,
    medicines: meds.map((m) => ({ name: m.name, dose: m.dose, schedule: m.schedule, times: m.times, createdAt: m.createdAt, taken30: m._count.logs })),
    vitals,
    sleep30: sleep,
    mood30: mood.map((m) => m.mood),
    conditions: conditions.map((c) => c.condition),
  });
}
