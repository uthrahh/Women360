/**
 * Shared demonstration accounts for evaluators: one woman, one coach, one
 * administrator, with synthetic data. Safe to run again: it refreshes the demo
 * woman's data each time and never touches any other account.
 *
 *   npm run seed:demo
 *
 * Runs on a local database by default. On a hosted database it only runs when
 * SEED_DEMO_ACCOUNTS=true (render.yaml sets it), so a deployment never creates
 * published logins by accident.
 *
 * These credentials are published on purpose (in the project report), so the
 * accounts are marked `isDemo`: the demo administrator is read-only and only
 * ever sees other demo accounts; none of them can delete themselves, change a
 * password or turn on two-factor.
 */
import { PrismaClient, type Prisma } from "@prisma/client";
import { hashPassword } from "../src/lib/password";
import { isLocalDatabaseUrl } from "../src/lib/security/localDatabase";

export const DEMO_ACCOUNTS = {
  woman: { email: "demo.woman@women360.demo", password: "Demo-Woman-2026!", name: "Priya Raman" },
  coach: { email: "demo.coach@women360.demo", password: "Demo-Coach-2026!", name: "Meera Iyer" },
  admin: { email: "demo.admin@women360.demo", password: "Demo-Admin-2026!", name: "Demo Administrator" },
} as const;

const prisma = new PrismaClient();

