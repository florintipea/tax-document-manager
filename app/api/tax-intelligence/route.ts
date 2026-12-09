import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUserId } from '@/lib/auth/session';
import { db } from '@/lib/db/client';
import {
  hasPurposeConsent,
  hasTaxIntelligenceConsent,
  parseIntelligenceConsent,
  PURPOSE_LABELS_DE,
  INTELLIGENCE_CONSENT_NOTICE_DE,
} from '@/lib/tax/intelligence-consent';
import {
  listPendingReviewKeys,
  parseProfileFieldMeta,
  provenanceLabelDe,
  PROVENANCE_FLOW_DE,
} from '@/lib/tax/field-provenance';
import {
  emptyBucketTotals,
  runOptimizationEngine,
} from '@/lib/tax/optimization-engine';
import { listLearningCards, LEARNING_DISCLAIMER_DE } from '@/lib/tax/learning-center';
import {
  buildBaseInputFromDraft,
  simulateTaxScenario,
  SIMULATOR_DISCLAIMER_DE,
} from '@/lib/tax/scenario-simulator';
import {
  DOCUMENT_INTELLIGENCE_CORE_DE,
  DSGVO_PROFILING_NOTICE_DE,
  NO_AUTO_ELSTER_DE,
  NO_GUARANTEED_SAVINGS_DE,
  RIGHT_TO_CORRECT_WITHDRAW_DE,
  STBERG_DISCLAIMER_DE,
  TAX_INTELLIGENCE_BANNER_DE,
} from '@/lib/tax/legal-disclaimers';
import { buildLiveTaxCockpit } from '@/lib/tax/live-cockpit';

const simulateSchema = z.object({
  action: z.literal('simulate'),
  income: z.number().min(0).optional(),
  werbungskosten: z.number().min(0).optional(),
  homeoffice: z.number().min(0).optional(),
  taxWithheld: z.number().min(0).optional(),
  year: z.number().int().min(2020).max(2035).optional(),
});

