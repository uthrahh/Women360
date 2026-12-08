import { prisma } from "@/lib/prisma";
import { assertAdultBirthDate } from "@/lib/age";
import { publicUser } from "@/lib/publicUser";
import type { ContraceptionMethod, LifeStage, PregnancyStatus, SeniorEssentialKey } from "@prisma/client";

const DEFAULT_ESSENTIALS: { key: SeniorEssentialKey; enabled: boolean }[] = [
  { key: "HEALTH", enabled: true },
  { key: "MEDICINES", enabled: true },
  { key: "APPOINTMENTS", enabled: true },
  { key: "ACTIVITY", enabled: true },
  { key: "SLEEP", enabled: true },
  { key: "NUTRITION", enabled: false },
  { key: "MESSAGES", enabled: true },
  { key: "CYCLE", enabled: false },
  { key: "EMERGENCY", enabled: true },
];

export const usersService = {
  /**
   * Everything the app holds about this person, as plain JSON they can keep.
   * Built from an explicit list of their own tables, so credentials (password
   * hash, two-factor secrets, backup codes, refresh tokens) are never in it.
   */
  async exportData(userId: string) {
    const u = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        healthProfile: true,
        emergencyContact: true,
        reproductiveHealth: true,
        seniorEssentials: true,
        nutritionGoal: true,
        activityGoal: true,
        nutrientTargets: true,
        activityTargets: true,
        // Guided programmes she joined: her answers, her plan and every task report, plan version and coach review.
        familyAccessGiven: { select: { viewerId: true, inviteEmail: true, status: true, level: true, createdAt: true } },
        familyAccessReceived: { select: { ownerId: true, inviteEmail: true, status: true, level: true, createdAt: true } },
        managedProfiles: { select: { id: true, name: true, relation: true, dateOfBirth: true, gender: true, createdAt: true } },
        advisorDismissals: { select: { key: true, createdAt: true } },
        // What her coaches recorded: her details, assessment, measurements and every consultation, including their notes.
        clientProfile: true,
        clientIntake: true,
        clientMeasurements: true,
        consultationsAbout: true,
        clientCoaches: { select: { coachId: true, createdAt: true } },
        suggestionsReceived: { select: { title: true, daysPerWeek: true, target: true, unit: true, area: true, status: true, createdAt: true, respondedAt: true } },
        enrolments: { include: { programme: { select: { name: true, durationDays: true } }, assessments: true, tasks: { include: { events: true } }, planVersions: true, reviews: true } },
        cycleProfile: true,
        cycleEntries: true,
        mealEntries: true,
        hydrationLogs: true,
        fruitVegLogs: true,
        activityEntries: true,
        stepsLogs: true,
        activityQuickLogs: true,
        activityPlans: true,
        conditions: true,
        signalStates: true,
        sleepEntries: true,
        wellbeingEntries: true,
        goals: true,
        habits: { include: { logs: true } },
        screeningRecords: true,
        appointments: true,
        medications: true,
        medicationLogs: true,
        vitals: true,
        reports: true,
        notifications: true,
        receivedMessages: true,
        feedback: true,
        pushSubscriptions: { select: { createdAt: true, timezone: true, endpoint: true } },
        bodyLogs: true,
        chatTurns: { select: { createdAt: true } },
      },
    });
    return {
      exportedAt: new Date().toISOString(),
      format: "women360-export-v1",
      // A family profile also has the gender it was set up with (a person's own account never asks it).
      account: { ...publicUser(u), gender: u.gender },
      healthProfile: u.healthProfile,
      emergencyContact: u.emergencyContact,
      reproductiveHealth: u.reproductiveHealth,
      seniorEssentials: u.seniorEssentials,
      nutritionGoal: u.nutritionGoal,
      activityGoal: u.activityGoal,
      nutrientTargets: u.nutrientTargets,
      activityTargets: u.activityTargets,
      programmes: u.enrolments,
      // Who you share with and who shares with you (ids only), the family profiles you keep (each has its own download under Family),
      // and the advisor ideas you said no to.
      family: { sharingWith: u.familyAccessGiven, sharedWithYou: u.familyAccessReceived, profilesYouKeep: u.managedProfiles },
      advisorDismissals: u.advisorDismissals,
      coaching: { coaches: u.clientCoaches, details: u.clientProfile, assessment: u.clientIntake, measurements: u.clientMeasurements, consultations: u.consultationsAbout, suggestedHabits: u.suggestionsReceived },
      cycleProfile: u.cycleProfile,
      cycleEntries: u.cycleEntries,
      mealEntries: u.mealEntries,
      hydrationLogs: u.hydrationLogs,
      fruitVegLogs: u.fruitVegLogs,
      activityEntries: u.activityEntries,
      stepsLogs: u.stepsLogs,
      activityQuickLogs: u.activityQuickLogs,
      activityPlans: u.activityPlans,
      conditions: u.conditions,
      healthSignals: u.signalStates,
      sleepEntries: u.sleepEntries,
      wellbeingEntries: u.wellbeingEntries,
      goals: u.goals,
      habits: u.habits,
      screeningRecords: u.screeningRecords,
      appointments: u.appointments,
      medications: u.medications,
      medicationLogs: u.medicationLogs,
      vitals: u.vitals,
      reports: u.reports,
      notifications: u.notifications,
      messages: u.receivedMessages,
      feedback: u.feedback,
      // Devices she allowed closed-app reminders on. Only the push service's name is listed: the full address and keys are secrets.
      bodyLogs: u.bodyLogs,
      // The AI chat: whether she agreed to share her summary, and when she asked (never what: no chat text is kept).
      aiChat: { sharingAgreedAt: u.chatShareConsentAt, recentQuestions: u.chatTurns.map((t) => t.createdAt) },
      reminderDevices: u.pushSubscriptions.map((d) => ({ since: d.createdAt, timezone: d.timezone, service: new URL(d.endpoint).hostname })),
    };
  },

  async getReproductiveHealth(userId: string) {
    return prisma.reproductiveHealth.findUnique({ where: { userId } });
  },

  // Only the fields that are sent are changed; a null clears one. A due date means
  // nothing unless she is pregnant, so it is dropped otherwise.
  async saveReproductiveHealth(
    userId: string,
    input: {
      contraception?: ContraceptionMethod | null;
      pregnancyStatus?: PregnancyStatus | null;
      expectedDueDate?: string | null;
      notes?: string | null;
    }
  ) {
    const existing = await prisma.reproductiveHealth.findUnique({ where: { userId } });
    const status = input.pregnancyStatus === undefined ? existing?.pregnancyStatus ?? null : input.pregnancyStatus;
    const due =
      status !== "PREGNANT"
        ? null
        : input.expectedDueDate === undefined
          ? existing?.expectedDueDate ?? null
          : input.expectedDueDate
            ? new Date(input.expectedDueDate)
            : null;
    const data = {
      contraception: input.contraception === undefined ? existing?.contraception ?? null : input.contraception,
      pregnancyStatus: status,
      expectedDueDate: due,
      notes: input.notes === undefined ? existing?.notes ?? null : input.notes,
    };
    return prisma.reproductiveHealth.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  },

  async updateProfile(
    userId: string,
    input: { name?: string; dateOfBirth?: string; lifeStage?: LifeStage; cycleTracking?: boolean; gameMode?: boolean }
  ) {
    if (input.dateOfBirth) assertAdultBirthDate(input.dateOfBirth);
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        name: input.name,
        dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : undefined,
        lifeStage: input.lifeStage,
        cycleTracking: input.cycleTracking,
        gameMode: input.gameMode,
      },
    });
    return publicUser(user);
  },

  async getEmergencyContact(userId: string) {
    return prisma.emergencyContact.findUnique({ where: { userId } });
  },

  async upsertEmergencyContact(
    userId: string,
    input: { name: string; phone: string; relationship?: string }
  ) {
    return prisma.emergencyContact.upsert({
      where: { userId },
      create: { userId, ...input },
      update: input,
    });
  },

  async listSeniorEssentials(userId: string) {
    const existing = await prisma.seniorEssentialPreference.findMany({ where: { userId } });
    if (existing.length > 0) return existing;

    // Lazily seed sensible defaults on first access rather than at
    // registration time, so the default set can change without a migration
    // that touches every existing user.
    await prisma.seniorEssentialPreference.createMany({
      data: DEFAULT_ESSENTIALS.map((e) => ({ userId, ...e })),
    });
    return prisma.seniorEssentialPreference.findMany({ where: { userId } });
  },

  async toggleSeniorEssential(userId: string, key: SeniorEssentialKey, enabled: boolean) {
    return prisma.seniorEssentialPreference.upsert({
      where: { userId_key: { userId, key } },
      create: { userId, key, enabled },
      update: { enabled },
    });
  },

  async getHealthProfile(userId: string) {
    return prisma.healthProfile.findUnique({ where: { userId } });
  },

  async upsertHealthProfile(
    userId: string,
    input: { allergies?: string[]; currentMedications?: string[]; conditions?: string[]; familyHistory?: string; notes?: string }
  ) {
    return prisma.healthProfile.upsert({
      where: { userId },
      create: { userId, ...input },
      update: input,
    });
  },
};
