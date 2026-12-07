import { attachWaitingFamily } from "@/modules/family/family.service";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword } from "@/lib/password";
import { sendEmail } from "@/lib/mailer";
import { passwordResetEmail, verifyEmailEmail } from "@/lib/emailTemplates";
import { assertPasswordAcceptable } from "@/lib/passwordPolicy";
import { hashToken } from "@/lib/jwt";
import { BadRequestError, ConflictError, ForbiddenError, TooManyRequestsError, UnauthorizedError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { publicUser } from "@/lib/publicUser";
import {
  ACCOUNT_FAILURE_LIMIT,
  IP_FAILURE_LIMIT,
  accountKey,
  assertNotLocked,
  clearFailures,
  ipKey,
  recordFailure,
} from "@/lib/security/throttle";
import { recordSecurityEvent } from "@/lib/security/events";
import { issueSession, revokeEverySession } from "./session";
import { TwoFactorUnavailableError, twoFactorService } from "./twoFactor.service";
import { env } from "@/config/env";
import { assertAdultBirthDate, isAdult } from "@/lib/age";

function initialsFrom(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

// A real argon2 hash to verify against when the email doesn't exist, so
// "no such account" costs the same time as "wrong password" and response
// timing can't be used to find out who is registered.
let dummyHash: Promise<string> | undefined;
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(crypto.randomBytes(16).toString("hex"));
  return dummyHash;
}

// The phone app's throwaway account has no real inbox.
function isDeviceAddress(email: string) {
  return email.endsWith("@women360.local");
}

const VERIFY_LINK_HOURS = 48;

async function sendVerificationLink(userId: string, email: string) {
  if (isDeviceAddress(email)) return;
  const token = crypto.randomBytes(32).toString("hex");
  const now = new Date();
  await prisma.$transaction([
    // A new link replaces any earlier one.
    prisma.emailVerificationToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } }),
    prisma.emailVerificationToken.create({ data: { userId, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + VERIFY_LINK_HOURS * 3_600_000) } }),
  ]);
  await sendEmail(verifyEmailEmail(email, token));
}

