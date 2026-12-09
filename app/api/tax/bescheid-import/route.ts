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

function pagesFromExtractedData(
  raw: unknown
): Array<{ page: number; text: string }> {
  if (!raw) return [];
  try {
    const root =
      typeof raw === 'string' ? JSON.parse(raw || '{}') : raw;
    const candidates = [
      root?.pages,
      root?.extractedData?.pages,
      root?.bescheidImportPreview?.pages,
    ];
    for (const c of candidates) {
      if (!Array.isArray(c)) continue;
      const pages = c
        .map((p: unknown, i: number) => {
          if (!p || typeof p !== 'object') return null;
          const o = p as Record<string, unknown>;
          const text = typeof o.text === 'string' ? o.text : '';
          if (!text.trim()) return null;
          const page =
            typeof o.page === 'number' && Number.isFinite(o.page)
              ? o.page
              : i + 1;
          return { page, text };
        })
        .filter(Boolean) as Array<{ page: number; text: string }>;
      if (pages.length) return pages;
    }
  } catch {
    /* ignore */
  }
  return [];
}

async function loadDocumentText(userId: string, documentId: string) {
  const doc = await db.document.findFirst({
    where: { id: documentId, userId },
    select: {
      id: true,
      name: true,
      originalName: true,
      extractedText: true,
      extractedData: true,
      year: true,
      mimeType: true,
      fileUrl: true,
      userId: true,
      aiConfidence: true,
    },
  });
  if (!doc) return null;
  let content = revealPiiField(doc.extractedText) || '';
  let extractionNoteDe: string | null = null;
  let pages = pagesFromExtractedData(doc.extractedData);

  // Re-OCR from disk when stored text is empty (scan uploaded while OCR was off).
  if (content.trim().length < NEAR_EMPTY) {
    const filePath = resolveDocumentFilePath(doc.userId, doc.fileUrl);
    if (filePath) {
      try {
        const buffer = await readFile(filePath);
        const extracted = await extractDocumentText(buffer, doc.mimeType);
        if (extracted.text.trim().length > content.trim().length) {
          content = extracted.text;
          if (extracted.pages?.length) {
            pages = extracted.pages.map((p) => ({
              page: p.page,
              text: p.text,
            }));
          }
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
    pages,
    relevanceUnclear:
      (typeof doc.aiConfidence === 'number' && doc.aiConfidence < 0.45) ||
      false,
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
        pages: loaded.pages,
        pagesProcessed: loaded.pages.length || undefined,
        pageCount: loaded.pages.length || undefined,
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
      targetYear: preview.targetYear,
      pages: loaded.pages,
      relevanceUnclear: loaded.relevanceUnclear,
    });

    // Seed calculator draft for orientation year (Bescheidjahr + 1) — all mapped amounts
    let calculatorSeeded = false;
    try {
      const pe = applied.extracted || preview.profileExtract;
      await applyCalculatorFromBelege({
        userId,
        year: preview.targetYear,
        employmentIncomeHint: pe.employmentIncome ?? pe.summeEinkuenfte,
        taxWithheldHint: pe.taxWithheld,
        bescheidHints: {
          employmentIncomeHint: pe.employmentIncome ?? pe.summeEinkuenfte,
          taxWithheldHint: pe.taxWithheld,
          vorauszahlungenHint: pe.vorauszahlungen,
          werbungskostenHint:
            pe.werbungskosten ?? pe.arbeitnehmerPauschbetrag,
          sonderausgabenHint:
            pe.sonderausgaben ?? pe.sonderausgabenPauschbetrag,
          aussergewoehnlicheBelastungenHint: pe.aussergewoehnlicheBelastungen,
          spouseIncomeHint: pe.spouseIncome,
          foreignEmploymentIncomeHint: pe.foreignEmploymentIncome,
          foreignWithholdingTaxHint: pe.foreignWithholdingTax,
          kinderfreibetragHint: pe.kinderfreibetrag,
          kinderzuschlagHint: pe.kinderzuschlag,
          festgesetzteEinkommensteuerHint: pe.festgesetzteEinkommensteuer,
        },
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
          taxCategory:
            preview.documentKind === 'steuererklaerung'
              ? 'steuererklaerung'
              : 'bescheid',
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
      skippedUserConfirmed: applied.skippedUserConfirmed,
      noticeDe: applied.notice,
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
