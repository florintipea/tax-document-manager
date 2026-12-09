import { NextRequest, NextResponse } from "next/server";
import { requireSessionUserId } from "@/lib/auth/session";
import { db } from "@/lib/db/client";
import { mkdir } from "fs/promises";
import { existsSync } from "fs";
import { DocumentAnalyzer, type DocumentAnalysis } from "@/lib/ai/document-analyzer";
import {
  extractDocumentText,
  extractionNoteSuggestion,
} from "@/lib/utils/extract-document-text";
import {
  buildStoredFileName,
  buildStoredFilePath,
  formatDocumentResponse,
  getUserUploadDir,
  uploadLimits,
} from "@/lib/utils/documents";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  ensureDefaultCategories,
  findOrCreateCategory,
} from "@/lib/tax/default-categories";
import { computeContentHash, computeFileHash } from "@/lib/utils/file-hash";
import { findExistingContentDuplicate } from "@/lib/documents/duplicates";
import { checkDocumentUploadAllowed } from "@/lib/billing/guards";
import {
  mimeTypeForKind,
  validateUploadMagicBytes,
} from "@/lib/security/file-magic";
import { looksLikePriorElster } from "@/lib/tax/prior-elster-extract";
import { buildBescheidImportPreview } from "@/lib/tax/bescheid-import";
import {
  decideTaxRelevance,
  taxRelevancePersistFields,
} from "@/lib/documents/tax-relevance";
import {
  healthReceiptLabels,
  isHealthReceiptText,
} from "@/lib/tax/health-receipt";
import { buildBelegImpactPreview } from "@/lib/tax/beleg-impact";
import {
  matchDeductibleBucket,
  type DeductibleBucketId,
} from "@/lib/tax/deductible-catalog";
import { protectPiiField } from "@/lib/security/field-crypto";
import { writeDocumentFile } from "@/lib/security/file-crypto";
import {
  FORM_BODY_MAX_BYTES,
  rejectIfBodyTooLarge,
} from "@/lib/security/request-limits";
import {
  findPropertyYearRelations,
  findSameYearCategoryRelations,
  linkDocuments,
} from "@/lib/documents/relations";
import {
  buildPlausibilityFlags,
  plausibilitySummaryDe,
} from "@/lib/documents/plausibility";

const ALLOWED_EXTENSIONS = new Set([
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".doc",
  ".docx",
]);

function isAllowedUpload(file: File): boolean {
  const extension = `.${file.name.split(".").pop()?.toLowerCase() || ""}`;
  return ALLOWED_EXTENSIONS.has(extension);
}

