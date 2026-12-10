import { NextRequest, NextResponse } from "next/server";
import { requireSessionUserId } from "@/lib/auth/session";
import { db } from "@/lib/db/client";
import { mkdir } from "fs/promises";
import { existsSync } from "fs";
import {
  buildStoredFileName,
  buildStoredFilePath,
  formatDocumentResponse,
  getUserUploadDir,
  uploadLimits,
} from "@/lib/utils/documents";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { ensureDefaultCategories } from "@/lib/tax/default-categories";
import { computeFileHash } from "@/lib/utils/file-hash";
import { checkDocumentUploadAllowed } from "@/lib/billing/guards";
import {
  mimeTypeForKind,
  validateUploadMagicBytes,
} from "@/lib/security/file-magic";
import { classifyPriorTaxDocument } from "@/lib/tax/prior-elster-extract";
import {
  decideTaxRelevance,
  taxRelevancePersistFields,
} from "@/lib/documents/tax-relevance";
import {
  matchDeductibleBucket,
  type DeductibleBucketId,
} from "@/lib/tax/deductible-catalog";
import { writeDocumentFile } from "@/lib/security/file-crypto";
import {
  FORM_BODY_MAX_BYTES,
  rejectIfBodyTooLarge,
} from "@/lib/security/request-limits";
import {
  type ProcessUploadedOptions,
  type UploadProcessingState,
} from "@/lib/documents/process-uploaded-document";
import { scheduleBackgroundAnalysis } from "@/lib/documents/analysis-queue";
import {
  extractYearReliable,
  provisionalYearForStorage,
} from "@/lib/documents/extract-year";
import { serializeExtractedDataForStore } from "@/lib/documents/extracted-data-store";
import { resolveCountryNoFallback } from "@/lib/tax/country-rule-registry";

