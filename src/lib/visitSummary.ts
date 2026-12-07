/**
 * "For my appointment", as plain text: what she copies into a message to her doctor and what the PDF prints. Only her own records, as
 * dates and counts; nothing here interprets them. Her questions come last, in her words.
 */

export interface VisitSummary {
  generatedOn: string;
  name: string;
  age: number | null;
  cycle: null | {
    lastPeriodStart: string | null;
    daysSinceLastStart: number | null;
    periods: { start: string; lengthDays: number | null }[];
    cycleLengths: number[];
    usualCycleLength: number | null;
  };
  symptoms90: { symptom: string; days: number }[];
  medicines: { name: string; dose: string; schedule: string; takenPercent: number | null }[];
  measurements: { bloodPressure: { date: string; value: string }[]; weight: { date: string; value: string }[]; restingHeartRate: { date: string; value: string }[] };
  sleep30: { nights: number; averageHours: number; averageQuality: number } | null;
  mood30: { days: number; typical: string } | null;
  conditions: string[];
}

const day = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const words = (s: string) => s.replace(/[_-]+/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
const CONDITION: Record<string, string> = { PCOS: "PCOS", ENDOMETRIOSIS: "Endometriosis", THYROID: "A thyroid condition", PMDD: "PMDD", PERIMENOPAUSE: "Perimenopause", ANAEMIA: "Anaemia" };

/** The summary as sections of lines (a heading and its lines); empty sections are left out. */
export function visitSections(s: VisitSummary, questions: string): { heading: string; lines: string[] }[] {
  const out: { heading: string; lines: string[] }[] = [];
  const add = (heading: string, lines: string[]) => lines.length && out.push({ heading, lines });

  if (s.cycle) {
    const c = s.cycle;
    add("Periods", [
      ...(c.lastPeriodStart ? [`Last period started ${day(c.lastPeriodStart)} (${c.daysSinceLastStart} days ago).`] : ["No period logged in the last year."]),
      ...(c.periods.length > 1 ? [`Logged starts: ${c.periods.map((p) => `${day(p.start)}${p.lengthDays ? ` (${p.lengthDays} days)` : ""}`).join("; ")}.`] : []),
      ...(c.cycleLengths.length ? [`Days between starts: ${c.cycleLengths.join(", ")}.`] : []),
      ...(c.usualCycleLength ? [`Usual cycle length she set: ${c.usualCycleLength} days.`] : []),
    ]);
  }
  add("Symptoms logged, last 90 days", s.symptoms90.map((x) => `${words(x.symptom)}: ${x.days} ${x.days === 1 ? "day" : "days"}`));
  add(
    "Medicines",
    s.medicines.map((m) => `${m.name}, ${m.dose}, ${m.schedule}${m.takenPercent !== null ? ` (recorded as taken for ${m.takenPercent}% of doses in the last 30 days)` : ""}`)
  );
  const meas = s.measurements;
  add("Measurements", [
    ...meas.bloodPressure.map((m) => `Blood pressure ${m.value} on ${day(m.date)}`),
    ...meas.weight.map((m) => `Weight ${m.value} on ${day(m.date)}`),
    ...meas.restingHeartRate.map((m) => `Resting heart rate ${m.value} on ${day(m.date)}`),
  ]);
  add("Last 30 days", [
    ...(s.sleep30 ? [`Sleep: ${s.sleep30.averageHours} hours a night on average over ${s.sleep30.nights} logged nights, rated ${s.sleep30.averageQuality} of 5.`] : []),
    ...(s.mood30 ? [`Mood: most often "${s.mood30.typical}" over ${s.mood30.days} logged days.`] : []),
  ]);
  add("Conditions she has told the app about", s.conditions.map((c) => CONDITION[c] ?? words(c)));
  add("My questions", questions.split("\n").map((q) => q.trim()).filter(Boolean));
  return out;
}

export function visitText(s: VisitSummary, questions: string): string {
  const head = `${s.name}${s.age !== null ? `, ${s.age}` : ""}: from my own Women360 records, ${day(s.generatedOn)}`;
  return [head, ...visitSections(s, questions).map((sec) => `\n${sec.heading}\n${sec.lines.map((l) => `- ${l}`).join("\n")}`)].join("\n") +
    "\n\nThese are my own logs, not a medical record.";
}
