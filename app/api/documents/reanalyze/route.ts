import { NextResponse } from 'next/server';
import { requireSessionUserId } from '@/lib/auth/session';
import { db } from '@/lib/db/client';
import { analyzeAndUpdateDocument } from '@/lib/documents/analyze-and-update';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { uploadLimits } from '@/lib/utils/upload-limits';
import { classifyDocumentAmount } from '@/lib/dashboard/document-amount-kind';
import { resolveCountryNoFallback } from '@/lib/tax/country-rule-registry';

/**
 * Bulk re-sort / reanalyze documents.
 * Prioritizes unclear Sonstiges/bank rows so Extrahierte Belegbeträge fill Einnahmen/Ausgaben/Steuerzahlungen.
 */
export async function POST() {
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rate = await checkRateLimit(userId, {
      windowMs: 60 * 1000,
      maxRequests: 4,
      keyPrefix: 'ratelimit:reanalyze',
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Zu viele Reanalyse-Anfragen. Bitte kurz warten.' },
        { status: 429 }
      );
    }

    const user = await db.user.findUnique({
      where: { id: userId },
      select: { country: true, language: true },
    });

    const countryResolved = resolveCountryNoFallback(user?.country);
    const country = countryResolved.code || 'UNRESOLVED';
    const language = user?.language || 'en';

    const candidates = await db.document.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        originalName: true,
        taxCategory: true,
        taxAmount: true,
        category: { select: { name: true } },
        updatedAt: true,
      },
      take: Math.min(uploadLimits.batchAutofillRequestMax, 200),
      orderBy: { updatedAt: 'asc' },
    });

    // Unclear first (sonstige_einnahmen / bank / Sonstiges / empty kind)
    const ranked = [...candidates].sort((a, b) => {
      const score = (d: (typeof candidates)[0]) => {
        const kind = classifyDocumentAmount({
          taxCategory: d.taxCategory,
          categoryName: d.category?.name,
          fileName: d.originalName || d.name,
        });
        if (kind === 'unknown') return 0;
        if (
          /sonstige_einnahmen|sonstiges|bank|unclear/i.test(
            `${d.taxCategory || ''} ${d.category?.name || ''}`
          )
        ) {
          return 1;
        }
        return 2;
      };
      return score(a) - score(b);
    });

    let updatedCount = 0;
    let reclassifiedFromUnclear = 0;
    const errors: Array<{ documentId: string; name: string; error: string }> =
      [];

    for (const row of ranked) {
      const document = await db.document.findUnique({
        where: { id: row.id },
        select: {
          id: true,
          userId: true,
          name: true,
          originalName: true,
          mimeType: true,
          fileUrl: true,
          extractedText: true,
          taxCategory: true,
          category: { select: { name: true } },
        },
      });
      if (!document) continue;

      const beforeKind = classifyDocumentAmount({
        taxCategory: document.taxCategory,
        categoryName: document.category?.name,
        fileName: document.originalName || document.name,
      });

      try {
        await analyzeAndUpdateDocument(document, country, language);
        updatedCount += 1;

        const after = await db.document.findUnique({
          where: { id: document.id },
          select: {
            taxCategory: true,
            originalName: true,
            name: true,
            category: { select: { name: true } },
          },
        });
        const afterKind = classifyDocumentAmount({
          taxCategory: after?.taxCategory,
          categoryName: after?.category?.name,
          fileName: after?.originalName || after?.name,
        });
        if (beforeKind === 'unknown' && afterKind !== 'unknown') {
          reclassifiedFromUnclear += 1;
        }
      } catch (err) {
        console.error('Reanalyze single document error:', document.id, err);
        errors.push({
          documentId: document.id,
          name: document.name,
          error: err instanceof Error ? err.message : 'Analyse fehlgeschlagen',
        });
      }
    }

    return NextResponse.json({
      message:
        'Dokumente neu zugeordnet (Extrahierte Belegbeträge werden nach Reload aktualisiert)',
      count: updatedCount,
      reclassifiedFromUnclear,
      truncated: candidates.length >= uploadLimits.batchAutofillRequestMax,
      errors,
      errorCount: errors.length,
      hintDe:
        'Bitte Dashboard neu laden. Einnahmen / Ausgaben / Steuerzahlungen sollten sich füllen; Unklar nur noch bei Kontoauszügen und wirklich unklaren Belegen.',
    });
  } catch (error) {
    console.error('Reanalyze error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
