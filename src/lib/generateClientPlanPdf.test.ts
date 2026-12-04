import { describe, expect, it } from "vitest";
import { generateClientPlanPdf } from "./generateClientPlanPdf";
import type { ClientRecord } from "@/types/clients";

const record: ClientRecord = {
  id: "c1",
  basic: { name: "Lakshmi Sundar", dateOfBirth: "1988-04-12", age: 38, gender: "Woman", email: null, phone: null, address: null, occupation: null, maritalStatus: null, tracksCycle: true },
  mySpecialities: ["NUTRITION"],
  sections: ["measurements", "dietary"],
  measurements: [{ id: "m1", date: "2026-11-20", heightCm: 158, weightKg: 65.2, waistCm: 85, hipCm: 101, chestCm: null, armCm: null, thighCm: null, bmi: 26.1, waistHipRatio: 0.84 }],
  intake: {},
  consultations: [
    { id: "k1", area: "NUTRITION", date: "2026-11-20", targetWeightKg: 62, targetDate: null, planGiven: "Breakfast with a protein every day.", nextFollowUp: "2026-12-04", notes: "PRIVATE-NOTE-TEXT", coach: { name: "Meera" }, mine: true },
  ],
  coaches: [],
  suggestions: [
    { id: "s1", title: "Fruit at 5 pm", daysPerWeek: 3, target: null, unit: null, area: "NUTRITION", status: "OFFERED", suggestedOn: "2026-11-20", coach: "Meera", mine: true, stillHasHabit: null, progress: null },
    { id: "s2", title: "SKIPPED-HABIT", daysPerWeek: 7, target: null, unit: null, area: "NUTRITION", status: "DECLINED", suggestedOn: "2026-11-20", coach: "Meera", mine: true, stillHasHabit: null, progress: null },
  ],
  app: { usesApp: false, inviteActiveUntil: null, canInvite: false },
};

describe("the printable plan", () => {
  // Uncompressed PDF text, so what is printed can be read back.
  const text = generateClientPlanPdf(record, "Meera Iyer", "2026-12-05").output();

  it("carries the plan, target, habits, measurements and next follow-up", () => {
    for (const s of ["Your plan, Lakshmi", "Breakfast with a protein every day.", "Target: 62 kg", "Fruit at 5 pm", "3 days a week", "65.2", "26.1", "Next follow-up"]) {
      expect(text, s).toContain(s);
    }
  });

  it("never prints the coach's private notes or a habit she declined, and says it isn't medical advice", () => {
    expect(text).not.toContain("PRIVATE-NOTE-TEXT");
    expect(text).not.toContain("SKIPPED-HABIT");
    expect(text).toContain("not medical advice");
  });
});
