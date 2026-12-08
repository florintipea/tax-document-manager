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
import { applyPriorElsterProfileRefresh } from '@/lib/tax/autofill-apply';
import { protectPiiField, revealPiiField } from '@/lib/security/field-crypto';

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

  const textForStore = extractedText.substring(0, 10000) || null;
  // Release long extract before DB write + profile refresh.
  extractedText = textForStore || '';
  const encryptedExtract = textForStore ? protectPiiField(textForStore) : null;

  const updated = await db.document.update({
    where: { id: document.id },
    data: {
      isTaxRelevant: analysis.isTaxRelevant || false,
      taxAmount: analysis.taxAmount || null,
      taxCategory: analysis.taxCategory || null,
      categoryId,
      year: analysis.year || new Date().getFullYear(),
      ...(fileHash ? { fileHash } : {}),
      ...(contentHash ? { contentHash } : {}),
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

  // Prior ELSTER / Steuerbescheid → Steuerprofil-Vorschlag (idempotent)
  try {
    await applyPriorElsterProfileRefresh({
      userId: document.userId,
      fileName: document.originalName || document.name,
      content: textForStore,
      documentId: document.id,
    });
  } catch (profileErr) {
    console.error('Prior ELSTER profile refresh during analyze failed:', profileErr);
  }

  return formatDocumentResponse(updated);
}
