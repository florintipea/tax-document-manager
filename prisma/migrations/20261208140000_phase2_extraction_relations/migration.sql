-- Phase 2: extraction status, related docs, field corrections, relations

ALTER TABLE "Document" ADD COLUMN "extractionStatus" TEXT;
ALTER TABLE "Document" ADD COLUMN "relatedDocumentIds" TEXT NOT NULL DEFAULT '[]';

CREATE TABLE "DocumentFieldCorrection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "documentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "previousValue" TEXT,
    "correctedValue" TEXT NOT NULL,
    "previousConfidence" REAL,
    "useAsGroundTruth" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocumentFieldCorrection_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "DocumentFieldCorrection_documentId_idx" ON "DocumentFieldCorrection"("documentId");
CREATE INDEX "DocumentFieldCorrection_userId_idx" ON "DocumentFieldCorrection"("userId");
CREATE INDEX "DocumentFieldCorrection_fieldKey_idx" ON "DocumentFieldCorrection"("fieldKey");
CREATE INDEX "DocumentFieldCorrection_createdAt_idx" ON "DocumentFieldCorrection"("createdAt");

CREATE TABLE "DocumentRelation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "documentIdA" TEXT NOT NULL,
    "documentIdB" TEXT NOT NULL,
    "relationType" TEXT NOT NULL,
    "similarity" REAL,
    "source" TEXT NOT NULL DEFAULT 'auto',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocumentRelation_documentIdA_fkey" FOREIGN KEY ("documentIdA") REFERENCES "Document" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DocumentRelation_documentIdB_fkey" FOREIGN KEY ("documentIdB") REFERENCES "Document" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "DocumentRelation_userId_documentIdA_documentIdB_relationType_key" ON "DocumentRelation"("userId", "documentIdA", "documentIdB", "relationType");
CREATE INDEX "DocumentRelation_userId_idx" ON "DocumentRelation"("userId");
CREATE INDEX "DocumentRelation_documentIdA_idx" ON "DocumentRelation"("documentIdA");
CREATE INDEX "DocumentRelation_documentIdB_idx" ON "DocumentRelation"("documentIdB");
CREATE INDEX "Document_extractionStatus_idx" ON "Document"("extractionStatus");
