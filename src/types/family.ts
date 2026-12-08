import type { Gender, LifeStageValue } from "@/lib/profileOptions";

export type FamilyLevel = "MONITOR" | "MODIFY";

export interface FamilyPerson {
  id: string;
  name: string;
  email?: string;
  avatarInitials?: string | null;
  cycleTracking?: boolean;
}

export interface FamilyOverview {
  managed: {
    id: string;
    name: string;
    relation: string | null;
    dateOfBirth: string | null;
    gender: Gender | null;
    lifeStage: LifeStageValue | null;
    cycleTracking: boolean;
    avatarInitials: string | null;
    /** null: never answered; [] answered "none". */
    allergies: string[] | null;
    currentMedications: string[] | null;
    averageCycleLength: number | null;
    averagePeriodLength: number | null;
  }[];
  sharedWithMe: { accessId: string; level: FamilyLevel; person: FamilyPerson }[];
  /** Someone offered her their records; she accepts or declines. */
  invitesToMe: { accessId: string; level: FamilyLevel; person: { name: string; email: string } }[];
  /** Requests she sent, shown by the address she typed (never a name, so the screen can't reveal who has an account). */
  myRequests: { accessId: string; email: string }[];
  sharingWith: { accessId: string; level: FamilyLevel; person: FamilyPerson }[];
  /** Invitations she sent that haven't been accepted yet, by the address she typed. */
  myInvites: { accessId: string; level: FamilyLevel; email: string }[];
  requestsToMe: { accessId: string; person: { name: string; email: string } }[];
}

export interface OpenedPerson {
  id: string;
  name: string;
  access: "MANAGE" | "MODIFY" | "MONITOR";
  cycleTracking: boolean;
  minor: boolean;
}

/** What a family profile is set up with: what her own account is set up with, apart from an address and a password (a profile never signs in). */
export interface ProfileInput {
  name: string;
  dateOfBirth: string;
  gender: Gender;
  relation?: string | null;
  cycleTracking: boolean;
  guardianConfirmed?: boolean;
  lifeStage?: LifeStageValue | null;
  averageCycleLength?: number | null;
  averagePeriodLength?: number | null;
  allergies?: string[];
  currentMedications?: string[];
}

export const LEVEL_LABEL: Record<FamilyLevel, string> = { MONITOR: "Can view", MODIFY: "Can view and update" };
