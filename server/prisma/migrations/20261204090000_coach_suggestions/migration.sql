-- Habits a coach suggests at a consultation, which the client adds in one tap.
-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('OFFERED', 'ACCEPTED', 'DECLINED');

-- CreateTable
CREATE TABLE "CoachSuggestion" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "coachId" TEXT,
    "consultationId" TEXT,
    "area" "CoachSpeciality" NOT NULL,
    "title" TEXT NOT NULL,
    "daysPerWeek" INTEGER NOT NULL,
    "target" DOUBLE PRECISION,
    "unit" TEXT,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'OFFERED',
    "habitId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "CoachSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CoachSuggestion_habitId_key" ON "CoachSuggestion"("habitId");

-- CreateIndex
CREATE INDEX "CoachSuggestion_clientId_status_idx" ON "CoachSuggestion"("clientId", "status");

-- AddForeignKey
ALTER TABLE "CoachSuggestion" ADD CONSTRAINT "CoachSuggestion_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoachSuggestion" ADD CONSTRAINT "CoachSuggestion_coachId_fkey" FOREIGN KEY ("coachId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoachSuggestion" ADD CONSTRAINT "CoachSuggestion_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoachSuggestion" ADD CONSTRAINT "CoachSuggestion_habitId_fkey" FOREIGN KEY ("habitId") REFERENCES "Habit"("id") ON DELETE SET NULL ON UPDATE CASCADE;


ALTER TABLE "CoachSuggestion" ENABLE ROW LEVEL SECURITY;
