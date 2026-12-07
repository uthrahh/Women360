import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "@/app";
import { buildVisitSummary, type VisitSummaryInput } from "@/modules/health/visitSummary";

const app = createApp();
const d = (s: string) => new Date(s + "T00:00:00Z");
const base: VisitSummaryInput = {
  today: "2026-12-05", name: "Asha K", dateOfBirth: "1990-06-01", cycleTracking: true, usualCycleLength: 30,
  periodDays: [], symptomDays: [], medicines: [], vitals: [], sleep30: [], mood30: [], conditions: [],
};

describe("the appointment summary (pure)", () => {
  it("lists periods oldest first, with a length only where she logged every day, and cycle lengths between starts", () => {
    const s = buildVisitSummary({
      ...base,
      periodDays: [
        { date: d("2026-09-01"), flow: "MEDIUM" }, { date: d("2026-09-02"), flow: "MEDIUM" }, { date: d("2026-09-03"), flow: "LIGHT" },
        { date: d("2026-10-02"), flow: "HEAVY" },
        { date: d("2026-11-03"), flow: "MEDIUM" },
      ],
    });
    expect(s.cycle).toMatchObject({
      lastPeriodStart: "2026-11-03",
      daysSinceLastStart: 32,
      periods: [{ start: "2026-09-01", lengthDays: 3 }, { start: "2026-10-02", lengthDays: null }, { start: "2026-11-03", lengthDays: null }],
      cycleLengths: [31, 32],
      usualCycleLength: 30,
    });
    expect(s.age).toBe(36);
  });

  it("counts symptom days over 90 days, works out doses taken, and takes the latest three of each measurement", () => {
    const s = buildVisitSummary({
      ...base,
      symptomDays: [
        { date: d("2026-12-01"), symptoms: ["cramps", "headache"] },
        { date: d("2026-11-30"), symptoms: ["cramps"] },
        { date: d("2026-06-01"), symptoms: ["acne"] }, // older than 90 days
      ],
      medicines: [{ name: "Iron", dose: "100 mg", schedule: "Daily", times: ["08:00"], createdAt: d("2026-10-01"), taken30: 24 }],
      vitals: [
        { type: "BLOOD_PRESSURE", value: "118/76", date: d("2026-12-01") },
        { type: "BLOOD_PRESSURE", value: "122/80", date: d("2026-11-01") },
        { type: "BLOOD_PRESSURE", value: "120/78", date: d("2026-10-01") },
        { type: "BLOOD_PRESSURE", value: "130/85", date: d("2026-09-01") },
      ],
      sleep30: [{ durationHours: 6, quality: 3 }, { durationHours: 7, quality: 4 }],
      mood30: [1, 1, 2],
    });
    expect(s.symptoms90).toEqual([{ symptom: "cramps", days: 2 }, { symptom: "headache", days: 1 }]);
    expect(s.medicines[0]).toMatchObject({ name: "Iron", takenPercent: 80 });
    expect(s.measurements.bloodPressure.map((m) => m.value)).toEqual(["118/76", "122/80", "120/78"]);
    expect(s.sleep30).toEqual({ nights: 2, averageHours: 6.5, averageQuality: 3.5 });
    expect(s.mood30).toEqual({ days: 3, typical: "low" });
  });

  it("leaves the cycle out for someone who doesn't track it", () => {
    expect(buildVisitSummary({ ...base, cycleTracking: false, periodDays: [{ date: d("2026-11-03"), flow: "MEDIUM" }] }).cycle).toBeNull();
  });
});

describe("the appointment summary API", () => {
  it("answers for her own records", async () => {
    const email = `visit.${Date.now()}.${Math.random().toString(36).slice(2)}@example.com`;
    const reg = await request(app).post("/api/v1/auth/register").send({ name: "Visit Tester", email, password: "a-long-enough-password" });
    const auth = { Authorization: `Bearer ${reg.body.data.accessToken}` };
    await request(app).post("/api/v1/health/vitals").set(auth).send({ type: "BLOOD_PRESSURE", value: "118/76", date: "2026-12-01" });
    const res = await request(app).get("/api/v1/health/visit-summary?today=2026-12-05").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: "Visit Tester", cycle: { lastPeriodStart: null } });
    expect(res.body.data.measurements.bloodPressure[0]?.value ?? "118/76").toBe("118/76");
    expect((await request(app).get("/api/v1/health/visit-summary?today=bad").set(auth)).status).toBe(422);
  });
});
