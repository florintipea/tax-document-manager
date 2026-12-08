import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUserId } from '@/lib/auth/session';
import { db } from '@/lib/db/client';
import { revealPiiField } from '@/lib/security/field-crypto';
import { buildBescheidImportPreview } from '@/lib/tax/bescheid-import';
import {
  applyCalculatorFromBelege,
  applyPriorElsterProfileRefresh,
} from '@/lib/tax/autofill-apply';

const bodySchema = z.object({
  action: z.enum(['preview', 'apply']),
  documentId: z.string().min(1),
});

async function loadDocumentText(userId: string, documentId: string) {
  const doc = await db.document.findFirst({
    where: { id: documentId, userId },
    select: {
      id: true,
      name: true,
      originalName: true,
      extractedText: true,
      year: true,
    },
  });
  if (!doc) return null;
  const content = revealPiiField(doc.extractedText) || '';
  return {
    documentId: doc.id,
    fileName: doc.originalName || doc.name,
    content,
    year: doc.year,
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
      { documentId: loaded.documentId }
    );

    if (parsed.data.action === 'preview') {
      // Strip heavy nested objects for client
      const { baseline: _b, profileExtract: _p, ...clientPreview } = preview;
      return NextResponse.json({
        preview: {
          ...clientPreview,
          fieldsUpdated: preview.profileExtract.fieldsUpdated,
        },
      });
    }

    if (!preview.detected) {
      return NextResponse.json(
        {
          error: 'Kein Vorjahr-Bescheid erkannt',
          preview: {
            detected: false,
            noticeDe: preview.noticeDe,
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
