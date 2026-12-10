import { readFile } from 'fs/promises';
import { DocumentAnalyzer } from '@/lib/ai/document-analyzer';
import {
  extractDocumentText,
  extractionNoteSuggestion,
} from '@/lib/utils/extract-document-text';
import { computeFileHash, computeContentHash } from '@/lib/utils/file-hash';
import {
  findOrCreateCategory,
  ensureDefaultCategories,
} from '@/lib/tax/default-categories';
import {
  formatDocumentResponse,
  resolveDocumentFilePath,
} from '@/lib/utils/documents';
import { db } from '@/lib/db/client';
import { protectPiiField, revealPiiField } from '@/lib/security/field-crypto';
import {
  decideTaxRelevance,
  taxRelevancePersistFields,
} from '@/lib/documents/tax-relevance';
import {
  healthReceiptLabels,
  isHealthReceiptText,
} from '@/lib/tax/health-receipt';
import { matchDeductibleBucket } from '@/lib/tax/deductible-catalog';
import { mapBelegToElster } from '@/lib/tax/beleg-to-elster';
import { suggestedTaxCategoryForPersist } from '@/lib/dashboard/document-amount-kind';
import { serializeExtractedDataForStore } from '@/lib/documents/extracted-data-store';

type DbDocument = {
  id: string;
  userId: string;
  name: string;
  originalName: string;
  mimeType: string;
  fileUrl: string;
  extractedText: string | null;
};

export async function analyzeAndUpdateDocument(
  document: DbDocument,
  country: string,
  language: string
) {
  await ensureDefaultCategories(db, country);

  let extractedText = revealPiiField(document.extractedText) || '';
  let fileHash: string | null = null;
  let contentHash: string | null = extractedText
    ? computeContentHash(extractedText)
    : null;

  // Avoid loading full PDFs into RAM when text is already stored (Starter ~512MB).
  const needsFileRead = !extractedText;
  const filePath = resolveDocumentFilePath(document.userId, document.fileUrl);
  if (filePath && needsFileRead) {
    let buffer: Buffer | null = null;
    try {
      buffer = await readFile(filePath);
      fileHash = computeFileHash(buffer);

      try {
        const extracted = await extractDocumentText(buffer, document.mimeType);
        extractedText = extracted.text;
        contentHash = extractedText
          ? computeContentHash(extractedText)
          : contentHash;
        const note = extractionNoteSuggestion(extracted.note, language);
        if (note) {
          // Attached after analysis below
          (document as { _extractNote?: string })._extractNote = note;
        }
      } catch (error) {
        console.error('Failed to extract text during reanalysis:', error);
      }
    } catch (error) {
      console.error('Failed to read file during reanalysis:', error);
    } finally {
      // Drop reference ASAP so GC can reclaim before AI/DB work.
      buffer = null;
    }
  }

  const analysis = await DocumentAnalyzer.analyzeDocument(
    document.originalName || document.name,
    extractedText,
    document.mimeType,
    { country, language, userId: document.userId }
  );
  const extractNote = (document as { _extractNote?: string })._extractNote;
  if (extractNote) {
    analysis.suggestions = [extractNote, ...(analysis.suggestions || [])];
  }

  let categoryId: string | null = null;
  if (analysis.category) {
    categoryId = await findOrCreateCategory(db, analysis.category, country);
  }

  // Bescheid / Erklärung need far more than 10k for multi-page amounts
  const looksPrior =
    /bescheid|elster|erklaerung|erklärung|festsetz/i.test(
      `${document.originalName || document.name}\n${extractedText.slice(0, 2000)}`
    );
  const textForStore =
    extractedText.substring(0, looksPrior ? 250_000 : 100_000) || null;
  // Release long extract before DB write + profile refresh.
  extractedText = textForStore || '';
  const encryptedExtract = textForStore ? protectPiiField(textForStore) : null;

  const hasExtractedAmount =
    analysis.taxAmount != null &&
    Number.isFinite(analysis.taxAmount) &&
    Math.abs(analysis.taxAmount) > 0;

  const fileName = document.originalName || document.name;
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
  if (
    isHealthReceiptText(fileName, textForStore, analysis.category)
  ) {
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

  // Persist a concrete finance bucket instead of opaque Sonstiges / bank-as-default
  const suggested = suggestedTaxCategoryForPersist({
    taxCategory: analysis.taxCategory,
    categoryName: analysis.category,
    fileName,
    contentSnippet: textForStore,
  });
  const weakTaxCategory =
    !analysis.taxCategory ||
    /^(sonstiges|sonstige_einnahmen|other|unclear|bank)$/i.test(
      analysis.taxCategory
    );
  if (weakTaxCategory && suggested.taxLineKind !== 'unknown') {
    analysis.taxCategory = suggested.taxCategory;
  } else if (!analysis.taxCategory) {
    const mapping = mapBelegToElster(analysis.category, {
      fileName,
      content: textForStore || undefined,
    });
    if (mapping.taxLineCategory) {
      analysis.taxCategory = mapping.taxLineCategory;
    } else if (suggested.taxCategory !== 'unclear') {
      analysis.taxCategory = suggested.taxCategory;
    }
  }

  const relevance = decideTaxRelevance({
    fileName: document.originalName || document.name,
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
    analysis.suggestions = [relevance.reasonDe, ...(analysis.suggestions || [])];
  }
  analysis.extractedData = {
    ...(typeof analysis.extractedData === 'object' && analysis.extractedData
      ? analysis.extractedData
      : {}),
    taxRelevance: relevance,
    amountKind: suggested.taxLineKind,
    yearNeedsReview: analysis.yearNeedsReview === true,
  };

  // Prefer evidenced year; avoid inventing current calendar year for tiny OCR noise
  let yearToStore = analysis.year || new Date().getFullYear();
  if (analysis.yearNeedsReview && !analysis.year) {
    yearToStore = new Date().getFullYear();
  }

  const updated = await db.document.update({
    where: { id: document.id },
    data: {
      isTaxRelevant: relevanceFields.isTaxRelevant,
      taxRelevantStatus: relevanceFields.taxRelevantStatus,
      taxRelevantConfidence: relevanceFields.taxRelevantConfidence,
      taxRelevantSource: relevanceFields.taxRelevantSource,
      cockpitIncluded: relevanceFields.cockpitIncluded,
      cockpitIncludedAt: relevanceFields.cockpitIncludedAt,
      taxAmount: analysis.taxAmount || null,
      taxCategory: analysis.taxCategory || null,
      categoryId,
      year: yearToStore,
      ...(fileHash ? { fileHash } : {}),
      ...(contentHash ? { contentHash } : {}),
      extractedText: encryptedExtract,
      extractedData: serializeExtractedDataForStore({
        ...analysis,
        extractedData:
          typeof analysis.extractedData === 'object' && analysis.extractedData
            ? analysis.extractedData
            : {},
      }),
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

  // Bescheid → Steuerprofil only via BescheidImportPrompt / POST apply
  // (or explicit batch-autofill). No silent write on re-analyze.

  return formatDocumentResponse(updated);
}
