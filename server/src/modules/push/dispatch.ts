import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { present } from "@/modules/habits/habits.service";
import { inWindow, localClock, parseReminder, parseTimeOfDay } from "./schedule";
import type { PushPayload, Sender } from "./sender";

/** A recorded dose within this long before a dose time counts as that dose, so a medicine she already took doesn't nag. */
const DOSE_LOOKBACK_MINUTES = 180;
/** The dedupe rows are only needed for the day in question. */
const KEEP_SENT_DAYS = 3;

interface Due {
  kind: "habit" | "medication";
  refId: string;
  slot: string;
  payload: PushPayload;
}

export interface TickResult {
  people: number;
  sent: number;
  removedDevices: number;
}

/**
 * Sends the reminders that are due right now to the devices of the people who allowed them. Called every
 * minute by the server. Safe to call more often or from two servers: each reminder is claimed in the
 * database first (one row per item per day), so it is sent once.
 *
 * What it will not do: remind about something already done (a habit ticked, a dose recorded), remind about
 * an "N days a week" habit whose week is already met, send a reminder more than 20 minutes late, or put the
 * habit's or medicine's name on a lock screen (the text is generic; the details are one tap away).
 */
export async function runReminderTick(now: Date, send: Sender): Promise<TickResult> {
  const result: TickResult = { people: 0, sent: 0, removedDevices: 0 };

  const subscriptions = await prisma.pushSubscription.findMany({
    where: { user: { deletedAt: null } },
    orderBy: { updatedAt: "desc" },
  });
  const byUser = new Map<string, typeof subscriptions>();
  for (const s of subscriptions) byUser.set(s.userId, [...(byUser.get(s.userId) ?? []), s]);
  // Her most recently used device decides which clock "7:00 AM" is read on.
  const clocks = new Map([...byUser].map(([userId, devices]) => [userId, localClock(now, devices[0].timezone)]));
  result.people = byUser.size;

  const due = await dueNow(clocks, now);
  for (const [userId, items] of due) {
    const devices = byUser.get(userId)!;
    const day = clocks.get(userId)!.day;
    for (const item of items) {
      const claimed = await claim(userId, item, day);
      if (!claimed) continue;
      let delivered = false;
      for (const device of devices) {
        const outcome = await send({ endpoint: device.endpoint, p256dh: device.p256dh, auth: device.auth }, item.payload);
        if (outcome === "sent") {
          delivered = true;
          result.sent += 1;
        } else if (outcome === "gone") {
          await prisma.pushSubscription.deleteMany({ where: { id: device.id } });
          result.removedDevices += 1;
        }
      }
      // Nothing got through (a push service hiccup): give the claim back so the next tick can try again.
      if (!delivered) await unclaim(userId, item, day);
    }
  }
  return result;
}

/**
 * What is due right now for everyone subscribed, in a fixed handful of queries however many people there are: every reminder time, then
 * what was already sent today, then (only for what is left) the habits' recent logs and the medicines' recent doses. A popular time such as
 * 7:00 AM used to cost several queries per person on every tick of its window.
 */
