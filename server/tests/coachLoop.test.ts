import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "@/app";
import { prisma } from "@/lib/prisma";
import { adherence, followUpOf, lifestyleFromLogs } from "@/modules/clients/followUp";

const app = createApp();
const as = (t: string) => ({ Authorization: `Bearer ${t}` });
const birth = `${new Date().getUTCFullYear() - 35}-03-03`;

async function account(label: string, role?: "COACH", specialities: ("NUTRITION" | "FITNESS" | "GENERAL")[] = []) {
  const email = `${label.toLowerCase().replace(/\s+/g, "-")}.${Date.now()}.${Math.random().toString(36).slice(2)}@example.com`;
  const reg = await request(app).post("/api/v1/auth/register").send({ name: label, email, password: "a-long-enough-password" });
  const id = reg.body.data.user.id as string;
  if (role) await prisma.user.update({ where: { id }, data: { role, coachSpecialities: specialities } });
  const login = await request(app).post("/api/v1/auth/login").send({ email, password: "a-long-enough-password" });
  return { id, token: login.body.data.accessToken as string };
}

describe("coach loop rules (pure)", () => {
  it("counts how often a suggested habit was done, against the days it was meant for", () => {
    const logs = [{ date: "2026-12-01", amount: null }, { date: "2026-12-02", amount: null }, { date: "2026-12-02", amount: null }];
    expect(adherence(logs, { target: null, daysPerWeek: 7, addedOn: "2026-11-01" }, "2026-12-04")).toEqual({ done: 2, expected: 14, window: 14 });
    // Added three days ago: judged over those three days only.
    expect(adherence(logs, { target: null, daysPerWeek: 7, addedOn: "2026-12-02" }, "2026-12-04")).toEqual({ done: 1, expected: 3, window: 3 });
    // An amount habit counts once the amount reaches the target.
    expect(adherence([{ date: "2026-12-03", amount: 10 }, { date: "2026-12-04", amount: 25 }], { target: 20, daysPerWeek: 5, addedOn: "2026-11-01" }, "2026-12-04").done).toBe(1);
  });

  it("knows who is overdue, due today or due soon, from the latest consultation", () => {
    expect(followUpOf([{ date: "2026-11-20", nextFollowUp: "2026-12-01" }], "2026-12-04")).toEqual({ state: "overdue", date: "2026-12-01", daysLate: 3 });
    expect(followUpOf([{ date: "2026-11-20", nextFollowUp: "2026-12-04" }], "2026-12-04")?.state).toBe("today");
    expect(followUpOf([{ date: "2026-11-20", nextFollowUp: "2026-12-09" }], "2026-12-04")?.state).toBe("soon");
    // A consultation recorded after the follow-up date closes it.
    expect(followUpOf([{ date: "2026-11-20", nextFollowUp: "2026-12-01" }, { date: "2026-12-02", nextFollowUp: null }], "2026-12-04")).toBeNull();
    expect(followUpOf([], "2026-12-04")).toBeNull();
  });

  it("pre-fills lifestyle only from enough of her own days, rounded to the form's steps", () => {
    const days = [{ sleepHours: 6.2, waterMl: 1500 }, { sleepHours: 6.6, waterMl: 1700 }, { sleepHours: 7.1, activeMinutes: 30 }];
    expect(lifestyleFromLogs(days)).toMatchObject({ sleepHours: 6.5, waterLitres: null, basis: { sleepNights: 3, waterDays: 2, activeDays: 1 } });
  });
});