export const authService = {
  async register(input: { name: string; email: string; password: string; dateOfBirth?: string; website?: string }, ip?: string) {
    // Honeypot: a field real people never see or fill in. Anything that does
    // is a script. Same generic error as any other failure.
    if (input.website) {
      await recordSecurityEvent({ type: "bot_blocked", ip, detail: { where: "register" } });
      throw new BadRequestError("We couldn't create that account. Please try again.");
    }

    // Age gate: a date of birth, when given (the web sign-up always gives one), must be an adult's. The phone's
    // device-only account is created before any question is asked, so it meets the gate at onboarding instead.
    if (input.dateOfBirth) assertAdultBirthDate(input.dateOfBirth);
    assertPasswordAcceptable(input.password, { email: input.email, name: input.name });

    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw new ConflictError("An account with that email already exists.");

    const passwordHash = await hashPassword(input.password);
    const user = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash,
        avatarInitials: initialsFrom(input.name),
        dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : undefined,
      },
    });

    // Family invitations or requests that were waiting for this address become hers.
    await attachWaitingFamily(user.id, user.email);

    // Ask her to confirm the address. Not awaited, and a mail failure never fails the sign-up.
    void sendVerificationLink(user.id, user.email).catch((err) => logger.warn({ err }, "Could not send the confirmation email"));

    const session = await issueSession(user.id, user.role);
    return { user: publicUser(user), ...session };
  },

  /** Sends a fresh confirmation link (the older ones stop working). Nothing happens for a confirmed, demo or device-only account. */
  async resendVerification(userId: string) {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.emailVerifiedAt || user.isDemo || isDeviceAddress(user.email)) return { sent: false, alreadyVerified: Boolean(user.emailVerifiedAt) };
    await sendVerificationLink(user.id, user.email);
    return { sent: true, alreadyVerified: false };
  },

  /** Opens a confirmation link. Works signed in or not, since the link may be opened on another device. */
  async verifyEmail(token: string) {
    const record = await prisma.emailVerificationToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestError("That confirmation link is invalid or has expired. Sign in and ask for a new one.");
    }
    const now = new Date();
    await prisma.$transaction([
      prisma.emailVerificationToken.update({ where: { id: record.id }, data: { usedAt: now } }),
      // Any other links still out there stop working once one has been used.
      prisma.emailVerificationToken.updateMany({ where: { userId: record.userId, usedAt: null }, data: { usedAt: now } }),
      prisma.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: now } }),
    ]);
    await recordSecurityEvent({ type: "email_verified", userId: record.userId });
    return { verified: true };
  },

  async login(email: string, password: string, ip = "unknown") {
    const keys = [accountKey(email), ipKey(ip)];
    try {
      await assertNotLocked(keys);
    } catch (err) {
      if (err instanceof TooManyRequestsError) await recordSecurityEvent({ type: "login_locked", ip });
      throw err;
    }

    const user = await prisma.user.findFirst({ where: { email, deletedAt: null } });
    const passwordOk = await verifyPassword(user?.passwordHash ?? (await getDummyHash()), password);

    // Deliberately identical error for "no such user" and "wrong password" —
    // never reveal which part of the credential pair was wrong.
    if (!user || !passwordOk) {
      await Promise.all([
        recordFailure(keys[0], ACCOUNT_FAILURE_LIMIT),
        recordFailure(keys[1], IP_FAILURE_LIMIT),
      ]);
      await recordSecurityEvent({ type: "login_failed", userId: user?.id, ip });
      throw new UnauthorizedError("That email or password is incorrect.");
    }

    if (user.twoFactorEnabled) {
      // If the key was removed from the server's config, fail closed — never
      // quietly skip the second factor someone chose to turn on.
      if (!env.twoFactorAvailable) throw new TwoFactorUnavailableError();
      // The failure counter is deliberately NOT cleared yet: whoever has only
      // the password must not get to reset their guess budget for the code.
      return { twoFactorRequired: true as const, challengeToken: twoFactorService.createChallenge(user.id) };
    }

    await clearFailures(keys[0]);
    await recordSecurityEvent({ type: "login_success", userId: user.id, role: user.role, ip });
    const session = await issueSession(user.id, user.role);
    return { twoFactorRequired: false as const, user: publicUser(user), ...session };
  },

  async refresh(refreshToken: string) {
    const tokenHash = hashToken(refreshToken);
    const record = await prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!record || record.revokedAt || record.expiresAt < new Date()) {
      throw new UnauthorizedError("Your session has expired. Please sign in again.");
    }
    const user = await prisma.user.findFirst({ where: { id: record.userId, deletedAt: null } });
    if (!user) throw new UnauthorizedError();

    // Rotate: revoke the used refresh token and issue a new pair, so a
    // stolen-but-already-used refresh token cannot be replayed.
    await prisma.refreshToken.update({
      where: { id: record.id },
      data: { revokedAt: new Date() },
    });
    const session = await issueSession(user.id, user.role);
    return { user: publicUser(user), ...session };
  },

  async logout(refreshToken: string) {
    const tokenHash = hashToken(refreshToken);
    await prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },

  /** Ends every session on every device, including this one. */
  async logoutEverywhere(userId: string, ip?: string) {
    await revokeEverySession(userId);
    await recordSecurityEvent({ type: "sessions_revoked", userId, ip });
  },

  /**
   * Changes the password, ends every other session immediately, and hands
   * back a fresh session so the device doing the change stays signed in.
   * A wrong current password counts as a failed attempt — a stolen access
   * token alone must not be a way to guess the password.
   */
  async changePassword(userId: string, currentPassword: string, newPassword: string, ip = "unknown") {
    const user = await prisma.user.findFirstOrThrow({ where: { id: userId, deletedAt: null } });
    const keys = [accountKey(user.email), ipKey(ip)];
    await assertNotLocked(keys);

    if (!(await verifyPassword(user.passwordHash, currentPassword))) {
      await Promise.all([recordFailure(keys[0], ACCOUNT_FAILURE_LIMIT), recordFailure(keys[1], IP_FAILURE_LIMIT)]);
      await recordSecurityEvent({ type: "login_failed", userId, ip, detail: { where: "change_password" } });
      throw new UnauthorizedError("Your current password isn't right.");
    }
    if (newPassword === currentPassword) {
      throw new BadRequestError("Choose a password you haven't used for this account before.");
    }
    assertPasswordAcceptable(newPassword, { email: user.email, name: user.name });

    await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(newPassword) } });
    await revokeEverySession(userId);
    await clearFailures(keys[0]);
    await recordSecurityEvent({ type: "password_changed", userId, role: user.role, ip });

    // Issued after sessionsValidAfter was set, so this one is honoured.
    const session = await issueSession(user.id, user.role);
    return { user: publicUser(user), ...session };
  },

  /**
   * Permanent self-service erasure. Every table that holds this person's data
   * references the user with ON DELETE CASCADE, so one delete removes it all.
   * Needs the password again so a stolen access token alone can't do it, and
   * failures count toward the same lockout as sign-in.
   */
  async deleteAccount(userId: string, password: string, ip = "unknown") {
    const user = await prisma.user.findFirstOrThrow({ where: { id: userId, deletedAt: null } });
    // Admins are never created or changed through the API, and that includes removal.
    if (user.role === "ADMIN") throw new ForbiddenError("Administrator accounts can't be deleted from the app.");

    const keys = [accountKey(user.email), ipKey(ip)];
    await assertNotLocked(keys);
    if (!(await verifyPassword(user.passwordHash, password))) {
      await Promise.all([recordFailure(keys[0], ACCOUNT_FAILURE_LIMIT), recordFailure(keys[1], IP_FAILURE_LIMIT)]);
      await recordSecurityEvent({ type: "login_failed", userId, ip, detail: { where: "delete_account" } });
      throw new UnauthorizedError("That password isn't right.");
    }

    await prisma.user.delete({ where: { id: userId } });
    await clearFailures(keys[0]);
    // The actor row is gone, so this records only that a deletion happened:
    // no id, no email, no name.
    await recordSecurityEvent({ type: "account_deleted", userId: null, role: user.role, ip });
  },

  /**
   * Erases her cycle and reproductive history but keeps the account: every logged cycle day (with its symptoms, notes and details),
   * her cycle settings, her contraception and pregnancy record, the conditions she declared and the state of any cycle pattern
   * cards. Asks for her password and shares the sign-in lockout, like deleting the account. Many women want exactly this and no more.
   */
  async deleteCycleHistory(userId: string, password: string, ip = "unknown") {
    const user = await prisma.user.findFirstOrThrow({ where: { id: userId, deletedAt: null } });
    const keys = [accountKey(user.email), ipKey(ip)];
    await assertNotLocked(keys);
    if (!(await verifyPassword(user.passwordHash, password))) {
      await Promise.all([recordFailure(keys[0], ACCOUNT_FAILURE_LIMIT), recordFailure(keys[1], IP_FAILURE_LIMIT)]);
      await recordSecurityEvent({ type: "login_failed", userId, ip, detail: { where: "delete_cycle_history" } });
      throw new UnauthorizedError("That password isn't right.");
    }
    const [days] = await prisma.$transaction([
      prisma.cycleEntry.deleteMany({ where: { userId } }),
      prisma.cycleProfile.deleteMany({ where: { userId } }),
      prisma.reproductiveHealth.deleteMany({ where: { userId } }),
      prisma.userCondition.deleteMany({ where: { userId } }),
      prisma.healthSignalState.deleteMany({ where: { userId } }),
    ]);
    await clearFailures(keys[0]);
    return { deletedDays: days.count };
  },

  async completeOnboarding(userId: string) {
    // Nobody uses the app without an adult date of birth on record (the age gate for accounts that skipped it at sign-up).
    const current = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!isAdult(current.dateOfBirth) && !current.isDemo) {
      throw new BadRequestError("Please add your date of birth to finish setting up.");
    }
    const user = await prisma.user.update({ where: { id: userId }, data: { onboarded: true } });
    return publicUser(user);
  },

  async me(userId: string) {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return publicUser(user);
  },

  async requestPasswordReset(email: string) {
    const user = await prisma.user.findFirst({ where: { email, deletedAt: null } });
    // Always behave the same way whether or not the account exists, so the
    // endpoint can't be used to enumerate registered emails.
    if (user) {
      const token = crypto.randomBytes(32).toString("hex");
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      // Not awaited: how long the mail server takes must not show whether the account exists.
      // The shared demo accounts have no real inbox.
      if (!user.isDemo) void sendEmail(passwordResetEmail(user.email, token));
      logger.info({ userId: user.id }, "Password reset requested");
    }
  },

  async resetPassword(token: string, newPassword: string, ip?: string) {
    const tokenHash = hashToken(token);
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash }, include: { user: true } });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new UnauthorizedError("That reset link is invalid or has expired.");
    }
    assertPasswordAcceptable(newPassword, { email: record.user.email, name: record.user.name });

    const passwordHash = await hashPassword(newPassword);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        // Reset invalidates every existing session, not just this device —
        // refresh tokens below, and already-issued access tokens via this.
        data: { passwordHash, sessionsValidAfter: new Date() },
      }),
      prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    await clearFailures(accountKey(record.user.email));
    await recordSecurityEvent({ type: "password_reset", userId: record.userId, ip });
  },
};

