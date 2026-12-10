-- RUN 3A — Personal Knowledge Profile Engine (core facts + duplicate foundation)
-- Backward compatible: additive tables only. Does NOT alter User Steuerprofil columns.
-- Rollback: DROP TABLE "PossibleProfileDuplicate"; DROP TABLE "KnowledgeProfileFact";
-- DO NOT execute against production without explicit PO approval.

-- CreateTable
CREATE TABLE "KnowledgeProfileFact" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "valueEncrypted" TEXT NOT NULL,
    "valueType" TEXT NOT NULL,
    "taxJurisdiction" TEXT,
    "documentCountry" TEXT,
    "documentLanguage" TEXT,
    "residenceCountry" TEXT,
    "employmentCountry" TEXT,
    "taxYear" INTEGER,
    "validFrom" DATETIME,
    "validUntil" DATETIME,
    "sourceType" TEXT NOT NULL,
    "sourceDocumentId" TEXT,
    "pageNumber" INTEGER,
    "extractionMethod" TEXT,
    "confidence" REAL,
    "verificationStatus" TEXT NOT NULL DEFAULT 'unverified',
    "supersededById" TEXT,
    "evidenceRefJson" TEXT,
    "isSensitive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "KnowledgeProfileFact_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeProfileFact_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "KnowledgeProfileFact" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PossibleProfileDuplicate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "leftKind" TEXT NOT NULL,
    "leftId" TEXT NOT NULL,
    "rightKind" TEXT NOT NULL,
    "rightId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "matchStrategy" TEXT NOT NULL,
    "similarity" REAL,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PossibleProfileDuplicate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "KnowledgeProfileFact_userId_idx" ON "KnowledgeProfileFact"("userId");
CREATE INDEX "KnowledgeProfileFact_userId_domain_idx" ON "KnowledgeProfileFact"("userId", "domain");
CREATE INDEX "KnowledgeProfileFact_userId_fieldKey_idx" ON "KnowledgeProfileFact"("userId", "fieldKey");
CREATE INDEX "KnowledgeProfileFact_userId_taxYear_idx" ON "KnowledgeProfileFact"("userId", "taxYear");
CREATE INDEX "KnowledgeProfileFact_supersededById_idx" ON "KnowledgeProfileFact"("supersededById");
CREATE INDEX "KnowledgeProfileFact_sourceDocumentId_idx" ON "KnowledgeProfileFact"("sourceDocumentId");
CREATE INDEX "KnowledgeProfileFact_userId_verificationStatus_idx" ON "KnowledgeProfileFact"("userId", "verificationStatus");

CREATE UNIQUE INDEX "PossibleProfileDuplicate_userId_leftKind_leftId_rightKind_rightId_key" ON "PossibleProfileDuplicate"("userId", "leftKind", "leftId", "rightKind", "rightId");
CREATE INDEX "PossibleProfileDuplicate_userId_idx" ON "PossibleProfileDuplicate"("userId");
CREATE INDEX "PossibleProfileDuplicate_status_idx" ON "PossibleProfileDuplicate"("status");
CREATE INDEX "PossibleProfileDuplicate_matchStrategy_idx" ON "PossibleProfileDuplicate"("matchStrategy");