/** Allow long background OCR after the quick HTTP ack (platform-dependent). */
export const maxDuration = 300;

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
    const skippedFiles: string[] = [];
    const pendingJobs: string[] = [];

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

    const countryResolved = resolveCountryNoFallback(user?.country);
    const country = countryResolved.code || "UNRESOLVED";
    const language = user?.language || "en";

    let profileIncome: number | null = null;
    if (user?.calculatorDraft) {
      try {
        const draft = JSON.parse(user.calculatorDraft) as Record<string, unknown>;
        const raw =
          draft.employmentIncome ?? draft.brutto ?? draft.income ?? null;
        const n = typeof raw === "number" ? raw : parseFloat(String(raw ?? ""));
        if (Number.isFinite(n) && n > 0) profileIncome = n;
      } catch {
        /* ignore */
      }
    }
    if (
      profileIncome != null &&
      user?.deFilingMode === "zusammen" &&
      typeof user.spouseIncome === "number" &&
      user.spouseIncome > 0
    ) {
      profileIncome += user.spouseIncome;
    }

    const yearForBuckets = new Date().getFullYear();
    const existingBucketDocs = await db.document.findMany({
      where: {
        userId,
        year: yearForBuckets,
        taxRelevantStatus: "relevant",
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

    const processOptions: ProcessUploadedOptions = {
      country,
      language,
      profileIncome,
      deFilingMode: user?.deFilingMode,
      numberOfChildren: user?.numberOfChildren,
      priorBucketTotals,
    };

    for (const file of files) {
      try {
        if (file.size > uploadLimits.maxFileSize) {
          skippedFiles.push(
            `${file.name} (exceeds ${uploadLimits.maxFileSizeLabel})`
          );
          continue;
        }

        if (!isAllowedUpload(file)) {
          skippedFiles.push(`${file.name} (unsupported file type)`);
          continue;
        }

        if (file.type === "application/octet-stream") {
          skippedFiles.push(
            `${file.name} (generic binary type not allowed)`
          );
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
        buffer = null;

        // Filename-only hints so UI can show Bescheid pending immediately
        const priorKind = classifyPriorTaxDocument(file.name, "");
        const categoryGuess =
          priorKind === "bescheid"
            ? "Steuerbescheid"
            : priorKind === "steuererklaerung"
              ? "Steuererklärung"
              : "Other";
        const taxCategoryGuess =
          priorKind === "bescheid"
            ? "bescheid"
            : priorKind === "steuererklaerung"
              ? "steuererklaerung"
              : null;

        const relevance = decideTaxRelevance({
          fileName: file.name,
          content: null,
          category: categoryGuess,
          taxCategory: taxCategoryGuess,
          country,
          aiSaysRelevant: priorKind !== "other",
          aiConfidence: priorKind !== "other" ? 0.55 : 0.3,
          hasExtractedAmount: false,
        });
        const relevanceFields = taxRelevancePersistFields(relevance);

        const startedAt = new Date().toISOString();
        const yearHint = extractYearReliable(file.name);
        const stubYear = provisionalYearForStorage(yearHint);
        const processing: UploadProcessingState = {
          phase: "queued",
          messageDe:
            language === "de"
              ? "Datei gespeichert — OCR/Analyse starten seitenweise im Hintergrund…"
              : "File saved — page-chunked analysis starting in background…",
          startedAt,
        };

        const stubAnalysis = {
          isTaxRelevant: relevanceFields.isTaxRelevant,
          category: categoryGuess,
          taxCategory: taxCategoryGuess,
          year: stubYear,
          yearNeedsReview: yearHint.needsReview,
          confidence: 0.3,
          suggestions: [
            language === "de"
              ? "Analyse läuft im Hintergrund (mehrseitige Scans: Seite für Seite, Fortschritt in der Liste)."
              : "Background analysis in progress (multi-page scans run page by page).",
          ],
          extractionStatus: "processing",
          extractedData: {
            processing,
            fileEncryptedAtRest: writeResult.encrypted,
            analysisPending: true,
          },
          processing,
        };

        const document = await db.document.create({
          data: {
            userId,
            name: file.name,
            originalName: file.name,
            fileUrl: `/uploads/${userId}/${storedFileName}`,
            fileSize: file.size,
            fileHash,
            mimeType: storedMimeType,
            year: stubYear,
            date: new Date(),
            isTaxRelevant: relevanceFields.isTaxRelevant,
            taxRelevantStatus: relevanceFields.taxRelevantStatus,
            taxRelevantConfidence: relevanceFields.taxRelevantConfidence,
            taxRelevantSource: relevanceFields.taxRelevantSource,
            cockpitIncluded: relevanceFields.cockpitIncluded,
            cockpitIncludedAt: relevanceFields.cockpitIncludedAt,
            taxAmount: null,
            taxCategory: taxCategoryGuess,
            categoryId: null,
            extractedText: null,
            extractedData: serializeExtractedDataForStore(stubAnalysis),
            aiConfidence: 0.3,
            extractionStatus: "processing",
            tags: JSON.stringify(stubAnalysis.suggestions),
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

        uploadedDocuments.push(formatDocumentResponse(document));
        pendingJobs.push(document.id);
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
          error: skippedFiles[0] || "No files were uploaded",
          skippedFiles,
        },
        { status: 400 }
      );
    }

    const jobIds = [...pendingJobs];
    scheduleBackgroundAnalysis(jobIds, { ...processOptions });

    return NextResponse.json({
      message: "Files uploaded successfully",
      documents: uploadedDocuments,
      impactPreviews: [],
      skippedFiles,
      contentDuplicates: [],
      hasContentDuplicates: false,
      extractionNoteDe:
        language === "de"
          ? "Upload OK — Texterkennung läuft seitenweise im Hintergrund (Fortschritt: Seite X von Y). Bei großen Scans einfach in der Liste belassen oder „Erneut analysieren“ tippen — der Upload ist gespeichert."
          : "Upload OK — page-chunked analysis running in background.",
      analysisPending: true,
      analysisPendingIds: jobIds,
      bescheidImportPreviews: [],
      profileRefreshPendingConfirm: false,
    });
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
