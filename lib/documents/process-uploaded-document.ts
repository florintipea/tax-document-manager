/**
 * Heavy post-upload work (OCR all pages → AI → Bescheid preview).
 * Runs after a quick upload ack so Render’s ~30s proxy does not hang the client.
 */

import { readFile } from 'fs/promises';
import { DocumentAnalyzer, type DocumentAnalysis } from '@/lib/ai/document-analyzer';
import {
  extractDocumentText,
  extractionNoteSuggestion,
} from '@/lib/utils/extract-document-text';
import {
  formatDocumentResponse,
  resolveDocumentFilePath,
} from '@/lib/utils/documents';
import { db } from '@/lib/db/client';
import { computeContentHash, computeFileHash } from '@/lib/utils/file-hash';
import { findExistingContentDuplicate } from '@/lib/documents/duplicates';
import {
  ensureDefaultCategories,
  findOrCreateCategory,
} from '@/lib/tax/default-categories';
import {
  classifyPriorTaxDocument,
  looksLikePriorElster,
} from '@/lib/tax/prior-elster-extract';
import { buildBescheidImportPreview } from '@/lib/tax/bescheid-import';
import {
  decideTaxRelevance,
  taxRelevancePersistFields,
} from '@/lib/documents/tax-relevance';
import {
  healthReceiptLabels,
  isHealthReceiptText,
} from '@/lib/tax/health-receipt';
import { buildBelegImpactPreview } from '@/lib/tax/beleg-impact';
import {
  matchDeductibleBucket,
  type DeductibleBucketId,
} from '@/lib/tax/deductible-catalog';
import { protectPiiField, revealPiiField } from '@/lib/security/field-crypto';
import {
  findPropertyYearRelations,
  findSameYearCategoryRelations,
  linkDocuments,
} from '@/lib/documents/relations';
import {
  buildPlausibilityFlags,
  plausibilitySummaryDe,
} from '@/lib/documents/plausibility';
import {
  compactOcrPartialForStore,
  ocrPartialMessageDe,
  readOcrPartial,
  type OcrPartialState,
} from '@/lib/documents/ocr-partial';
import { OCR_PAGES_PER_CHUNK } from '@/lib/utils/extract-document-text';
import {
  extractYearReliable,
  provisionalYearForStorage,
} from '@/lib/documents/extract-year';
import {
  patchExtractedDataMeta,
  revealExtractedData,
  serializeExtractedDataForStore,
  summarizeExtractedDataForLog,
} from '@/lib/documents/extracted-data-store';
import {
  buildPageStatuses,
  evaluateDocumentCompleteness,
  resolveEvidenceExtractionMethod,
  type PageExtractionStatus,
} from '@/lib/documents/page-extraction-status';

export type UploadProcessingPhase =
  | 'queued'
  | 'ocr'
  | 'analyze'
  | 'preview'
  | 'done'
  | 'failed';

export type UploadProcessingState = {
  phase: UploadProcessingPhase;
  messageDe: string;
  pagesDone?: number;
  pagesTotal?: number;
  startedAt: string;
  /** Updated on each progress write — used to detect hung workers. */
  heartbeatAt?: string;
  finishedAt?: string;
  errorDe?: string;
};

export type ProcessUploadedResult = {
  status: 'done' | 'continue';
  document?: ReturnType<typeof formatDocumentResponse>;
  bescheidImportPreview?: ReturnType<typeof buildBescheidImportPreview> | null;
  impactPreview?: ReturnType<typeof buildBelegImpactPreview> | null;
  extractionNoteDe?: string | null;
  pagesDone?: number;
  pagesTotal?: number;
};

export type ProcessUploadedOptions = {
  country: string;
  language: string;
  profileIncome?: number | null;
  deFilingMode?: string | null;
  numberOfChildren?: number | null;
  priorBucketTotals?: Partial<Record<DeductibleBucketId, number>>;
};

const DOCUMENT_SELECT = {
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
  extractedData: true,
} as const;

function parseStoredAnalysis(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  // Decrypt v2 protected store for authorized processing paths
  return revealExtractedData(raw) as Record<string, unknown>;
}