describe("a coach's suggested habits reach the client and come back as progress", () => {
  it("runs the whole loop, and the coach's Today shows follow-ups and new habits", async () => {
    const coach = await account("Loop Coach", "COACH", ["NUTRITION"]);
    const fitness = await account("Loop Fitness", "COACH", ["FITNESS"]);
    const created = await request(app).post("/api/v1/coach/clients").set(as(coach.token)).send({ name: "Loop Client", dateOfBirth: birth, tracksCycle: true, consent: true });
    const clientId = created.body.data.id as string;
    await request(app).post(`/api/v1/coach/clients/${clientId}/coaches`).set(as(coach.token)).send({ coachId: fitness.id });

    // She claims her record so she can use the app.
    const inv = await request(app).post(`/api/v1/coach/clients/${clientId}/invite`).set(as(coach.token));
    const token = new URL(inv.body.data.link).searchParams.get("token")!;
    const claim = await request(app).post(`/api/v1/invites/${token}`).send({ password: "a-long-enough-password", email: `loop.${Date.now()}@example.com`, agreed: true });
    const her = { Authorization: `Bearer ${claim.body.data.accessToken}` };

    const today = new Date().toISOString().slice(0, 10);
    const consult = await request(app).post(`/api/v1/coach/clients/${clientId}/consultations`).set(as(coach.token)).send({
      area: "NUTRITION", date: today, planGiven: "More vegetables", nextFollowUp: today,
      suggestions: [{ title: "A vegetable with lunch", daysPerWeek: 5 }, { title: "Water before tea", daysPerWeek: 7, target: 250, unit: "ml" }],
    });
    expect(consult.status).toBe(201);
    // Too many suggestions in one go is refused.
    const six = Array.from({ length: 6 }, (_, i) => ({ title: `Habit ${i}`, daysPerWeek: 3 }));
    expect((await request(app).post(`/api/v1/coach/clients/${clientId}/consultations`).set(as(coach.token)).send({ area: "NUTRITION", date: today, suggestions: six })).status).toBe(422);

    const offered = await request(app).get("/api/v1/coaching/suggestions").set(her);
    expect(offered.body.data.map((x: { title: string }) => x.title).sort()).toEqual(["A vegetable with lunch", "Water before tea"]);
    const veg = offered.body.data.find((x: { title: string }) => x.title === "A vegetable with lunch");
    const water = offered.body.data.find((x: { title: string }) => x.title === "Water before tea");
    const accepted = await request(app).post(`/api/v1/coaching/suggestions/${veg.id}/accept`).set(her);
    expect(accepted.status).toBe(200);
    await request(app).post(`/api/v1/coaching/suggestions/${water.id}/decline`).set(her);
    // Answered suggestions can't be answered again.
    expect((await request(app).post(`/api/v1/coaching/suggestions/${veg.id}/accept`).set(her)).status).toBe(404);
    // It is an ordinary habit of hers now; she ticks it today.
    const habits = await request(app).get(`/api/v1/habits?today=${today}`).set(her);
    const habit = habits.body.data.find((h: { title: string }) => h.title === "A vegetable with lunch");
    expect(habit).toBeTruthy();
    await prisma.habitLog.create({ data: { habitId: habit.id, date: new Date(today + "T00:00:00Z") } });

    const rec = await request(app).get(`/api/v1/coach/clients/${clientId}`).set(as(coach.token));
    const s = rec.body.data.suggestions.find((x: { title: string }) => x.title === "A vegetable with lunch");
    expect(s).toMatchObject({ status: "ACCEPTED", mine: true, progress: { done: 1 } });
    expect(rec.body.data.suggestions.find((x: { title: string }) => x.title === "Water before tea").status).toBe("DECLINED");
    // The fitness coach doesn't see nutrition suggestions.
    expect((await request(app).get(`/api/v1/coach/clients/${clientId}`).set(as(fitness.token))).body.data.suggestions).toEqual([]);

    const day = await request(app).get(`/api/v1/coach/clients/today?today=${today}`).set(as(coach.token));
    expect(day.body.data.followUps).toContainEqual(expect.objectContaining({ id: clientId, state: "today" }));
    expect(day.body.data.tookUp).toContainEqual(expect.objectContaining({ clientId, title: "A vegetable with lunch" }));
    // A woman can't call the coach's Today.
    expect((await request(app).get(`/api/v1/coach/clients/today?today=${today}`).set(her)).status).toBe(403);

    // Pre-fill: her own logs come back as averages the coach can confirm.
    for (const [i, h] of [6, 6.5, 7].entries()) {
      const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
      await prisma.sleepEntry.create({ data: { userId: clientId, date: new Date(d + "T00:00:00Z"), durationHours: h, quality: 3, bedtime: "11:00 PM", wakeTime: "6:00 AM" } });
    }
    const logs = await request(app).get(`/api/v1/coach/clients/${clientId}/logs?today=${today}`).set(as(fitness.token));
    expect(logs.body.data.prefill.sleepHours).toBe(6.5);
    expect(logs.body.data.prefill.waterLitres).toBeNull(); // food isn't a fitness coach's area
  }, 30_000);
});