const DAY = 86_400_000;
const day = (n: number) => Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`) - n * DAY;
const date = (n: number) => new Date(day(n));
const initials = (name: string) => name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();

async function upsertStaff(kind: "coach" | "admin") {
  const a = DEMO_ACCOUNTS[kind];
  const passwordHash = await hashPassword(a.password);
  const data = {
    name: a.name,
    passwordHash,
    role: kind === "coach" ? ("COACH" as const) : ("ADMIN" as const),
    onboarded: true,
    isDemo: true,
    deletedAt: null,
    avatarInitials: initials(a.name),
    twoFactorEnabled: false,
  };
  return prisma.user.upsert({ where: { email: a.email }, create: { email: a.email, ...data }, update: data });
}

async function main() {
  if (process.env.SEED_DEMO_ACCOUNTS !== "true" && !isLocalDatabaseUrl(process.env.DATABASE_URL)) {
    console.log("Demo accounts not seeded (set SEED_DEMO_ACCOUNTS=true to create them on a hosted database).");
    return;
  }

  const coach = await upsertStaff("coach");
  await upsertStaff("admin");

  // A fresh woman each time, so repeated evaluator edits never pile up.
  await prisma.user.deleteMany({ where: { email: DEMO_ACCOUNTS.woman.email } });
  const w = DEMO_ACCOUNTS.woman;
  const woman = await prisma.user.create({
    data: {
      email: w.email,
      passwordHash: await hashPassword(w.password),
      name: w.name,
      role: "WOMAN",
      dateOfBirth: new Date("1988-04-12"),
      lifeStage: "REPRODUCTIVE",
      onboarded: true,
      isDemo: true,
      avatarInitials: initials(w.name),
    },
  });
  const userId = woman.id;

  await prisma.healthProfile.create({ data: { userId, allergies: ["Penicillin"], currentMedications: ["Vitamin D3", "Iron + folate"], conditions: [], familyHistory: "Type 2 diabetes (mother)" } });
  await prisma.emergencyContact.create({ data: { userId, name: "Arjun Raman", phone: "+91 90000 00000", relationship: "Spouse" } });
  await prisma.reproductiveHealth.create({ data: { userId, contraception: "IUD_COPPER", pregnancyStatus: "NOT_PREGNANT" } });
  await prisma.cycleProfile.create({ data: { userId, averageCycleLength: 29, averagePeriodLength: 5 } });
  await prisma.nutritionGoal.create({ data: { userId, hydrationGoalMl: 2500, proteinGoalG: 60, fibreGoalG: 25, fruitVegGoal: 5 } });
  await prisma.activityGoal.create({ data: { userId, stepsGoal: 8000, activeMinutesGoal: 45 } });

  // Cycle: periods that started 86, 57 and 28 days ago, five days each.
  const cycle: Prisma.CycleEntryCreateManyInput[] = [];
  for (const start of [86, 57, 28]) {
    for (let i = 0; i < 5; i++) {
      cycle.push({
        userId,
        date: date(start - i),
        isPeriod: true,
        flow: i === 0 || i === 4 ? "LIGHT" : i === 3 ? "MEDIUM" : "HEAVY",
        pain: i < 2 ? 2 : 1,
        energy: 2,
        mood: i < 2 ? "tired" : "calm",
        symptoms: i < 2 ? ["cramps", "bloating"] : [],
      });
    }
  }
  await prisma.cycleEntry.createMany({ data: cycle });

  const meals: [string, string, number, number, number, string][] = [
    ["08:00", "Oats with banana and almonds", 380, 12, 8, "1 bowl"],
    ["13:00", "Dal, rice and vegetables", 620, 22, 11, "1 plate"],
    ["16:30", "Roasted chana and a fruit", 210, 9, 6, "1 small bowl"],
    ["20:00", "Chapati with paneer curry", 540, 24, 7, "2 chapati"],
  ];
  const sleep: Prisma.SleepEntryCreateManyInput[] = [];
  const wellbeing: Prisma.WellbeingEntryCreateManyInput[] = [];
  const hydration: Prisma.HydrationLogCreateManyInput[] = [];
  const mealRows: Prisma.MealEntryCreateManyInput[] = [];
  const activity: Prisma.ActivityEntryCreateManyInput[] = [];
  const steps: Prisma.StepsLogCreateManyInput[] = [];
  for (let i = 13; i >= 0; i--) {
    sleep.push({ userId, date: date(i), durationHours: 6 + ((i * 7) % 5) / 2 + 0.5, quality: 2 + (i % 4), bedtime: i % 3 ? "10:45 PM" : "11:30 PM", wakeTime: "6:30 AM" });
    wellbeing.push({ userId, date: date(i), mood: 1 + (i % 4), stress: (i * 3) % 4, energy: 1 + ((i + 1) % 4) });
    hydration.push({ userId, date: date(i), amountMl: 1200 + ((i * 250) % 1000) });
    steps.push({ userId, date: date(i), steps: 4000 + ((i * 1370) % 6000) });
    if (i % 2 === 0) activity.push(
        i % 4
          ? { userId, date: date(i), type: "Walking", activityCode: "walking", durationMinutes: 20 + (i % 3) * 10, intensity: "MODERATE", distanceKm: 2 + (i % 3) }
          : { userId, date: date(i), type: "Yoga", activityCode: "yoga", durationMinutes: 20 + (i % 3) * 10, intensity: "LOW" }
      );
    if (i < 7) for (const [time, name, calories, proteinG, fibreG, servings] of meals) mealRows.push({ userId, date: date(i), time, name, calories, proteinG, fibreG, servings });
  }
  await prisma.sleepEntry.createMany({ data: sleep });
  await prisma.wellbeingEntry.createMany({ data: wellbeing });
  await prisma.hydrationLog.createMany({ data: hydration });
  await prisma.stepsLog.createMany({ data: steps });
  await prisma.activityEntry.createMany({ data: activity });
  await prisma.mealEntry.createMany({ data: mealRows });
  await prisma.fruitVegLog.create({ data: { userId, date: date(0), servings: 3 } });

  await prisma.vitalMeasurement.createMany({
    data: [
      { userId, type: "WEIGHT", value: "63.4 kg", date: date(2) },
      { userId, type: "BLOOD_PRESSURE", value: "118/76", date: date(2) },
      { userId, type: "RESTING_HR", value: "68 bpm", date: date(2) },
    ],
  });
  await prisma.medication.createMany({
    data: [
      { userId, name: "Vitamin D3", dose: "1000 IU", schedule: "Once daily, morning", times: ["08:00"], remaining: 24 },
      { userId, name: "Iron + folate", dose: "1 tablet", schedule: "Once daily, evening", times: ["20:00"], remaining: 30 },
    ],
  });
  await prisma.appointment.createMany({
    data: [
      { userId, title: "Annual health check-up", provider: "Dr. Anitha Rao", date: date(-9), time: "10:30 AM", location: "City Care Clinic", kind: "CHECKUP" },
      { userId, title: "Wellness coaching call", provider: "Meera Iyer", date: date(-3), time: "5:00 PM", location: "Video call", kind: "COACH" },
    ],
  });

  await prisma.goal.createMany({
    data: [
      { userId, title: "Lose weight", kind: "REACH", category: "BODY", unit: "kg", currentValue: 63.4, startValue: 65, targetValue: 60 },
      { userId, title: "Read 12 books", kind: "TOTAL", category: "LEARNING", unit: "books", currentValue: 4, targetValue: 12 },
      { userId, title: "Book my annual health check-up", kind: "ONE_OFF", category: "PREVENTIVE", completed: true },
    ],
  });
  const walk = await prisma.habit.create({ data: { userId, title: "Walk 10,000 steps", target: 10000, unit: "steps", activityCode: "walking", reminder: "7:00 AM" } });
  const vitamin = await prisma.habit.create({ data: { userId, title: "Take my vitamin" } });
  await prisma.habit.create({ data: { userId, title: "Strength session", daysPerWeek: 3, activityCode: "strength-training" } });
  await prisma.habit.create({ data: { userId, title: "Stretch before bed", target: 10, unit: "min", activityCode: "stretching", reminder: "9:30 PM" } });
  for (let i = 1; i <= 5; i++) {
    await prisma.habitLog.create({ data: { habitId: walk.id, date: date(i), amount: 10000 } });
    await prisma.habitLog.create({ data: { habitId: vitamin.id, date: date(i) } });
  }

  await prisma.screeningRecord.createMany({
    data: [
      { userId, screeningId: "blood-pressure", doneOn: date(120) },
      { userId, screeningId: "blood-sugar", doneOn: date(400) },
      { userId, screeningId: "breast-exam", doneOn: date(300) },
    ],
  });

  // The woman has shared her information with the demo coach, who has left a note.
  await prisma.coachAssignment.create({ data: { womanId: userId, coachId: coach.id, active: true } });
  await prisma.coachNote.createMany({
    data: [
      { coachId: coach.id, womanId: userId, note: "Sleep has been a little short on weeknights. Try a fixed wind-down time this week and see how the mornings feel.", visibleToWoman: true },
      { coachId: coach.id, womanId: userId, note: "Private: follow up on the iron supplement at the next call.", visibleToWoman: false },
    ],
  });
  await prisma.notification.createMany({
    data: [
      { userId, title: "A health check-up is coming up", detail: "Annual health check-up in 9 days." },
      { userId, title: "Your coach left a note", detail: "Meera Iyer shared a note with you." },
    ],
  });
  await prisma.feedback.create({ data: { userId, rating: 5, message: "The one-tap logging saves me a lot of time." } });

  // A few plain explainers about the app itself, only when the library is empty.
  if ((await prisma.learnArticle.count()) === 0) {
    const now = new Date();
    await prisma.learnArticle.createMany({
      data: [
        { title: "Getting started with Women360", category: "About the app", readMins: 2, dek: "What to log first, and how little time it takes.", body: "Start with whatever matters most to you today: your cycle, a meal, how you slept. Most things take one tap, and anything you have logged before can be repeated without retyping it.", publishedAt: now },
        { title: "Why your next period is shown as a range", category: "About the app", readMins: 3, dek: "Predictions come from your own cycles, not a fixed 28-day rule.", body: "Women360 looks at the spread of your recent cycle lengths and shows a range with a confidence level. With few logged cycles, or very uneven ones, it says so instead of pretending to be exact. It is not a birth control method.", publishedAt: now },
        { title: "What the preventive-care schedule is based on", category: "About the app", readMins: 3, dek: "Where the check-up suggestions come from, and their limits.", body: "The schedule follows India's national screening programme and WHO guidance, and each item names its source. It is a general guide that has not yet been reviewed by a clinician, so please confirm it with your doctor.", publishedAt: now },
      ],
    });
  }

  await seedProgramme(woman.id, coach.id);
  await seedClients(woman.id, coach.id);

  console.log("Demo accounts ready:", Object.values(DEMO_ACCOUNTS).map((a) => a.email).join(", "));
}

/**
 * A sample guided programme for the demonstration accounts only (demoOnly: never offered to anyone else), with the demo woman
 * four days in: three tasks from sample templates, a few days reported and one request for help waiting for the demo coach.
 * The sample templates are marked as not reviewed, because they are example text.
 */
async function seedProgramme(womanId: string, coachId: string) {
  let programme = await prisma.programme.findFirst({ where: { demoOnly: true } });
  programme ??= await prisma.programme.create({
    data: { name: "30-day guided start (sample)", summary: "Three small daily habits, with a coach who reads what you report and adjusts the plan with you.", durationDays: 30, status: "PUBLISHED", demoOnly: true },
  });
  const reviewer = "Sample text for the demonstration: not clinically reviewed";
  const samples = [
    { title: "A glass of water when you wake up", category: "HYDRATION" as const, kind: "CHECK" as const, unit: null, instructions: "Keep a glass by your bed and drink it before your morning tea or coffee." },
    { title: "A short walk", category: "ACTIVITY" as const, kind: "AMOUNT" as const, unit: "minutes", instructions: "Walk at a pace where you can still talk, after a meal if that suits you.", safetyNotes: "Stop and rest if you feel pain, dizziness or breathlessness." },
    { title: "One thing that went well", category: "WELLBEING" as const, kind: "REFLECTION" as const, unit: null, instructions: "Before bed, write one sentence about something that went well today, however small." },
  ];
  const templates = [];
  for (const t of samples) {
    templates.push(
      (await prisma.taskTemplate.findFirst({ where: { demoOnly: true, title: t.title } })) ??
        (await prisma.taskTemplate.create({ data: { ...t, status: "APPROVED", reviewedBy: reviewer, reviewedAt: new Date(), demoOnly: true } }))
    );
  }

  const start = date(3); // today is day 4
  const enrolment = await prisma.enrolment.create({
    data: { programmeId: programme.id, userId: womanId, coachId, status: "ACTIVE", consentAt: date(5), startDate: start, planVersion: 1 },
  });
  await prisma.assessment.create({
    data: {
      enrolmentId: enrolment.id, kind: "BASELINE", schemaVersion: 1, submittedAt: date(5),
      answers: { focus: ["move_more", "stress_less"], activeDays: 1, sleepHours: "6to7", homeMeals: "most", water: 4, energy: 3, stress: 4, timePerDay: "20", readiness: 4, forCoach: "Mornings are busy with school runs." },
    },
  });
  const tasks = [];
  for (const [i, t] of templates.entries()) {
    tasks.push(
      await prisma.programmeTask.create({
        data: {
          enrolmentId: enrolment.id, templateId: t.id, title: t.title, category: t.category, kind: t.kind, unit: t.unit, target: t.kind === "AMOUNT" ? 10 : null,
          instructions: t.instructions, safetyNotes: t.safetyNotes, frequency: i === 2 ? "WEEKDAYS" : "DAILY", weekdays: i === 2 ? [1, 3, 5] : [], startDay: 1, endDay: 30,
          published: true, createdById: coachId,
        },
      })
    );
  }
  await prisma.planVersion.create({
    data: { enrolmentId: enrolment.id, version: 1, reason: "Your first plan: three small things to start with.", createdById: coachId, snapshot: tasks.map((t) => ({ title: t.title, frequency: t.frequency })) as Prisma.InputJsonValue },
  });
  const [water, walk] = tasks;
  const report = (taskId: string, n: number, type: "DONE" | "SKIPPED" | "NEED_HELP", extra: { value?: number; note?: string } = {}) =>
    prisma.taskEvent.create({ data: { taskId, date: date(n), type, value: extra.value ?? null, note: extra.note ?? null, actorId: womanId, actorRole: "WOMAN", createdAt: new Date(day(n) + 9 * 3_600_000) } });
  await report(water.id, 3, "DONE");
  await report(water.id, 2, "DONE");
  await report(water.id, 1, "SKIPPED", { note: "Early start, forgot" });
  await report(walk.id, 3, "DONE", { value: 10 });
  await report(walk.id, 2, "DONE", { value: 15 });
  await report(walk.id, 1, "NEED_HELP", { note: "It rained and I had no time after work. Is there something I can do indoors?" });
}

/**
 * Two demonstration clients of the demo coach: one the coach added during a consultation (assessment, measurements, a consultation
 * with a follow-up), and the demo woman herself, who uses the app, so the coach can see her logs. Only demonstration accounts.
 */
async function seedClients(womanId: string, coachId: string) {
  const email = "demo.client.lakshmi@clients.women360.invalid";
  await prisma.user.deleteMany({ where: { email } });
  const lakshmi = await prisma.user.create({
    data: {
      email, name: "Lakshmi Sundar", passwordHash: await hashPassword(`unused-${Date.now()}-${Math.random()}`), dateOfBirth: new Date("1988-04-12"),
      avatarInitials: "LS", onboarded: true, addedByCoach: true, isDemo: true, cycleTracking: true,
      clientProfile: { create: { gender: "Woman", phone: "+91 98400 00000", occupation: "Bank officer", maritalStatus: "Married", consentAt: date(20), consentById: coachId } },
      clientCoaches: { create: { coachId, addedById: coachId } },
      clientIntake: {
        create: {
          schemaVersion: 1, updatedById: coachId,
          lifestyle: { activityLevel: "Lightly active", exerciseExperience: "Beginner", occupationType: "Desk-based", sleepHours: 6, sleepQuality: "Fair", waterLitres: 1.5, stressLevel: "Moderate" },
          medical: { mainGoal: "More energy through the afternoon", familyHistory: "Mother: type 2 diabetes", foodAllergies: "None known" },
          menstrual: { menarcheAge: 13, cycleLength: 33, periodLength: 5, flow: "Moderate", cramps: "Yes", crampSeverity: "Mild", regularity: "Irregular", pcos: "Not sure" },
          dietary: {
            foodPreference: "Vegetarian", mealsPerDay: 3, eatingOut: "1-2 times a week", breakfast: "Sometimes", teaCoffee: "3 cups of tea", alcohol: "Never", tobacco: "Never",
            recall24h: [{ time: "9 am", food: "Tea, 2 biscuits" }, { time: "1:30 pm", food: "Rice, sambar, beans poriyal" }, { time: "5 pm", food: "Tea, murukku" }, { time: "9 pm", food: "2 chapatis, dal" }],
          },
        },
      },
      clientMeasurements: {
        create: [
          { date: date(20), heightCm: 158, weightKg: 66, waistCm: 86, hipCm: 102, recordedById: coachId },
          { date: date(6), weightKg: 65.2, waistCm: 85, hipCm: 101, recordedById: coachId },
        ],
      },
      consultationsAbout: {
        create: [
          { coachId, area: "GENERAL", date: date(20), planGiven: "Breakfast every day with a protein (curd, egg-free besan chilla, sprouts). One glass of water before each tea.", nextFollowUp: date(6), notes: "Keen; works long hours." },
          { coachId, area: "GENERAL", date: date(6), targetWeightKg: 62, planGiven: "Keep breakfast; swap the 5 pm snack for fruit or roasted chana three days a week.", nextFollowUp: date(-1), notes: "Breakfast on most days now." },
        ],
      },
    },
  });
  await prisma.clientCoach.upsert({ where: { clientId_coachId: { clientId: womanId, coachId } }, create: { clientId: womanId, coachId, addedById: coachId }, update: {} });

  // Lakshmi was offered two habits at her last visit (she doesn't use the app yet, so they wait for her).
  await prisma.coachSuggestion.createMany({
    data: [
      { clientId: lakshmi.id, coachId, area: "GENERAL", title: "Breakfast with a protein", daysPerWeek: 7, createdAt: date(6) },
      { clientId: lakshmi.id, coachId, area: "GENERAL", title: "Fruit or roasted chana at 5 pm", daysPerWeek: 3, createdAt: date(6) },
    ],
  });

  // Priya uses the app: a consultation with a follow-up due today, one suggested habit she took up 10 days ago and has ticked on most
  // days, and one still waiting for her answer. Her coach's Today screen and her Health advisor both show them.
  await prisma.consultation.create({
    data: { clientId: womanId, coachId, area: "GENERAL", date: date(10), planGiven: "An evening walk after dinner, and lights out by 11 on work nights.", nextFollowUp: date(0), notes: "Sleep is the lever this month." },
  });
  const eveningWalk = await prisma.habit.create({ data: { userId: womanId, title: "A 20-minute walk after dinner", daysPerWeek: 5, target: 20, unit: "min", createdAt: date(10) } });
  for (const n of [9, 8, 6, 5, 4, 2, 1]) await prisma.habitLog.create({ data: { habitId: eveningWalk.id, date: date(n), amount: 20 } });
  await prisma.coachSuggestion.create({
    data: { clientId: womanId, coachId, area: "GENERAL", title: eveningWalk.title, daysPerWeek: 5, target: 20, unit: "min", status: "ACCEPTED", habitId: eveningWalk.id, createdAt: date(10), respondedAt: date(10) },
  });
  await prisma.coachSuggestion.create({ data: { clientId: womanId, coachId, area: "GENERAL", title: "Lights out by 11 on work nights", daysPerWeek: 5, createdAt: date(10) } });
}

main()
  .catch((err) => {
    console.error("Demo seed failed:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
