import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { recordAudit } from "@/lib/audit";
import { hashPassword } from "@/lib/password";
import { ageOn } from "@/lib/age";
import { accessTo } from "./acting";

/** Family profiles are for people aged 13 and over; someone under 18 needs the manager to confirm they are their parent or guardian. */
export const FAMILY_MINIMUM_AGE = 13;
const ADULT = 18;
/** Profiles can't sign in: an address that can never receive mail (".invalid" is reserved) and a random password nobody knows. */
const PROFILE_DOMAIN = "profiles.women360.invalid";
export const isProfileAddress = (email: string) => email.endsWith("@" + PROFILE_DOMAIN);

const todayUtc = () => new Date().toISOString().slice(0, 10);
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

async function notify(userId: string, title: string, detail: string) {
  await prisma.notification.create({ data: { userId, title, detail } });
}

function checkBirthDate(dateOfBirth: string, guardianConfirmed: boolean | undefined, today = todayUtc()) {
  const d = new Date(`${dateOfBirth}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== dateOfBirth || dateOfBirth > today || ageOn(dateOfBirth, today) > 120) {
    throw new BadRequestError("Please enter a real date of birth.");
  }
  const age = ageOn(dateOfBirth, today);
  if (age < FAMILY_MINIMUM_AGE) throw new BadRequestError(`Family profiles are for people aged ${FAMILY_MINIMUM_AGE} and over.`);
  if (age < ADULT && !guardianConfirmed) throw new BadRequestError("For someone under 18, confirm that you are their parent or legal guardian.");
  return { date: d, minor: age < ADULT };
}

export type Gender = "Woman" | "Man" | "Non-binary" | "Prefer not to say";
type LifeStageValue = "REPRODUCTIVE" | "PERIMENOPAUSE" | "MENOPAUSE" | "POSTMENOPAUSE";
export interface ProfileDetails {
  gender?: Gender;
  lifeStage?: LifeStageValue | null;
  averageCycleLength?: number | null;
  averagePeriodLength?: number | null;
  allergies?: string[];
  currentMedications?: string[];
}

/** The cycle tracker is for women: a man's profile never has it, whatever was sent. */
const tracksCycle = (gender: string | null | undefined, asked: boolean) => gender !== "Man" && asked;

/** Saves a profile's health and cycle details next to the profile, the same tables her own onboarding fills. Only what was answered is written. */
async function saveDetails(profileId: string, d: ProfileDetails, cycle: boolean) {
  const clean = (list: string[] | undefined) => (list === undefined ? undefined : [...new Set(list.map((v) => v.trim()).filter(Boolean))]);
  const allergies = clean(d.allergies);
  const currentMedications = clean(d.currentMedications);
  if (allergies !== undefined || currentMedications !== undefined) {
    await prisma.healthProfile.upsert({
      where: { userId: profileId },
      create: { userId: profileId, allergies: allergies ?? [], currentMedications: currentMedications ?? [] },
      update: { ...(allergies !== undefined ? { allergies } : {}), ...(currentMedications !== undefined ? { currentMedications } : {}) },
    });
  }
  if (cycle && (d.averageCycleLength || d.averagePeriodLength)) {
    const lengths = {
      ...(d.averageCycleLength ? { averageCycleLength: d.averageCycleLength } : {}),
      ...(d.averagePeriodLength ? { averagePeriodLength: d.averagePeriodLength } : {}),
    };
    await prisma.cycleProfile.upsert({ where: { userId: profileId }, create: { userId: profileId, ...lengths }, update: lengths });
  }
}

async function managedBy(managerId: string, profileId: string) {
  const p = await prisma.user.findFirst({ where: { id: profileId, managedById: managerId, deletedAt: null } });
  if (!p) throw new NotFoundError("We couldn't find that family profile.");
  return p;
}

/** How many invitations and requests one person can have waiting at once (it stops the form being used to probe many addresses). */
export const MAX_WAITING = 20;
/** Waiting invitations to an address nobody has signed up with are removed after this many days (the daily sweep). */
export const INVITE_DAYS = 30;

/**
 * The person who signs in with this address, if any, and only if they can take part in family access (a person: not staff, a demonstration
 * account or a family profile). Never reported back to the asker: the caller treats "no one" and "someone" alike.
 */
async function personByEmail(email: string) {
  const u = await prisma.user.findFirst({ where: { email, deletedAt: null } });
  if (!u || u.role !== "WOMAN" || u.isDemo || u.managedById || isProfileAddress(u.email)) return null;
  return u;
}

async function assertRoomToAsk(userId: string) {
  const waiting = await prisma.familyAccess.count({
    where: { OR: [{ ownerId: userId, status: "INVITED" }, { viewerId: userId, status: "REQUESTED" }] },
  });
  if (waiting >= MAX_WAITING) throw new ConflictError(`You have ${MAX_WAITING} invitations or requests waiting. Withdraw some first.`);
}

/** When someone signs up (or claims a record) with an address that was invited or asked, the waiting rows become theirs. */
export async function attachWaitingFamily(userId: string, email: string) {
  const address = email.trim().toLowerCase();
  await prisma.$transaction([
    prisma.familyAccess.updateMany({ where: { viewerId: null, inviteEmail: address, status: "INVITED", NOT: { ownerId: userId } }, data: { viewerId: userId } }),
    prisma.familyAccess.updateMany({ where: { ownerId: null, inviteEmail: address, status: "REQUESTED", NOT: { viewerId: userId } }, data: { ownerId: userId } }),
  ]);
}

export async function purgeOldFamilyInvites(now = new Date()): Promise<number> {
  const res = await prisma.familyAccess.deleteMany({
    where: { status: { in: ["INVITED", "REQUESTED"] }, OR: [{ ownerId: null }, { viewerId: null }], createdAt: { lt: new Date(now.getTime() - INVITE_DAYS * 86_400_000) } },
  });
  return res.count;
}

export const familyService = {
  /** Everyone in her family view: profiles she keeps, people who share with her, people she shares with, and requests. */
  async overview(userId: string) {
    const [managed, received, given] = await Promise.all([
      prisma.user.findMany({
        where: { managedById: userId, deletedAt: null },
        orderBy: { createdAt: "asc" },
        select: {
          id: true, name: true, relation: true, dateOfBirth: true, gender: true, lifeStage: true, cycleTracking: true, avatarInitials: true,
          healthProfile: { select: { allergies: true, currentMedications: true } },
          cycleProfile: { select: { averageCycleLength: true, averagePeriodLength: true } },
        },
      }),
      prisma.familyAccess.findMany({ where: { viewerId: userId }, include: { owner: { select: { id: true, name: true, email: true, cycleTracking: true, avatarInitials: true } } }, orderBy: { createdAt: "asc" } }),
      prisma.familyAccess.findMany({ where: { ownerId: userId }, include: { viewer: { select: { id: true, name: true, email: true, avatarInitials: true } } }, orderBy: { createdAt: "asc" } }),
    ]);
    return {
      managed: managed.map(({ healthProfile, cycleProfile, ...m }) => ({
        ...m,
        dateOfBirth: m.dateOfBirth ? m.dateOfBirth.toISOString().slice(0, 10) : null,
        allergies: healthProfile?.allergies ?? null,
        currentMedications: healthProfile?.currentMedications ?? null,
        averageCycleLength: cycleProfile?.averageCycleLength ?? null,
        averagePeriodLength: cycleProfile?.averagePeriodLength ?? null,
      })),
      sharedWithMe: received.filter((r) => r.status === "ACTIVE" && r.owner).map((r) => ({ accessId: r.id, level: r.level, person: r.owner! })),
      // Someone offered me their records: they chose to tell me, so their name is shown. I accept or decline.
      invitesToMe: received.filter((r) => r.status === "INVITED" && r.owner).map((r) => ({ accessId: r.id, level: r.level, person: { name: r.owner!.name, email: r.owner!.email } })),
      // What I asked for and am waiting on: the address I typed, never a name (shown the same whether or not it has an account).
      myRequests: received.filter((r) => r.status === "REQUESTED").map((r) => ({ accessId: r.id, email: r.inviteEmail ?? "" })),
      sharingWith: given.filter((g) => g.status === "ACTIVE" && g.viewer).map((g) => ({ accessId: g.id, level: g.level, person: g.viewer! })),
      myInvites: given.filter((g) => g.status === "INVITED").map((g) => ({ accessId: g.id, level: g.level, email: g.inviteEmail ?? "" })),
      requestsToMe: given.filter((g) => g.status === "REQUESTED" && g.viewer).map((g) => ({ accessId: g.id, person: { name: g.viewer!.name, email: g.viewer!.email } })),
    };
  },

  /** Opening someone's records: checks access, records that it happened, and says what the screens need to know. */
  async open(viewerId: string, subjectId: string) {
    const found = await accessTo(viewerId, subjectId);
    if (!found) throw new ForbiddenError("You don't have access to these records.");
    const s = await prisma.user.findUniqueOrThrow({ where: { id: subjectId }, select: { id: true, name: true, cycleTracking: true, dateOfBirth: true } });
    await recordAudit({ actorId: viewerId, actorRole: "WOMAN", action: "family.records_opened", targetType: "User", targetId: subjectId, metadata: { access: found.access } });
    return { id: s.id, name: s.name, access: found.access, cycleTracking: s.cycleTracking, minor: s.dateOfBirth ? ageOn(s.dateOfBirth.toISOString().slice(0, 10), todayUtc()) < ADULT : false };
  },

  async createProfile(
    managerId: string,
    input: { name: string; dateOfBirth: string; gender: Gender; relation?: string | null; cycleTracking: boolean; guardianConfirmed?: boolean } & ProfileDetails
  ) {
    const { date, minor } = checkBirthDate(input.dateOfBirth, input.guardianConfirmed);
    const cycle = tracksCycle(input.gender, input.cycleTracking);
    const count = await prisma.user.count({ where: { managedById: managerId, deletedAt: null } });
    if (count >= 10) throw new ConflictError("You can keep up to 10 family profiles.");
    const p = await prisma.user.create({
      data: {
        email: `${crypto.randomUUID()}@${PROFILE_DOMAIN}`,
        passwordHash: await hashPassword(crypto.randomBytes(32).toString("base64url")),
        name: input.name,
        dateOfBirth: date,
        relation: input.relation ?? null,
        gender: input.gender,
        lifeStage: cycle ? input.lifeStage ?? null : null,
        cycleTracking: cycle,
        avatarInitials: initials(input.name),
        onboarded: true,
        managedById: managerId,
        guardianConsentAt: minor ? new Date() : null,
      },
      select: { id: true, name: true },
    });
    await saveDetails(p.id, input, cycle);
    await recordAudit({ actorId: managerId, actorRole: "WOMAN", action: "family.profile_created", targetType: "User", targetId: p.id, metadata: { minor } });
    return p;
  },

  async updateProfile(
    managerId: string,
    id: string,
    input: { name?: string; dateOfBirth?: string; relation?: string | null; cycleTracking?: boolean; guardianConfirmed?: boolean } & ProfileDetails
  ) {
    const p = await managedBy(managerId, id);
    const data: Record<string, unknown> = {};
    const gender = input.gender ?? p.gender;
    const cycle = tracksCycle(gender, input.cycleTracking ?? p.cycleTracking);
    if (input.name !== undefined) Object.assign(data, { name: input.name, avatarInitials: initials(input.name) });
    if (input.relation !== undefined) data.relation = input.relation;
    if (input.gender !== undefined) data.gender = input.gender;
    if (input.cycleTracking !== undefined || input.gender !== undefined) data.cycleTracking = cycle;
    if (input.lifeStage !== undefined) data.lifeStage = cycle ? input.lifeStage : null;
    else if (!cycle) data.lifeStage = null;
    if (input.dateOfBirth !== undefined) {
      const { date, minor } = checkBirthDate(input.dateOfBirth, input.guardianConfirmed ?? Boolean(p.guardianConsentAt));
      Object.assign(data, { dateOfBirth: date, guardianConsentAt: minor ? p.guardianConsentAt ?? new Date() : null });
    }
    await prisma.user.update({ where: { id }, data });
    await saveDetails(id, input, cycle);
    return { ok: true };
  },

  /** Deletes a family profile and everything recorded in it. */
  async deleteProfile(managerId: string, id: string) {
    await managedBy(managerId, id);
    await prisma.user.delete({ where: { id } });
    await recordAudit({ actorId: managerId, actorRole: "WOMAN", action: "family.profile_deleted", targetType: "User" });
  },

  /**
   * She offers her records to an address: an invitation the other person accepts. The answer is the same whether or not the address has an
   * account, so the form can never be used to find out who uses Women360.
   */
  async share(ownerId: string, email: string, level: "MONITOR" | "MODIFY") {
    const address = email.trim().toLowerCase();
    const me = await prisma.user.findUniqueOrThrow({ where: { id: ownerId }, select: { name: true, email: true } });
    if (address === me.email) throw new BadRequestError("That's your own address.");
    const viewer = await personByEmail(address);
    const existing = await prisma.familyAccess.findFirst({ where: { ownerId, OR: [{ inviteEmail: address }, ...(viewer ? [{ viewerId: viewer.id }] : [])] } });
    if (existing?.status === "ACTIVE") {
      // Already sharing with them: this only changes the level (she can see that relationship already).
      await prisma.familyAccess.update({ where: { id: existing.id }, data: { level } });
      return { accessId: existing.id };
    }
    // They had already asked her (she sees their name in her requests): sharing answers the request.
    if (existing?.status === "REQUESTED" && existing.viewerId) return familyService.setLevel(ownerId, existing.id, level).then(() => ({ accessId: existing.id }));
    if (!existing) await assertRoomToAsk(ownerId);
    const row = existing
      ? await prisma.familyAccess.update({ where: { id: existing.id }, data: { status: "INVITED", level, inviteEmail: address } })
      : await prisma.familyAccess.create({ data: { ownerId, viewerId: viewer?.id ?? null, status: "INVITED", level, inviteEmail: address } });
    await recordAudit({ actorId: ownerId, actorRole: "WOMAN", action: "family.access_offered", targetType: "FamilyAccess", targetId: row.id, metadata: { level } });
    if (viewer && !existing) await notify(viewer.id, "Family access", `${me.name} invited you to see her records. Open Family to accept or decline.`);
    return { accessId: row.id };
  },

  /** She asks for someone's records. Same rule: the same answer whether or not the address has an account. */
  async request(viewerId: string, email: string) {
    const address = email.trim().toLowerCase();
    const me = await prisma.user.findUniqueOrThrow({ where: { id: viewerId }, select: { name: true, email: true } });
    if (address === me.email) throw new BadRequestError("That's your own address.");
    const owner = await personByEmail(address);
    const existing = await prisma.familyAccess.findFirst({ where: { viewerId, OR: [{ inviteEmail: address }, ...(owner ? [{ ownerId: owner.id }] : [])] } });
    if (existing) return { accessId: existing.id };
    await assertRoomToAsk(viewerId);
    const row = await prisma.familyAccess.create({ data: { ownerId: owner?.id ?? null, viewerId, status: "REQUESTED", inviteEmail: address } });
    if (owner) await notify(owner.id, "A family member asked to see your records", `${me.name} asked. Open Family to choose what to share, or decline.`);
    return { accessId: row.id };
  },

  /** The person invited accepts: only then can she see the records. */
  async accept(viewerId: string, accessId: string) {
    const row = await prisma.familyAccess.findUnique({ where: { id: accessId } });
    if (!row || row.viewerId !== viewerId || row.status !== "INVITED" || !row.ownerId) throw new NotFoundError();
    await prisma.familyAccess.update({ where: { id: accessId }, data: { status: "ACTIVE" } });
    await recordAudit({ actorId: viewerId, actorRole: "WOMAN", action: "family.access_accepted", targetType: "FamilyAccess", targetId: accessId });
    const me = await prisma.user.findUniqueOrThrow({ where: { id: viewerId }, select: { name: true } });
    await notify(row.ownerId, "Family access", `${me.name} accepted: they can now ${row.level === "MODIFY" ? "see and update" : "see"} your records.`);
    return { ok: true };
  },

  /** Only the owner sets the level: answering a request, or changing it later. */
  async setLevel(ownerId: string, accessId: string, level: "MONITOR" | "MODIFY") {
    const row = await prisma.familyAccess.findUnique({ where: { id: accessId } });
    // An invitation to an address with no account yet behaves exactly like one to an account, so this can't be used to probe either.
    if (!row || row.ownerId !== ownerId || (!row.viewerId && row.status !== "INVITED")) throw new NotFoundError();
    // Answering her request makes it active (she asked); an invitation she hasn't accepted stays waiting, at the new level.
    const status = row.status === "INVITED" ? "INVITED" : "ACTIVE";
    await prisma.familyAccess.update({ where: { id: accessId }, data: { status, level } });
    await recordAudit({ actorId: ownerId, actorRole: "WOMAN", action: "family.access_given", targetType: "FamilyAccess", targetId: accessId, metadata: { level } });
    if (status === "ACTIVE" && row.viewerId) {
      const owner = await prisma.user.findUniqueOrThrow({ where: { id: ownerId }, select: { name: true } });
      await notify(row.viewerId, "Family access", `${owner.name} ${row.status === "REQUESTED" ? "accepted your request" : "changed your access"}: you can ${level === "MODIFY" ? "see and update" : "see"} her records.`);
    }
    return { ok: true };
  },

  /** Ends access, from either side: the owner revokes or declines, the viewer stops looking or withdraws a request. */
  async end(userId: string, accessId: string) {
    const row = await prisma.familyAccess.findUnique({ where: { id: accessId } });
    if (!row || (row.ownerId !== userId && row.viewerId !== userId)) throw new NotFoundError();
    await prisma.familyAccess.delete({ where: { id: accessId } });
    await recordAudit({ actorId: userId, actorRole: "WOMAN", action: "family.access_ended", targetType: "FamilyAccess", metadata: { by: row.ownerId === userId ? "owner" : "viewer" } });
    return { ok: true };
  },
};