export function readProcessingState(
  extractedData: unknown
): UploadProcessingState | null {
  const root = parseStoredAnalysis(extractedData);
  const proc = root.processing ?? (root.meta as { processing?: unknown } | undefined)?.processing;
  if (!proc || typeof proc !== 'object' || Array.isArray(proc)) return null;
  const p = proc as Record<string, unknown>;
  if (typeof p.phase !== 'string' || typeof p.messageDe !== 'string') return null;
  return {
    phase: p.phase as UploadProcessingPhase,
    messageDe: p.messageDe,
    pagesDone: typeof p.pagesDone === 'number' ? p.pagesDone : undefined,
    pagesTotal: typeof p.pagesTotal === 'number' ? p.pagesTotal : undefined,
    startedAt:
      typeof p.startedAt === 'string' ? p.startedAt : new Date().toISOString(),
    heartbeatAt:
      typeof p.heartbeatAt === 'string' ? p.heartbeatAt : undefined,
    finishedAt: typeof p.finishedAt === 'string' ? p.finishedAt : undefined,
    errorDe: typeof p.errorDe === 'string' ? p.errorDe : undefined,
  };
}

export function clientBescheidPreviewFromStored(extractedData: unknown) {
  const root = parseStoredAnalysis(extractedData);
  const preview = root.bescheidImportPreview;
  if (!preview || typeof preview !== 'object' || Array.isArray(preview)) {
    return null;
  }
  return preview;
}

async function patchProcessing(
  documentId: string,
  existingRaw: unknown,
  processing: UploadProcessingState,
  extra?: Record<string, unknown>
) {
  // Re-read so concurrent progress / timeout writes are not clobbered.
  const latest = await db.document.findUnique({
    where: { id: documentId },
    select: { extractedData: true, extractionStatus: true },
  });
  // If a hard-timeout already failed the job, stop writing progress.
  if (
    latest?.extractionStatus === 'failed' &&
    processing.phase !== 'failed' &&
    processing.phase !== 'done'
  ) {
    return;
  }
  const withHeartbeat: UploadProcessingState = {
    ...processing,
    heartbeatAt: new Date().toISOString(),
  };
  const existing = latest?.extractedData ?? existingRaw;
  const extractedData = patchExtractedDataMeta(existing, {
    ...extra,
    processing: withHeartbeat,
  });
  await db.document.update({
    where: { id: documentId },
    data: {
      extractedData,
      extractionStatus:
        processing.phase === 'done'
          ? undefined
          : processing.phase === 'failed'
            ? 'failed'
            : 'processing',
      ...(processing.phase === 'failed'
        ? {
            tags: JSON.stringify([
              processing.errorDe || processing.messageDe,
            ]),
          }
        : processing.phase === 'ocr' || processing.phase === 'analyze'
          ? {
              tags: JSON.stringify([processing.messageDe]),
            }
          : {}),
    },
  });
}

/**
 * OCR (+ resume) + analysis for a document already saved on disk.
 * May return `status: 'continue'` when more pages remain — caller must re-queue.
 */
