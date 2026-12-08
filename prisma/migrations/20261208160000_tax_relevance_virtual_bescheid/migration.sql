-- Tax-relevance gate + virtual year baseline (unverbindlich)

-- AlterTable Document
ALTER TABLE "Document" ADD COLUMN "taxRelevantStatus" TEXT NOT NULL DEFAULT 'unclear';
ALTER TABLE "Document" ADD COLUMN "taxRelevantConfidence" REAL;
ALTER TABLE "Document" ADD COLUMN "taxRelevantSource" TEXT;
ALTER TABLE "Document" ADD COLUMN "cockpitIncluded" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Document" ADD COLUMN "cockpitIncludedAt" DATETIME;

-- Backfill: legacy isTaxRelevant=true → confirmed relevant; else stay unclear
UPDATE "Document" SET "taxRelevantStatus" = 'relevant', "taxRelevantSource" = 'legacy'
WHERE "isTaxRelevant" = true;
UPDATE "Document" SET "isTaxRelevant" = false
WHERE "taxRelevantStatus" != 'relevant';

-- AlterTable User
ALTER TABLE "User" ADD COLUMN "profileFieldMeta" TEXT;

-- CreateTable VirtualYearBaseline
CREATE TABLE "VirtualYearBaseline" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "sourceDocumentId" TEXT,
    "linesJson" TEXT NOT NULL DEFAULT '[]',
    "pauschalenJson" TEXT NOT NULL DEFAULT '{}',
    "priorTotalsJson" TEXT NOT NULL DEFAULT '{}',
    "stammdatenJson" TEXT NOT NULL DEFAULT '{}',
    "confidence" REAL NOT NULL DEFAULT 0,
    "needsReview" BOOLEAN NOT NULL DEFAULT true,
    "noticeDe" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VirtualYearBaseline_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "VirtualYearBaseline_userId_year_key" ON "VirtualYearBaseline"("userId", "year");
CREATE INDEX "VirtualYearBaseline_userId_idx" ON "VirtualYearBaseline"("userId");
CREATE INDEX "VirtualYearBaseline_year_idx" ON "VirtualYearBaseline"("year");
CREATE INDEX "Document_taxRelevantStatus_idx" ON "Document"("taxRelevantStatus");
CREATE INDEX "Document_cockpitIncluded_idx" ON "Document"("cockpitIncluded");
