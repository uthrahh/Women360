import { describe, expect, it } from "vitest";
import { visitSections, visitText, type VisitSummary } from "./visitSummary";

const s: VisitSummary = {
  generatedOn: "2026-12-05",
  name: "Asha K",
  age: 36,
  cycle: { lastPeriodStart: "2026-11-03", daysSinceLastStart: 32, periods: [{ start: "2026-10-02", lengthDays: null }, { start: "2026-11-03", lengthDays: 5 }], cycleLengths: [32], usualCycleLength: 30 },
  symptoms90: [{ symptom: "lower_back_pain", days: 4 }],
  medicines: [{ name: "Iron", dose: "100 mg", schedule: "Daily", takenPercent: 80 }],
  measurements: { bloodPressure: [{ date: "2026-12-01", value: "118/76" }], weight: [], restingHeartRate: [] },
  sleep30: null,
  mood30: { days: 12, typical: "okay" },
  conditions: ["PCOS"],
};

describe("the appointment summary text", () => {
  it("has her periods, symptoms, medicines, measurements, mood, conditions and her own questions, and nothing empty", () => {
    const text = visitText(s, "Why are my periods later?\n\nIs my iron dose right?");
    for (const part of ["Asha K, 36", "32 days ago", "Days between starts: 32.", "Lower back pain: 4 days", "Iron, 100 mg, Daily", "80%", "Blood pressure 118/76", 'most often "okay"', "PCOS", "- Why are my periods later?", "- Is my iron dose right?", "not a medical record"]) {
      expect(text, part).toContain(part);
    }
    // Sleep wasn't logged, so the line isn't there; no blank question line either.
    expect(text).not.toContain("Sleep:");
    expect(visitSections(s, "").map((x) => x.heading)).not.toContain("My questions");
  });

  it("says plainly when no period was logged, and leaves the cycle out entirely when it isn't tracked", () => {
    expect(visitText({ ...s, cycle: { ...s.cycle!, lastPeriodStart: null, daysSinceLastStart: null, periods: [], cycleLengths: [] } }, "")).toContain("No period logged in the last year.");
    expect(visitText({ ...s, cycle: null }, "")).not.toContain("Periods");
  });
});
