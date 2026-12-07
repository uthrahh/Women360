-- Family invitations that never reveal whether an address has an account.
-- AlterEnum
ALTER TYPE "FamilyAccessStatus" ADD VALUE 'INVITED';

-- AlterTable
ALTER TABLE "FamilyAccess" ADD COLUMN     "inviteEmail" TEXT,
ALTER COLUMN "ownerId" DROP NOT NULL,
ALTER COLUMN "viewerId" DROP NOT NULL;

