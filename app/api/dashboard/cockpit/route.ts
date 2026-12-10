import { NextRequest, NextResponse } from 'next/server';
import { requireSessionUserId } from '@/lib/auth/session';
import { db } from '@/lib/db/client';
import { buildLiveTaxCockpit } from '@/lib/tax/live-cockpit';
import {
  hasPurposeConsent,
  parseIntelligenceConsent,
} from '@/lib/tax/intelligence-consent';
import { resolveCountryNoFallback } from '@/lib/tax/country-rule-registry';

/**
 * GET /api/dashboard/cockpit?year=2025
 * Live personal tax cockpit — unofficial draft from confirmed docs + profile + calculator.
 * RUN 2.2: two-stage user retrieval — consent BEFORE personal profile / docs load.
 * Document Intelligence upload/OCR remains usable without this consent.
 */
export async function GET(request: NextRequest) {
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const yearParam = request.nextUrl.searchParams.get('year');
    const year = yearParam
      ? parseInt(yearParam, 10)
      : new Date().getFullYear();
    if (!Number.isFinite(year) || year < 2000 || year > 2100) {
      return NextResponse.json({ error: 'Invalid year' }, { status: 400 });
    }

    // Stage 1: consent meta only — no calculatorDraft / kids / religion
    const consentUser = await db.user.findUnique({
      where: { id: userId },
      select: { profileFieldMeta: true },
    });

    if (!consentUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const consent = parseIntelligenceConsent(consentUser.profileFieldMeta);
    // Consent BEFORE personal data / document access — revoke is immediate on next request
    if (!hasPurposeConsent(consent, 'personal_tax_profile')) {
      return NextResponse.json({
        cockpit: null,
        consentRequired: true,
        purpose: 'personal_tax_profile',
        messageDe:
          'Persönliches Steuer-Cockpit erfordert Einwilligung (Personal Tax Profile). Document Intelligence (Upload/OCR) bleibt ohne diese Einwilligung nutzbar.',
      });
    }

    // Stage 2: load personal tax profile fields only after purpose consent
    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        country: true,
        calculatorDraft: true,
        steuerklasse: true,
        deFilingMode: true,
        spouseIncome: true,
        numberOfChildren: true,
        religion: true,
        partnerReligion: true,
        hasEmploymentIncome: true,
        hasSelfEmployment: true,
        hasCapitalIncome: true,
        hasRentalIncome: true,
        isCrossBorder: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const countryResolved = resolveCountryNoFallback(user.country);

    const [documents, baseline] = await Promise.all([
      db.document.findMany({
        where: { userId, year },
        select: {
          id: true,
          name: true,
          year: true,
          taxAmount: true,
          taxCategory: true,
          taxRelevantStatus: true,
          cockpitIncluded: true,
          category: { select: { name: true } },
        },
        take: 500,
        orderBy: { date: 'desc' },
      }),
      db.virtualYearBaseline.findUnique({
        where: { userId_year: { userId, year: year - 1 } },
      }),
    ]);

    const cockpit = buildLiveTaxCockpit({
      year,
      country: countryResolved.code,
      documents: documents.map((d) => ({
        id: d.id,
        year: d.year,
        taxAmount: d.taxAmount,
        taxCategory: d.taxCategory,
        categoryName: d.category?.name ?? null,
        taxRelevantStatus: d.taxRelevantStatus,
        cockpitIncluded: d.cockpitIncluded === true,
        name: d.name,
      })),
      calculatorDraft: user.calculatorDraft,
      steuerklasse: user.steuerklasse,
      deFilingMode: user.deFilingMode,
      spouseIncome: user.spouseIncome,
      numberOfChildren: user.numberOfChildren,
      religion: user.religion,
      partnerReligion: user.partnerReligion,
      hasEmploymentIncome: user.hasEmploymentIncome,
      hasSelfEmployment: user.hasSelfEmployment,
      hasCapitalIncome: user.hasCapitalIncome,
      hasRentalIncome: user.hasRentalIncome,
      isCrossBorder: user.isCrossBorder,
      baseline: baseline
        ? {
            year: baseline.year,
            linesJson: baseline.linesJson,
            pauschalenJson: baseline.pauschalenJson,
            priorTotalsJson: baseline.priorTotalsJson,
            needsReview: baseline.needsReview,
            noticeDe: baseline.noticeDe,
          }
        : null,
    });

    return NextResponse.json({
      cockpit,
      countryResolution: {
        status: countryResolved.status,
        code: countryResolved.code,
        unresolved: countryResolved.unresolved,
        unsupported: countryResolved.unsupported,
      },
    });
  } catch (error) {
    console.error('Cockpit GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