export async function processUploadedDocument(
  documentId: string,
  options: ProcessUploadedOptions
): Promise<ProcessUploadedResult> {
  const {
    country,
    language,
    profileIncome = null,
    deFilingMode = null,
    numberOfChildren = null,
    priorBucketTotals = {},
  } = options;

  const doc = await db.document.findUnique({
    where: { id: documentId },
    select: {
      id: true,
      userId: true,
      name: true,
      originalName: true,
      mimeType: true,
      fileUrl: true,
      fileSize: true,
      fileHash: true,
      extractedData: true,
      extractedText: true,
      year: true,
    },
  });
  if (!doc) {
    throw new Error('Document not found');
  }

  const prevProc = readProcessingState(doc.extractedData);
  const resumePartial = readOcrPartial(doc.extractedData);
  const startedAt = prevProc?.startedAt || new Date().toISOString();
  const fileName = doc.originalName || doc.name;

  const initialPagesDone = resumePartial
    ? Math.max(0, resumePartial.nextPage - 1)
    : undefined;
  const initialPagesTotal = resumePartial?.pageCount;

  await patchProcessing(
    doc.id,
    doc.extractedData,
    {
      phase: 'ocr',
      messageDe: resumePartial
        ? ocrPartialMessageDe(resumePartial)
        : 'Texterkennung (OCR) läuft — mehrseitige Scans seitenweise…',
      pagesDone: initialPagesDone,
      pagesTotal: initialPagesTotal,
      startedAt,
    },
    resumePartial
      ? { ocrPartial: compactOcrPartialForStore(resumePartial) }
      : undefined
  );

  const filePath = resolveDocumentFilePath(doc.userId, doc.fileUrl);
  if (!filePath) {
    await patchProcessing(doc.id, doc.extractedData, {
      phase: 'failed',
      messageDe: 'Datei nicht gefunden',
      errorDe: 'Gespeicherte Datei fehlt auf dem Server.',
      startedAt,
      finishedAt: new Date().toISOString(),
    });
    throw new Error('File missing on disk');
  }

  let buffer: Buffer | null = await readFile(filePath);
  let extractedText = '';
  let extractedPages: Array<{
    page: number;
    text: string;
    method?: 'pdf_text' | 'ocr' | 'hybrid' | null;
  }> = [];
  let extractedPageCount: number | null = null;
  let extractedPagesProcessed: number | null = null;
  let extractionNote: string | null = null;
  let analysis: DocumentAnalysis;
  const fileEncryptedAtRest = false;
  let ocrPartialOut: OcrPartialState | undefined;
  let extractMethod: string | null = null;
  let extractNoteCode: string | null = null;
  let truncatedByPages = false;
  let pageStatuses: PageExtractionStatus[] = [];
  let documentFullyProcessed = false;
  let evidenceMethod: 'pdf_text' | 'ocr' | 'hybrid' = 'pdf_text';

  try {
    try {
      const extracted = await extractDocumentText(buffer, doc.mimeType, {
        resume: resumePartial,
        pagesPerChunk: OCR_PAGES_PER_CHUNK,
        mode: 'full_document_intelligence',
        language,
        country,
        onProgress: async (p) => {
          await patchProcessing(doc.id, doc.extractedData, {
            phase: 'ocr',
            messageDe:
              p.page != null && p.pageCount != null
                ? `OCR: Seite ${p.page} von ${p.pageCount}…`
                : p.phase === 'raster_ocr'
                  ? 'OCR Raster läuft…'
                  : 'OCR läuft…',
            pagesDone: p.page,
            pagesTotal: p.pageCount,
            startedAt,
          }).catch(() => undefined);
        },
      });
      extractedText = extracted.text;
      extractedPages = (extracted.pages || []).map((p) => ({
        page: p.page,
        text: p.text,
        method:
          p.method === 'pdf_text' || p.method === 'ocr'
            ? p.method
            : extracted.method === 'pdf'
              ? 'pdf_text'
              : extracted.method === 'ocr' ||
                  extracted.method === 'pdf_scan_ocr'
                ? 'ocr'
                : null,
      }));
      extractedPageCount = extracted.pageCount ?? null;
      extractedPagesProcessed = extracted.pagesProcessed ?? null;
      ocrPartialOut = extracted.ocrPartial;
      extractMethod = extracted.method || null;
      extractNoteCode = extracted.note || null;
      truncatedByPages = extracted.truncatedByPages === true;
      extractionNote = extractionNoteSuggestion(extracted.note, language);

      // Prefer real per-page method annotations over document-level all-OCR
      const ocrPageNums = extractedPages
        .filter((p) => p.method === 'ocr')
        .map((p) => p.page);
      const fallbackOcrAll =
        ocrPageNums.length === 0 &&
        (extracted.method === 'pdf_scan_ocr' || extracted.method === 'ocr') &&
        !extractedPages.some((p) => p.method === 'pdf_text');
      pageStatuses = buildPageStatuses({
        pageCount: Math.max(extractedPageCount || 0, extractedPages.length, 1),
        pages: extractedPages,
        ocrPages: fallbackOcrAll
          ? extractedPages.map((p) => p.page)
          : ocrPageNums,
        ocrPageLimit: extracted.ocrPageLimit,
        processedUpTo: extractedPagesProcessed,
      });

      const completeness = evaluateDocumentCompleteness({
        pageCount: extractedPageCount,
        pagesProcessed: extractedPagesProcessed,
        ocrPageLimit: extracted.ocrPageLimit,
        truncatedByPages,
        invocationComplete: extracted.complete !== false,
        note: extracted.note,
        method: extracted.method,
        pageStatuses,
        allPagesDigitalText:
          extracted.method === 'pdf' &&
          !truncatedByPages &&
          (extractedPagesProcessed ?? 0) >= (extractedPageCount ?? 0),
        ocrDisabledWithGaps:
          extracted.note === 'pdf_scan_ocr_disabled' ||
          extracted.note === 'ocr_disabled',
        ocrFailed:
          extracted.note === 'pdf_scan_ocr_failed' ||
          extracted.note === 'ocr_failed',
        mode: extracted.mode,
      });
      documentFullyProcessed = completeness.documentFullyProcessed;
      evidenceMethod = resolveEvidenceExtractionMethod({
        engineMethod: extracted.method,
        pageStatuses,
      });

      // Durable pause: more pages remain — save cursor and ask queue to continue
      if (extracted.complete === false && extracted.ocrPartial) {
        const partial = compactOcrPartialForStore(extracted.ocrPartial);
        const pagesDone = Math.max(0, partial.nextPage - 1);
        const pagesTotal = Math.max(partial.pageCount, pagesDone);
        const msg = ocrPartialMessageDe(partial);
        const partialText = partial.pages.map((p) => p.text).join('\n\n');
        const encryptedPartial = partialText
          ? protectPiiField(partialText.substring(0, 200_000))
          : null;

        const latestRaw =
          (
            await db.document.findUnique({
              where: { id: doc.id },
              select: { extractedData: true },
            })
          )?.extractedData ?? doc.extractedData;

        await db.document.update({
          where: { id: doc.id },
          data: {
            extractionStatus: 'processing',
            ...(encryptedPartial ? { extractedText: encryptedPartial } : {}),
            extractedData: patchExtractedDataMeta(latestRaw, {
              ocrPartial: partial,
              pageStatuses,
              documentFullyProcessed: false,
              pageCount: pagesTotal,
              pagesProcessed: pagesDone,
              processing: {
                phase: 'ocr',
                messageDe: msg,
                pagesDone,
                pagesTotal,
                startedAt,
                heartbeatAt: new Date().toISOString(),
              } satisfies UploadProcessingState,
            }),
            tags: JSON.stringify([msg]),
          },
        });

        return {
          status: 'continue',
          pagesDone,
          pagesTotal,
          extractionNoteDe: extractionNote,
        };
      }

      if (
        extracted.pagesProcessed != null &&
        extracted.pagesProcessed > 0 &&
        language === 'de'
      ) {
        const pageHint = `PDF: ${extracted.pagesProcessed} Seite(n) verarbeitet${
          extracted.pageCount != null
            ? ` (Dokument: ${extracted.pageCount})`
            : ''
        }.`;
        extractionNote = extractionNote
          ? `${pageHint} ${extractionNote}`
          : pageHint;
      }
    } catch (extractErr) {
      console.error('Upload process extract error:', extractErr);
      extractionNote =
        language === 'de'
          ? 'Textextraktion fehlgeschlagen. Bitte Text-PDF oder schärferes Foto versuchen.'
          : 'Text extraction failed.';
    } finally {
      buffer = null;
    }

    await patchProcessing(
      doc.id,
      doc.extractedData,
      {
        phase: 'analyze',
        messageDe: 'Dokument wird analysiert…',
        pagesDone: extractedPagesProcessed ?? undefined,
        pagesTotal: extractedPageCount ?? undefined,
        startedAt,
      },
      ocrPartialOut
        ? { ocrPartial: compactOcrPartialForStore(ocrPartialOut) }
        : { ocrPartial: undefined }
    );

    try {
      analysis = await DocumentAnalyzer.analyzeDocument(
        fileName,
        extractedText,
        doc.mimeType,
        {
          country,
          language,
          userId: doc.userId,
          pages: extractedPages,
          extractionMethod: evidenceMethod,
          ocrQuality:
            evidenceMethod === 'ocr' || evidenceMethod === 'hybrid'
              ? truncatedByPages || extractNoteCode?.includes('fail')
                ? 0.4
                : 0.75
              : null,
        }
      );
      if (extractionNote) {
        analysis.suggestions = [
          extractionNote,
          ...(analysis.suggestions || []),
        ];
      }
    } catch (analysisError) {
      console.error('Upload process AI error:', analysisError);
      analysis = {
        isTaxRelevant: false,
        category: 'Other',
        year: new Date().getFullYear(),
        confidence: 0.5,
        suggestions: extractionNote ? [extractionNote] : undefined,
      };
    }

    const prelimFlags = buildPlausibilityFlags({
      fileName,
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

    const fullExtractedText = extractedText;
    const priorKind = classifyPriorTaxDocument(fileName, fullExtractedText);
    const looksBescheid = looksLikePriorElster(fileName, fullExtractedText);
    if (priorKind === 'bescheid') {
      analysis.taxCategory = 'bescheid';
      analysis.category = analysis.category || 'Steuerbescheid';
      analysis.isTaxRelevant = true;
    } else if (priorKind === 'steuererklaerung') {
      analysis.taxCategory = 'steuererklaerung';
      analysis.category = analysis.category || 'Steuererklärung';
      analysis.isTaxRelevant = true;
    }

    const storeCap = looksBescheid ? 250_000 : 100_000;
    const textForStore = fullExtractedText.substring(0, storeCap) || null;
    const contentHash = computeContentHash(textForStore || '');
    extractedText = textForStore || '';
    const encryptedExtract = textForStore
      ? protectPiiField(textForStore)
      : null;

    await ensureDefaultCategories(db, country);
    let categoryId: string | null = null;
    if (analysis.category) {
      categoryId = await findOrCreateCategory(db, analysis.category, country);
    }

    const hasExtractedAmount =
      analysis.taxAmount != null &&
      Number.isFinite(analysis.taxAmount) &&
      Math.abs(analysis.taxAmount) > 0;

    const deductibleMatch = matchDeductibleBucket({
      country,
      fileName,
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
    if (isHealthReceiptText(fileName, textForStore, analysis.category)) {
      const health = healthReceiptLabels();
      analysis.taxCategory = health.taxCategory;
      analysis.suggestions = [
        health.categoryHintDe,
        ...(analysis.suggestions || []),
      ];
    } else if (deductibleMatch.bucket !== 'unclear') {
      analysis.suggestions = [
        deductibleMatch.typicallyDeductibleNoteDe,
        ...(analysis.suggestions || []),
      ];
    }

    const relevance = decideTaxRelevance({
      fileName,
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

    let bescheidPreview: ReturnType<typeof buildBescheidImportPreview> | null =
      null;
    if (looksBescheid) {
      await patchProcessing(doc.id, doc.extractedData, {
        phase: 'preview',
        messageDe: 'Bescheid-Profilvorschau wird erstellt…',
        pagesDone: extractedPagesProcessed ?? undefined,
        pagesTotal: extractedPageCount ?? undefined,
        startedAt,
      });
      try {
        const preview = buildBescheidImportPreview(fileName, fullExtractedText, {
          documentId: doc.id,
          extractionNoteDe: extractionNote,
          pages: extractedPages,
          pageCount: extractedPageCount,
          pagesProcessed: extractedPagesProcessed,
        });
        if (preview.detected) bescheidPreview = preview;
      } catch (previewErr) {
        console.error('Bescheid preview during async process failed:', previewErr);
      }
    }

    const finishedAt = new Date().toISOString();
    const clientBescheid = bescheidPreview
      ? {
          detected: bescheidPreview.detected,
          documentKind: bescheidPreview.documentKind,
          documentKindLabelDe: bescheidPreview.documentKindLabelDe,
          documentId: bescheidPreview.documentId,
          sourceYear: bescheidPreview.sourceYear,
          targetYear: bescheidPreview.targetYear,
          confidence: bescheidPreview.confidence,
          needsReview: bescheidPreview.needsReview,
          promptDe: bescheidPreview.promptDe,
          disclaimerDe: bescheidPreview.disclaimerDe,
          noticeDe: bescheidPreview.noticeDe,
          fields: bescheidPreview.fields,
          lines: bescheidPreview.lines,
          extractionNoteDe: bescheidPreview.extractionNoteDe,
          pageCount: bescheidPreview.pageCount,
          pagesProcessed: bescheidPreview.pagesProcessed,
          fieldsUpdated: bescheidPreview.profileExtract.fieldsUpdated,
        }
      : null;

    // Keep per-page snippets for later Bescheid apply (cap size for Starter RAM)
    const pagesForStore = extractedPages
      .filter((p) => p.text.trim())
      .slice(0, 12)
      .map((p) => ({
        page: p.page,
        text: p.text.slice(0, 12_000),
      }));

    // Prefer Bescheid/OCR year over upload-date stub (e.g. ESt 2024 not 2026)
    const yearHint = extractYearReliable(fileName, fullExtractedText);
    if (yearHint.year != null && (!analysis.year || analysis.yearNeedsReview)) {
      analysis.year = yearHint.year;
      analysis.yearNeedsReview = false;
    } else if (analysis.year == null) {
      analysis.year = provisionalYearForStorage(yearHint);
      analysis.yearNeedsReview = yearHint.needsReview;
    }

    // Re-evaluate completeness after analysis (OCR gaps / limits → partial, not ok)
    const finalCompleteness = evaluateDocumentCompleteness({
      pageCount: extractedPageCount,
      pagesProcessed: extractedPagesProcessed,
      truncatedByPages,
      invocationComplete: true,
      note: extractNoteCode,
      method: extractMethod,
      pageStatuses,
      allPagesDigitalText:
        extractMethod === 'pdf' &&
        !truncatedByPages &&
        (extractedPagesProcessed ?? 0) >= (extractedPageCount ?? 0),
      ocrDisabledWithGaps:
        extractNoteCode === 'pdf_scan_ocr_disabled' ||
        extractNoteCode === 'ocr_disabled',
      ocrFailed:
        extractNoteCode === 'pdf_scan_ocr_failed' ||
        extractNoteCode === 'ocr_failed',
    });
    documentFullyProcessed = finalCompleteness.documentFullyProcessed;

    // Never claim "ok"/complete when pages remain unprocessed
    if (
      !documentFullyProcessed &&
      analysis.extractionStatus === 'ok'
    ) {
      analysis.extractionStatus = 'partial';
      if (analysis.extraction) {
        analysis.extraction = {
          ...analysis.extraction,
          status: 'partial',
        };
      }
    }

    analysis.extractedData = {
      ...(typeof analysis.extractedData === 'object' && analysis.extractedData
        ? analysis.extractedData
        : {}),
      plausibilityFlags: prelimFlags,
      fileEncryptedAtRest,
      taxRelevance: relevance,
      documentFullyProcessed,
      pageStatuses,
      pageCount: extractedPageCount,
      pagesProcessed: extractedPagesProcessed,
      truncatedByPages,
      extractionMethod: evidenceMethod,
      processing: {
        phase: 'done' as const,
        messageDe: documentFullyProcessed
          ? 'Analyse fertig'
          : 'Analyse teilweise — nicht alle Seiten verarbeitet',
        pagesDone: extractedPagesProcessed ?? undefined,
        pagesTotal: extractedPageCount ?? undefined,
        startedAt,
        finishedAt,
      },
      // Clear durable OCR cursor once finished
      ocrPartial: undefined,
      ...(pagesForStore.length ? { pages: pagesForStore } : {}),
      ...(clientBescheid ? { bescheidImportPreview: clientBescheid } : {}),
      ...(extractionNote ? { extractionNoteDe: extractionNote } : {}),
    };

    let fileHash = doc.fileHash;
    if (!fileHash) {
      try {
        const again = await readFile(filePath);
        fileHash = computeFileHash(again);
      } catch {
        /* keep null */
      }
    }

    // Do not clobber a hard-timeout / user-retry that already left `processing`.
    const stillOurs = await db.document.findUnique({
      where: { id: doc.id },
      select: { extractionStatus: true },
    });
    if (stillOurs?.extractionStatus === 'failed') {
      throw new Error('ANALYSIS_ALREADY_FAILED');
    }

    const resolvedYear =
      analysis.year ||
      yearHint.year ||
      bescheidPreview?.sourceYear ||
      provisionalYearForStorage(yearHint);

    const analysisRoot: Record<string, unknown> = {
      isTaxRelevant: analysis.isTaxRelevant,
      category: analysis.category,
      taxCategory: analysis.taxCategory,
      taxAmount: analysis.taxAmount,
      year: analysis.year,
      yearNeedsReview: analysis.yearNeedsReview,
      confidence: analysis.confidence,
      suggestions: analysis.suggestions,
      sortMethod: analysis.sortMethod,
      categoryLabelDe: analysis.categoryLabelDe,
      extractionStatus:
        analysis.extractionStatus ||
        finalCompleteness.extractionStatus ||
        'ok',
      extraction: analysis.extraction,
      extractedText: textForStore,
      extractedData: analysis.extractedData,
      documentFullyProcessed,
      pageStatuses,
      pageCount: extractedPageCount,
      pagesProcessed: extractedPagesProcessed,
      truncatedByPages,
      extractionMethod: evidenceMethod,
    };

    const securedExtractedData = serializeExtractedDataForStore(analysisRoot);
    if (process.env.NODE_ENV !== 'production') {
      // Dev hygiene: ensure we never persist plaintext quotes/pages in JSON
      console.info(
        '[process-upload] extractedData store',
        summarizeExtractedDataForLog(securedExtractedData)
      );
    }

    const updated = await db.document.update({
      where: { id: doc.id },
      data: {
        ...(fileHash ? { fileHash } : {}),
        contentHash,
        year: resolvedYear,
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
        extractedData: securedExtractedData,
        aiConfidence: analysis.confidence || null,
        extractionStatus:
          analysis.extractionStatus ||
          finalCompleteness.extractionStatus ||
          'ok',
        tags: JSON.stringify(analysis.suggestions || []),
      },
      select: DOCUMENT_SELECT,
    });

    const impactPreview = buildBelegImpactPreview({
      documentId: updated.id,
      fileName,
      content: textForStore,
      categoryName: analysis.category || updated.category?.name || null,
      taxCategory: updated.taxCategory,
      taxAmount: updated.taxAmount,
      taxRelevantStatus: updated.taxRelevantStatus,
      cockpitIncluded: updated.cockpitIncluded,
      country,
      totalIncome: profileIncome,
      deFilingMode,
      numberOfChildren,
      priorBucketTotals,
      priorAgbTotal: priorBucketTotals.aussergewoehnliche_belastungen || 0,
    });

    // Soft duplicate / relation links (best-effort)
    try {
      const duplicateMatch = fileHash
        ? await findExistingContentDuplicate(db, doc.userId, {
            fileHash,
            contentHash,
            extractedText:
              revealPiiField(encryptedExtract) || textForStore || '',
            excludeDocumentId: doc.id,
          })
        : null;
      if (duplicateMatch) {
        await linkDocuments(db, doc.userId, doc.id, duplicateMatch.existingDocument.id, {
          relationType:
            duplicateMatch.matchType === 'text' ? 'similar' : 'duplicate',
          similarity: duplicateMatch.similarity,
        });
      } else {
        const peerIds = await findSameYearCategoryRelations(db, doc.userId, {
          id: updated.id,
          year: updated.year,
          categoryId: updated.categoryId,
        });
        for (const peerId of peerIds.slice(0, 3)) {
          await linkDocuments(db, doc.userId, updated.id, peerId, {
            relationType: 'same_year_category',
          });
        }
        const propertyPeers = await findPropertyYearRelations(db, doc.userId, {
          id: updated.id,
          year: updated.year,
          name: updated.name,
          originalName: updated.originalName,
          categoryName: analysis.category,
          taxCategory: analysis.taxCategory,
          extractedTextSnippet: (textForStore || '').slice(0, 800),
        });
        for (const peerId of propertyPeers.slice(0, 5)) {
          await linkDocuments(db, doc.userId, updated.id, peerId, {
            relationType: 'property_year',
          });
        }
      }
    } catch (relErr) {
      console.warn('Async upload relations skipped:', relErr);
    }

    return {
      status: 'done',
      document: formatDocumentResponse(updated),
      bescheidImportPreview: bescheidPreview,
      impactPreview,
      extractionNoteDe: extractionNote,
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Verarbeitung fehlgeschlagen';
    if (msg === 'ANALYSIS_ALREADY_FAILED') {
      throw err;
    }
    await patchProcessing(doc.id, doc.extractedData, {
      phase: 'failed',
      messageDe: 'Analyse fehlgeschlagen',
      errorDe: msg,
      startedAt,
      finishedAt: new Date().toISOString(),
    }).catch(() => undefined);
    throw err;
  }
}