export async function POST(request: NextRequest) {
  try {
    const oversized = rejectIfBodyTooLarge(request, FORM_BODY_MAX_BYTES);
    if (oversized) return oversized;

    const userId = await requireSessionUserId();

    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rateLimitResult = await checkRateLimit(userId, {
      windowMs: 60 * 1000,
      maxRequests: 40,
      keyPrefix: "ratelimit:upload",
    });

    if (!rateLimitResult.allowed) {
      return NextResponse.json(
        { error: "Too many uploads. Please try again later." },
        { status: 429 }
      );
    }

    const uploadGate = await checkDocumentUploadAllowed(userId);
    if (!uploadGate.allowed) {
      return uploadGate.response;
    }

    const formData = await request.formData();
    const files = formData.getAll("files") as File[];

    if (files.length === 0) {
      return NextResponse.json({ error: "No files provided" }, { status: 400 });
    }

    // Server-side packet cap (client also chunks) — avoids multi-25MB buffers on Starter.
    const maxFilesPerRequest = Math.max(uploadLimits.uploadChunkSize, 5);
    if (files.length > maxFilesPerRequest) {
      return NextResponse.json(
        {
          error: `Too many files in one request (max ${maxFilesPerRequest}). Upload in smaller packets.`,
        },
        { status: 400 }
      );
    }

    const uploadedDocuments = [];
    const impactPreviews: ReturnType<typeof buildBelegImpactPreview>[] = [];
    const bescheidImportPreviews: ReturnType<typeof buildBescheidImportPreview>[] =
      [];
    let lastExtractionNoteDe: string | null = null;
    const skippedFiles: string[] = [];
    const contentDuplicates: Array<{
      fileName: string;
      matchType: string;
      similarity?: number;
      newDocument: ReturnType<typeof formatDocumentResponse>;
      existingDocument: {
        id: string;
        name: string;
        originalName: string;
        fileSize: number;
        createdAt: Date | string;
        category?: { name: string } | null;
      };
    }> = [];

    const uploadsDir = getUserUploadDir(userId);
    if (!existsSync(uploadsDir)) {
      await mkdir(uploadsDir, { recursive: true });
    }

    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        country: true,
        language: true,
        calculatorDraft: true,
        numberOfChildren: true,
        deFilingMode: true,
        spouseIncome: true,
      },
    });

    const country = user?.country || 'US';
    const language = user?.language || 'en';

    // Income hint for zumutbare Belastung (draft + spouse if Zusammenveranlagung)
    let profileIncome: number | null = null;
    if (user?.calculatorDraft) {
      try {
        const draft = JSON.parse(user.calculatorDraft) as Record<string, unknown>;
        const raw =
          draft.employmentIncome ?? draft.brutto ?? draft.income ?? null;
        const n = typeof raw === 'number' ? raw : parseFloat(String(raw ?? ''));
        if (Number.isFinite(n) && n > 0) profileIncome = n;
      } catch {
        /* ignore */
      }
    }
    if (
      profileIncome != null &&
      user?.deFilingMode === 'zusammen' &&
      typeof user.spouseIncome === 'number' &&
      user.spouseIncome > 0
    ) {
      profileIncome += user.spouseIncome;
    }

    const yearForBuckets = new Date().getFullYear();
    const existingBucketDocs = await db.document.findMany({
      where: {
        userId,
        year: yearForBuckets,
        taxRelevantStatus: 'relevant',
        cockpitIncluded: true,
      },
      select: {
        taxAmount: true,
        taxCategory: true,
        name: true,
        originalName: true,
        category: { select: { name: true } },
      },
      take: 300,
    });
    const priorBucketTotals: Partial<Record<DeductibleBucketId, number>> = {};
    for (const d of existingBucketDocs) {
      const m = matchDeductibleBucket({
        country,
        fileName: d.originalName || d.name,
        categoryName: d.category?.name,
        taxCategory: d.taxCategory,
      });
      if (d.taxAmount != null && Number.isFinite(d.taxAmount)) {
        priorBucketTotals[m.bucket] =
          (priorBucketTotals[m.bucket] || 0) + Math.abs(d.taxAmount);
      }
    }

    await ensureDefaultCategories(db, country);

    for (const file of files) {
      try {
      if (file.size > uploadLimits.maxFileSize) {
        skippedFiles.push(`${file.name} (exceeds ${uploadLimits.maxFileSizeLabel})`);
        continue;
      }

      if (!isAllowedUpload(file)) {
        skippedFiles.push(`${file.name} (unsupported file type)`);
        continue;
      }

      if (file.type === "application/octet-stream") {
        skippedFiles.push(`${file.name} (generic binary type not allowed)`);
        continue;
      }

      const bytes = await file.arrayBuffer();
      let buffer: Buffer | null = Buffer.from(bytes);

      const magicCheck = validateUploadMagicBytes(buffer, file.name);
      if (!magicCheck.ok) {
        skippedFiles.push(`${file.name} (${magicCheck.reason})`);
        buffer = null;
        continue;
      }

      const storedMimeType = mimeTypeForKind(magicCheck.kind);
      const fileHash = computeFileHash(buffer);
      const storedFileName = buildStoredFileName(file.name);
      const filePath = buildStoredFilePath(userId, storedFileName);
      const writeResult = await writeDocumentFile(filePath, buffer);

      let extractedText = "";
      let extractedPages: Array<{ page: number; text: string }> = [];
      let extractedPageCount: number | null = null;
      let extractedPagesProcessed: number | null = null;
      let analysis: DocumentAnalysis;
      let extractionNote: string | null = null;

      try {
        const extracted = await extractDocumentText(buffer, storedMimeType);
        extractedText = extracted.text;
        extractedPages = extracted.pages || [];
        extractedPageCount = extracted.pageCount ?? null;
        extractedPagesProcessed = extracted.pagesProcessed ?? null;
        extractionNote = extractionNoteSuggestion(extracted.note, language);
        if (
          extracted.pagesProcessed != null &&
          extracted.pagesProcessed > 0 &&
          language === "de"
        ) {
          const pageHint = `PDF: ${extracted.pagesProcessed} Seite(n) verarbeitet${
            extracted.pageCount != null
              ? ` (Dokument: ${extracted.pageCount})`
              : ""
          }.`;
          extractionNote = extractionNote
            ? `${pageHint} ${extractionNote}`
            : pageHint;
        }
        if (extractionNote) {
          lastExtractionNoteDe = extractionNote;
        }

        // File is on disk — drop buffer before AI work.
        buffer = null;

        analysis = await DocumentAnalyzer.analyzeDocument(
          file.name,
          extractedText,
          storedMimeType,
          { country, language, userId }
        );
        if (extractionNote) {
          analysis.suggestions = [
            extractionNote,
            ...(analysis.suggestions || []),
          ];
        }
      } catch (analysisError) {
        buffer = null;
        console.error("AI analysis error:", analysisError);
        analysis = {
          isTaxRelevant: false,
          category: "Other",
          year: new Date().getFullYear(),
          confidence: 0.5,
          suggestions: extractionNote ? [extractionNote] : undefined,
        };
      }

      // Plausibility (never auto-fix) — preliminary; duplicate flags added after match
      const prelimFlags = buildPlausibilityFlags({
        fileName: file.name,
        extractedText,
        year: analysis.year,
        yearNeedsReview: analysis.yearNeedsReview,
        documentDate: new Date(),
        category: analysis.category,
        taxAmount: analysis.taxAmount,
        taxCategory: analysis.taxCategory,
        isTaxRelevant: analysis.isTaxRelevant,
        confidence: analysis.confidence,
      });
      const flagSummary = plausibilitySummaryDe(prelimFlags);
      if (flagSummary) {
        analysis.suggestions = [flagSummary, ...(analysis.suggestions || [])];
      }
      analysis.extractedData = {
        ...(typeof analysis.extractedData === "object" && analysis.extractedData
          ? analysis.extractedData
          : {}),
        plausibilityFlags: prelimFlags,
        fileEncryptedAtRest: writeResult.encrypted,
      };

      // Keep full extract briefly for Bescheid preview (multi-page); store more for Bescheide.
      const fullExtractedText = extractedText;
      const looksBescheid = looksLikePriorElster(file.name, fullExtractedText);
      // Keep enough text for multi-page Bescheide (all pages concatenated).
      const storeCap = looksBescheid ? 250_000 : 100_000;
      const textForStore = fullExtractedText.substring(0, storeCap) || null;
      const contentHash = computeContentHash(textForStore || "");
      extractedText = textForStore || "";
      const encryptedExtract = textForStore
        ? protectPiiField(textForStore)
        : null;

      let categoryId: string | null = null;
      if (analysis.category) {
        categoryId = await findOrCreateCategory(db, analysis.category, country);
      }

      const hasExtractedAmount =
        analysis.taxAmount != null &&
        Number.isFinite(analysis.taxAmount) &&
        Math.abs(analysis.taxAmount) > 0;

      // Country deductible catalog → taxCategory + bucket hint
      const deductibleMatch = matchDeductibleBucket({
        country,
        fileName: file.name,
        content: textForStore,
        categoryName: analysis.category,
        taxCategory: analysis.taxCategory,
      });
      if (
        deductibleMatch.entry?.taxCategoryAliases?.[0] &&
        !analysis.taxCategory
      ) {
        analysis.taxCategory = deductibleMatch.entry.taxCategoryAliases[0];
      }
      if (isHealthReceiptText(file.name, textForStore, analysis.category)) {
        const health = healthReceiptLabels();
        analysis.taxCategory = health.taxCategory;
        analysis.suggestions = [
          health.categoryHintDe,
          ...(analysis.suggestions || []),
        ];
      } else if (deductibleMatch.bucket !== "unclear") {
        analysis.suggestions = [
          deductibleMatch.typicallyDeductibleNoteDe,
          ...(analysis.suggestions || []),
        ];
      }

      const relevance = decideTaxRelevance({
        fileName: file.name,
        content: textForStore,
        category: analysis.category || analysis.taxCategory,
        taxCategory: analysis.taxCategory,
        country,
        aiSaysRelevant: analysis.isTaxRelevant,
        aiConfidence: analysis.confidence,
        hasExtractedAmount,
      });
      const relevanceFields = taxRelevancePersistFields(relevance);
      if (relevance.reasonDe) {
        analysis.suggestions = [
          relevance.reasonDe,
          ...(analysis.suggestions || []),
        ];
      }
      analysis.extractedData = {
        ...(typeof analysis.extractedData === "object" && analysis.extractedData
          ? analysis.extractedData
          : {}),
        taxRelevance: relevance,
      };

      const document = await db.document.create({
        data: {
          userId,
          name: file.name,
          originalName: file.name,
          fileUrl: `/uploads/${userId}/${storedFileName}`,
          fileSize: file.size,
          fileHash,
          contentHash,
          mimeType: storedMimeType,
          year: analysis.year || new Date().getFullYear(),
          date: new Date(),
          isTaxRelevant: relevanceFields.isTaxRelevant,
          taxRelevantStatus: relevanceFields.taxRelevantStatus,
          taxRelevantConfidence: relevanceFields.taxRelevantConfidence,
          taxRelevantSource: relevanceFields.taxRelevantSource,
          cockpitIncluded: relevanceFields.cockpitIncluded,
          cockpitIncludedAt: relevanceFields.cockpitIncludedAt,
          taxAmount: analysis.taxAmount || null,
          taxCategory: analysis.taxCategory || null,
          categoryId,
          extractedText: encryptedExtract,
          extractedData: JSON.stringify(analysis),
          aiConfidence: analysis.confidence || null,
          extractionStatus: analysis.extractionStatus || null,
          tags: JSON.stringify(analysis.suggestions || []),
        },
        select: {
          id: true,
          userId: true,
          name: true,
          originalName: true,
          categoryId: true,
          fileUrl: true,
          fileSize: true,
          fileHash: true,
          contentHash: true,
          mimeType: true,
          thumbnailUrl: true,
          year: true,
          date: true,
          isTaxRelevant: true,
          taxRelevantStatus: true,
          taxRelevantConfidence: true,
          taxRelevantSource: true,
          cockpitIncluded: true,
          taxAmount: true,
          taxCategory: true,
          aiConfidence: true,
          extractionStatus: true,
          relatedDocumentIds: true,
          tags: true,
          notes: true,
          isOffline: true,
          lastSynced: true,
          createdAt: true,
          updatedAt: true,
          category: true,
        },
      });

      const formattedDocument = formatDocumentResponse(document);
      uploadedDocuments.push(formattedDocument);
      impactPreviews.push(
        buildBelegImpactPreview({
          documentId: document.id,
          fileName: file.name,
          content: textForStore,
          categoryName: analysis.category || document.category?.name || null,
          taxCategory: document.taxCategory,
          taxAmount: document.taxAmount,
          taxRelevantStatus: document.taxRelevantStatus,
          cockpitIncluded: document.cockpitIncluded,
          country,
          totalIncome: profileIncome,
          deFilingMode: user?.deFilingMode,
          numberOfChildren: user?.numberOfChildren,
          priorBucketTotals,
          priorAgbTotal:
            priorBucketTotals.aussergewoehnliche_belastungen || 0,
        })
      );

      // Bescheid: preview only — user must confirm before profile/baseline write
      try {
        if (looksBescheid) {
          const preview = buildBescheidImportPreview(
            file.name,
            fullExtractedText,
            {
              documentId: document.id,
              extractionNoteDe: extractionNote,
              pages: extractedPages,
              pageCount: extractedPageCount,
              pagesProcessed: extractedPagesProcessed,
            }
          );
          if (preview.detected) {
            bescheidImportPreviews.push(preview);
          }
        }
      } catch (previewErr) {
        console.error("Bescheid import preview on upload failed:", previewErr);
      }

      const duplicateMatch = await findExistingContentDuplicate(db, userId, {
        fileHash,
        contentHash,
        extractedText,
        excludeDocumentId: document.id,
      });

      if (duplicateMatch) {
        contentDuplicates.push({
          fileName: file.name,
          matchType: duplicateMatch.matchType,
          similarity: duplicateMatch.similarity,
          newDocument: formattedDocument,
          existingDocument: duplicateMatch.existingDocument,
        });
        try {
          await linkDocuments(
            db,
            userId,
            document.id,
            duplicateMatch.existingDocument.id,
            {
              relationType:
                duplicateMatch.matchType === 'text' ? 'similar' : 'duplicate',
              similarity: duplicateMatch.similarity,
            }
          );
        } catch (linkErr) {
          console.warn('Duplicate relation link failed:', linkErr);
        }
        // Re-attach duplicate plausibility into stored analysis (user confirms)
        try {
          const dupFlags = buildPlausibilityFlags({
            fileName: file.name,
            extractedText,
            year: analysis.year,
            yearNeedsReview: analysis.yearNeedsReview,
            category: analysis.category,
            taxAmount: analysis.taxAmount,
            taxCategory: analysis.taxCategory,
            isTaxRelevant: analysis.isTaxRelevant,
            confidence: analysis.confidence,
            duplicateMatchType: duplicateMatch.matchType,
            duplicateSimilarity: duplicateMatch.similarity ?? null,
          });
          analysis.extractedData = {
            ...(typeof analysis.extractedData === 'object' &&
            analysis.extractedData
              ? analysis.extractedData
              : {}),
            plausibilityFlags: dupFlags,
            fileEncryptedAtRest: writeResult.encrypted,
          };
          await db.document.update({
            where: { id: document.id },
            data: {
              extractedData: JSON.stringify(analysis),
            },
          });
        } catch (flagErr) {
          console.warn('Plausibility duplicate update skipped:', flagErr);
        }
      } else {
        // Soft related: same year + category + property/year clusters
        try {
          const peerIds = await findSameYearCategoryRelations(db, userId, {
            id: document.id,
            year: document.year,
            categoryId: document.categoryId,
          });
          for (const peerId of peerIds.slice(0, 3)) {
            await linkDocuments(db, userId, document.id, peerId, {
              relationType: 'same_year_category',
            });
          }
          const propertyPeers = await findPropertyYearRelations(db, userId, {
            id: document.id,
            year: document.year,
            name: document.name,
            originalName: document.originalName,
            categoryName: analysis.category,
            taxCategory: analysis.taxCategory,
            extractedTextSnippet: extractedText.slice(0, 800),
          });
          for (const peerId of propertyPeers.slice(0, 5)) {
            await linkDocuments(db, userId, document.id, peerId, {
              relationType: 'property_year',
            });
          }
        } catch (relErr) {
          console.warn('Same-year / property link failed:', relErr);
        }
      }
      extractedText = "";
      } catch (fileError) {
        console.error("Per-file upload error:", file.name, fileError);
        skippedFiles.push(
          `${file.name} (${fileError instanceof Error ? fileError.message : "Verarbeitung fehlgeschlagen"})`
        );
      }
    }

    if (uploadedDocuments.length === 0) {
      return NextResponse.json(
        {
          error: "No files were uploaded",
          skippedFiles,
        },
        { status: 400 }
      );
    }

    // Client-safe previews (no nested baseline/profileExtract blobs if huge)
    const bescheidPreviewsForClient = bescheidImportPreviews.map((p) => ({
      detected: p.detected,
      documentId: p.documentId,
      sourceYear: p.sourceYear,
      targetYear: p.targetYear,
      confidence: p.confidence,
      needsReview: p.needsReview,
      promptDe: p.promptDe,
      disclaimerDe: p.disclaimerDe,
      noticeDe: p.noticeDe,
      fields: p.fields,
      lines: p.lines,
      extractionNoteDe: p.extractionNoteDe,
      pageCount: p.pageCount,
      pagesProcessed: p.pagesProcessed,
      fieldsUpdated: p.profileExtract.fieldsUpdated,
    }));

    return NextResponse.json({
      message: "Files uploaded successfully",
      documents: uploadedDocuments,
      impactPreviews,
      skippedFiles,
      contentDuplicates,
      hasContentDuplicates: contentDuplicates.length > 0,
      extractionNoteDe: lastExtractionNoteDe,
      bescheidImportPreviews: bescheidPreviewsForClient,
      ...(bescheidPreviewsForClient[0]
        ? {
            bescheidImportPreview: bescheidPreviewsForClient[0],
            profileRefreshPendingConfirm: true,
          }
        : {}),
    });
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
