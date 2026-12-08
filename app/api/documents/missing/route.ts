import { NextRequest, NextResponse } from 'next/server';
import { requireSessionUserId } from '@/lib/auth/session';
import { db } from '@/lib/db/client';
import { evaluateMissingDocuments } from '@/lib/tax/missing-documents';

/**
 * GET /api/documents/missing?year=2024
 * Provisional DE-first checklist — Hilfsmittel, no ELSTER auto-submit.
 */
export async function GET(request: NextRequest) {
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const yearParam = searchParams.get('year');
    const year = yearParam
      ? parseInt(yearParam, 10)
      : new Date().getFullYear() - 1;

    if (!Number.isFinite(year) || year < 2000 || year > 2100) {
      return NextResponse.json({ error: 'Invalid year' }, { status: 400 });
    }

    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        country: true,
        hasEmploymentIncome: true,
        hasSelfEmployment: true,
        hasCapitalIncome: true,
        hasRentalIncome: true,
        isCrossBorder: true,
        numberOfChildren: true,
        deFilingMode: true,
        partnerHasEmployment: true,
        partnerHasSelfEmployment: true,
        partnerHasCapitalIncome: true,
        partnerHasRentalIncome: true,
        partnerIsCrossBorder: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const documents = await db.document.findMany({
      where: { userId, year },
      select: {
        id: true,
        name: true,
        originalName: true,
        year: true,
        taxCategory: true,
        taxRelevantStatus: true,
        isTaxRelevant: true,
        category: { select: { name: true } },
      },
      take: 500,
    });

    const report = evaluateMissingDocuments({
      year,
      profile: user,
      documents: documents.map((d) => ({
        id: d.id,
        name: d.name,
        originalName: d.originalName,
        year: d.year,
        categoryName: d.category?.name || null,
        taxCategory: d.taxCategory,
        taxRelevantStatus: d.taxRelevantStatus,
        isTaxRelevant: d.isTaxRelevant,
      })),
    });

    return NextResponse.json({ report });
  } catch (error) {
    console.error('Missing documents error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