/**
 * GET /api/tax-intelligence — consent status + gated Tax Intelligence payload
 * POST /api/tax-intelligence { action: 'simulate', ... } — scenario simulator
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
        vorname: true,
        nachname: true,
        profileFieldMeta: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const consent = parseIntelligenceConsent(user.profileFieldMeta);
    const masterOn = hasTaxIntelligenceConsent(consent);
    const meta = parseProfileFieldMeta(user.profileFieldMeta);
    const pendingKeys = listPendingReviewKeys(meta);

    const legal = {
      bannerDe: TAX_INTELLIGENCE_BANNER_DE,
      documentCoreDe: DOCUMENT_INTELLIGENCE_CORE_DE,
      stbergDe: STBERG_DISCLAIMER_DE,
      noGuaranteedSavingsDe: NO_GUARANTEED_SAVINGS_DE,
      noAutoElsterDe: NO_AUTO_ELSTER_DE,
      dsgvoProfilingDe: DSGVO_PROFILING_NOTICE_DE,
      rightToCorrectWithdrawDe: RIGHT_TO_CORRECT_WITHDRAW_DE,
      consentNoticeDe: INTELLIGENCE_CONSENT_NOTICE_DE,
    };

    const base = {
      year,
      consent,
      purposeLabelsDe: PURPOSE_LABELS_DE,
      taxIntelligenceEnabled: masterOn,
      legal,
      provenance: {
        flowDe: PROVENANCE_FLOW_DE,
        pendingReviewCount: pendingKeys.length,
        pendingReviewKeys: pendingKeys,
        fields: Object.fromEntries(
          Object.entries(meta).map(([k, v]) => [
            k,
            {
              status: v.status,
              trust: v.trust,
              year: v.year ?? null,
              source: v.source ?? null,
              labelDe: provenanceLabelDe(v),
              needsReview: v.needsReview,
            },
          ])
        ),
      },
    };

    if (!masterOn) {
      return NextResponse.json({
        ...base,
        features: {
          optimizer: false,
          learning: false,
          simulator: false,
          personalizedHints: false,
          personalTaxProfile: false,
        },
        messageDe:
          'Personal Tax Intelligence ist optional. Bitte Einwilligung erteilen — Document Intelligence (Upload/OCR) bleibt ohne Einwilligung nutzbar.',
      });
    }

    const documents = await db.document.findMany({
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
    });

    const cockpit = buildLiveTaxCockpit({
      year,
      country: user.country || 'DE',
      documents: documents.map((d) => ({
        id: d.id,
        year: d.year,
        taxAmount: d.taxAmount,
        taxCategory: d.taxCategory,
        categoryName: d.category?.name ?? null,
        taxRelevantStatus: d.taxRelevantStatus,
        cockpitIncluded: d.cockpitIncluded,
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
    });

    const buckets = {
      ...emptyBucketTotals(),
      werbungskosten: cockpit.deductionTotals.werbungskosten,
      sonderausgaben: cockpit.deductionTotals.sonderausgaben,
      aussergewoehnlicheBelastungen:
        cockpit.deductionTotals.aussergewoehnlicheBelastungen,
      vorsorge: cockpit.deductionTotals.vorsorge,
      haushaltsnahe: cockpit.deductionTotals.haushaltsnahe,
      handwerker: cockpit.deductionTotals.handwerker,
      kinderbetreuung: cockpit.deductionTotals.kinderbetreuung,
      vermietung: cockpit.deductionTotals.vermietung,
      spenden: cockpit.deductionTotals.spenden,
    };

    const canOptimizer = hasPurposeConsent(consent, 'tax_optimization');
    const canLearn = hasPurposeConsent(consent, 'learning_center');
    const canSim = hasPurposeConsent(consent, 'scenario_simulator');
    const canProfile = hasPurposeConsent(consent, 'personal_tax_profile');

    const optimization = canOptimizer
      ? runOptimizationEngine({
          profile: {
            country: user.country,
            hasEmploymentIncome: user.hasEmploymentIncome,
            hasSelfEmployment: user.hasSelfEmployment,
            hasCapitalIncome: user.hasCapitalIncome,
            hasRentalIncome: user.hasRentalIncome,
            isCrossBorder: user.isCrossBorder,
            numberOfChildren: user.numberOfChildren,
            deFilingMode: user.deFilingMode,
            steuerklasse: user.steuerklasse,
            religion: user.religion,
            partnerReligion: user.partnerReligion,
            incomeMissing: cockpit.financeStory.totalIncome == null,
          },
          buckets,
          totalIncome: cockpit.financeStory.totalIncome,
          confirmedDocCount: documents.filter(
            (d) => d.taxRelevantStatus === 'relevant'
          ).length,
          unclearDocCount: documents.filter(
            (d) => d.taxRelevantStatus === 'unclear'
          ).length,
          year,
        })
      : null;

    const learning = canLearn
      ? { disclaimerDe: LEARNING_DISCLAIMER_DE, cards: listLearningCards() }
      : null;

    const baseCalc = buildBaseInputFromDraft({
      country: user.country,
      year,
      calculatorDraft: user.calculatorDraft,
      steuerklasse: user.steuerklasse,
      deFilingMode: user.deFilingMode,
      spouseIncome: user.spouseIncome,
    });

    return NextResponse.json({
      ...base,
      features: {
        optimizer: canOptimizer,
        learning: canLearn,
        simulator: canSim,
        personalizedHints: canProfile,
        personalTaxProfile: canProfile,
      },
      profileSummary: {
        name: [user.vorname, user.nachname].filter(Boolean).join(' ') || null,
        steuerklasse: user.steuerklasse,
        deFilingMode: user.deFilingMode,
        numberOfChildren: user.numberOfChildren,
        hasEmploymentIncome: user.hasEmploymentIncome,
        hasRentalIncome: user.hasRentalIncome,
        isCrossBorder: user.isCrossBorder,
        pendingReviewCount: pendingKeys.length,
      },
      optimization,
      learning,
      simulator: canSim
        ? {
            disclaimerDe: SIMULATOR_DISCLAIMER_DE,
            baselineIncome: baseCalc.income,
            baselineTaxWithheld: baseCalc.taxWithheld,
            baselineWerbungskosten:
              baseCalc.deductions.find((d) => d.id === 'werbungskosten')
                ?.amount ?? 0,
            baselineHomeoffice:
              baseCalc.deductions.find((d) => d.id === 'homeoffice')?.amount ??
              0,
          }
        : null,
      cockpitHref: '/dashboard#steuer-cockpit',
      settingsHref: '/settings',
    });
  } catch (error) {
    console.error('Tax intelligence GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = simulateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    }

    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        calculatorDraft: true,
        steuerklasse: true,
        deFilingMode: true,
        spouseIncome: true,
        country: true,
        profileFieldMeta: true,
      },
    });
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const consent = parseIntelligenceConsent(user.profileFieldMeta);
    if (!hasPurposeConsent(consent, 'scenario_simulator')) {
      return NextResponse.json(
        {
          error:
            'Szenario-Simulator erfordert Einwilligung (Tax Intelligence + Simulator).',
        },
        { status: 403 }
      );
    }

    const year = parsed.data.year ?? new Date().getFullYear();
    const base = buildBaseInputFromDraft({
      country: user.country,
      year,
      calculatorDraft: user.calculatorDraft,
      steuerklasse: user.steuerklasse,
      deFilingMode: user.deFilingMode,
      spouseIncome: user.spouseIncome,
    });

    const result = simulateTaxScenario(base, {
      income: parsed.data.income,
      werbungskosten: parsed.data.werbungskosten,
      homeoffice: parsed.data.homeoffice,
      taxWithheld: parsed.data.taxWithheld,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error('Tax intelligence simulate error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
