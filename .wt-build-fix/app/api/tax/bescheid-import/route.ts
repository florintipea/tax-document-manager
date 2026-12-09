import { readFile } from 'fs/promises';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUserId } from '@/lib/auth/session';
import { db } from '@/lib/db/client';
import { protectPiiField, revealPiiField } from '@/lib/security/field-crypto';
import { buildBescheidImportPreview } from '@/lib/tax/bescheid-import';
import {
  applyCalculatorFromBelege,
  applyPriorElsterProfileRefresh,
} from '@/lib/tax/autofill-apply';
import {
  extractDocumentText,
  extractionNoteSuggestion,
} from '@/lib/utils/extract-document-text';
import { resolveDocumentFilePath } from '@/lib/utils/documents';

const bodySchema = z.object({
  action: z.enum(['preview', 'apply']),
  documentId: z.string().min(1),
});

const NEAR_EMPTY = 80;

async function loadDocumentText(userId: string, documentId: string) {
  const doc = await db.document.findFirst({
    where: { id: documentId, userId },
    select: {
      id: true,
      name: true,
      originalName: true,
      extractedText: true,
      year: true,
      mimeType: true,
      fileUrl: true,
      userId: true,
    },
  });
  if (!doc) return null;
  let content = revealPiiField(doc.extractedText) || '';
  let extractionNoteDe: string | null = null;

  // Re-OCR from disk when stored text is empty (scan uploaded while OCR was off).
  if (content.trim().length < NEAR_EMPTY) {
    const filePath = resolveDocumentFilePath(doc.userId, doc.fileUrl);
    if (filePath) {
      try {
        const buffer = await readFile(filePath);
        const extracted = await extractDocumentText(buffer, doc.mimeType);
        if (extracted.text.trim().length > content.trim().length) {
          content = extracted.text;
          try {
            await db.document.update({
              where: { id: doc.id },
              data: {
                extractedText: protectPiiField(content.slice(0, 250_000)),
                extractionStatus: content.trim() ? 'ok' : 'no_text',
              },
            });
          } catch {
            /* best-effort persist */
          }
        }
        extractionNoteDe = extractionNoteSuggestion(extracted.note, 'de');
      } catch (err) {
        console.warn('Bescheid import: re-extract failed', err);
      }
    }
  }

  return {
    documentId: doc.id,
    fileName: doc.originalName || doc.name,
    content,
    year: doc.year,
    extractionNoteDe,
  };
}

/**
 * POST /api/tax/bescheid-import
 * preview → extracted fields (no DB write)
 * apply  → Steuerprofil + VirtualYearBaseline + calculator draft for Folgejahr
 */
export async function POST(request: NextRequest) {
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const json = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
    }

    const loaded = await loadDocumentText(userId, parsed.data.documentId);
    if (!loaded) {
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    }

    const preview = buildBescheidImportPreview(
      loaded.fileName,
      loaded.content,
      {
        documentId: loaded.documentId,
        extractionNoteDe: loaded.extractionNoteDe || undefined,
      }
    );

    if (parsed.data.action === 'preview') {
      // Strip heavy nested objects for client
      const { baseline: _b, profileExtract: _p, ...clientPreview } = preview;
      return NextResponse.json({
        preview: {
          ...clientPreview,
          fieldsUpdated: preview.profileExtract.fieldsUpdated,
          extractionNoteDe:
            loaded.extractionNoteDe || clientPreview.extractionNoteDe || null,
        },
      });
    }

    if (!preview.detected) {
      return NextResponse.json(
        {
          error:
            loaded.extractionNoteDe ||
            preview.noticeDe ||
            'Kein Vorjahr-Bescheid erkannt',
          preview: {
            detected: false,
            noticeDe: loaded.extractionNoteDe || preview.noticeDe,
            extractionNoteDe: loaded.extractionNoteDe,
          },
        },
        { status: 422 }
      );
    }

    const applied = await applyPriorElsterProfileRefresh({
      userId,
      fileName: loaded.fileName,
      content: loaded.content,
      documentId: loaded.documentId,
    });

    // Seed calculator draft for orientation year (Bescheidjahr + 1)
    let calculatorSeeded = false;
    try {
      await applyCalculatorFromBelege({
        userId,
        year: preview.targetYear,
        employmentIncomeHint: preview.profileExtract.employmentIncome,
        taxWithheldHint: preview.profileExtract.taxWithheld,
        persist: true,
      });
      calculatorSeeded = true;
    } catch (err) {
      console.warn('Bescheid import: calculator seed failed', err);
    }

    // Mark document tax-relevant when Bescheid confirmed
    try {
      await db.document.update({
        where: { id: loaded.documentId },
        data: {
          taxRelevantStatus: 'relevant',
          isTaxRelevant: true,
          taxCategory: 'bescheid',
          year: preview.sourceYear,
        },
      });
    } catch (err) {
      console.warn('Bescheid import: document flag update failed', err);
    }

    const { baseline: _b, profileExtract: _p, ...clientPreview } = preview;
    return NextResponse.json({
      applied: applied.applied,
      messageDe: applied.messageDe,
      fieldsUpdated: applied.fieldsUpdated,
      calculatorSeeded,
      targetYear: preview.targetYear,
      sourceYear: preview.sourceYear,
      preview: {
        ...clientPreview,
        fieldsUpdated: preview.profileExtract.fieldsUpdated,
      },
      disclaimerDe: preview.disclaimerDe,
    });
  } catch (error) {
    console.error('Bescheid import error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