async function dueNow(clocks: Map<string, { day: string; minutes: number }>, now: Date): Promise<Map<string, Due[]>> {
  const userIds = [...clocks.keys()];
  const due = new Map<string, Due[]>();
  if (userIds.length === 0) return due;
  const add = (userId: string, item: Due) => due.set(userId, [...(due.get(userId) ?? []), item]);

  const [habitTimes, medicines] = await Promise.all([
    prisma.habit.findMany({ where: { userId: { in: userIds }, archivedAt: null, reminder: { not: null } }, select: { id: true, userId: true, reminder: true } }),
    prisma.medication.findMany({ where: { userId: { in: userIds }, NOT: { times: { isEmpty: true } } }, select: { id: true, userId: true, times: true } }),
  ]);
  const habitsInWindow = habitTimes.flatMap((h) => {
    const at = parseReminder(h.reminder);
    return at !== null && inWindow(clocks.get(h.userId)!.minutes, at) ? [{ ...h, at }] : [];
  });
  const dosesInWindow = medicines.flatMap((m) =>
    m.times.flatMap((time) => {
      const at = parseTimeOfDay(time);
      return at !== null && inWindow(clocks.get(m.userId)!.minutes, at) ? [{ medicationId: m.id, userId: m.userId, time, at }] : [];
    })
  );
  if (habitsInWindow.length === 0 && dosesInWindow.length === 0) return due;

  // Already sent today: nothing more to work out for those.
  const people = [...new Set([...habitsInWindow, ...dosesInWindow].map((x) => x.userId))];
  const days = [...new Set(people.map((u) => clocks.get(u)!.day))];
  const sent = await prisma.pushSent.findMany({ where: { userId: { in: people }, day: { in: days } }, select: { userId: true, kind: true, refId: true, day: true, slot: true } });
  const sentKeys = new Set(sent.map((x) => `${x.userId}|${x.kind}|${x.refId}|${x.day}|${x.slot}`));
  const notSent = (userId: string, kind: Due["kind"], refId: string, slot: string) => !sentKeys.has(`${userId}|${kind}|${refId}|${clocks.get(userId)!.day}|${slot}`);
  const habitsLeft = habitsInWindow.filter((h) => notSent(h.userId, "habit", h.id, String(h.at)));
  const dosesLeft = dosesInWindow.filter((d) => notSent(d.userId, "medication", d.medicationId, d.time));

  if (habitsLeft.length) {
    // A week and a day of logs is enough for "done today" and "this week's count", the only two things a reminder needs.
    const since = new Date(now.getTime() - 9 * 86_400_000);
    const habits = await prisma.habit.findMany({
      where: { id: { in: habitsLeft.map((h) => h.id) } },
      include: { logs: { where: { date: { gte: since } }, orderBy: { date: "desc" } } },
    });
    const slotOf = new Map(habitsLeft.map((h) => [h.id, h.at]));
    for (const row of habits) {
      const habit = present(row, clocks.get(row.userId)!.day);
      if (habit.doneToday) continue;
      if (habit.daysPerWeek < 7 && habit.thisWeek >= habit.daysPerWeek) continue;
      add(row.userId, {
        kind: "habit",
        refId: row.id,
        slot: String(slotOf.get(row.id)),
        payload: {
          title: "Women360",
          body: "A habit on your list is due. Tap to open.",
          url: row.activityCode ? "/app/activity" : "/app/habits",
          tag: `habit-${row.id}`,
        },
      });
    }
  }

  if (dosesLeft.length) {
    // The moment each dose was due, as a real instant, to see whether she has recorded something since.
    const dueAt = (d: (typeof dosesLeft)[number]) => now.getTime() - (clocks.get(d.userId)!.minutes - d.at) * 60_000 - DOSE_LOOKBACK_MINUTES * 60_000;
    const earliest = Math.min(...dosesLeft.map(dueAt));
    const logs = await prisma.medicationLog.findMany({
      where: { medicationId: { in: [...new Set(dosesLeft.map((d) => d.medicationId))] }, recordedAt: { gte: new Date(earliest) } },
      select: { medicationId: true, recordedAt: true },
    });
    for (const d of dosesLeft) {
      if (logs.some((l) => l.medicationId === d.medicationId && l.recordedAt.getTime() >= dueAt(d))) continue;
      add(d.userId, {
        kind: "medication",
        refId: d.medicationId,
        slot: d.time,
        payload: {
          title: "Women360",
          body: "A dose is due. Tap to record it.",
          url: "/app/health",
          tag: `medication-${d.medicationId}-${d.time}`,
        },
      });
    }
  }
  return due;
}

/** True when this call is the one that gets to send it. */
async function claim(userId: string, item: Due, day: string): Promise<boolean> {
  // skipDuplicates: an already-claimed reminder is a normal answer here (every tick inside the window sees it), not an error to log.
  const { count } = await prisma.pushSent.createMany({ data: [{ userId, kind: item.kind, refId: item.refId, day, slot: item.slot }], skipDuplicates: true });
  return count === 1;
}

async function unclaim(userId: string, item: Due, day: string): Promise<void> {
  await prisma.pushSent.deleteMany({ where: { userId, kind: item.kind, refId: item.refId, day, slot: item.slot } });
}

/** Drops dedupe rows that can no longer matter. */
export async function purgeOldPushRecords(now = new Date()): Promise<number> {
  const { count } = await prisma.pushSent.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - KEEP_SENT_DAYS * 86_400_000) } } });
  return count;
}

let running = false;
let lastTickAt: Date | null = null;

/** When the reminder check last completed (for the administrator's status panel), or null if it has not yet. */
export function lastReminderTick(): Date | null {
  return lastTickAt;
}

/** One scheduled tick: never overlaps itself, never throws. */
export async function scheduledTick(send: Sender): Promise<void> {
  if (running) return;
  running = true;
  try {
    const r = await runReminderTick(new Date(), send);
    lastTickAt = new Date();
    if (r.sent > 0 || r.removedDevices > 0) logger.info(r, "Reminders sent");
  } catch (err) {
    logger.error({ err }, "Reminder tick failed");
  } finally {
    running = false;
  }
}
