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
import { resolveCountryNoFallback } from '@/lib/tax/country-rule-registry';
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
 * RUN 2.3: Stage 1 query = consent fields ONLY; country/profile deferred until purpose consent.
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

    // Stage 1: MINIMAL consent fields only — no country, no profile provenance
    const consentUser = await db.user.findUnique({
      where: { id: userId },
      select: {
        profileFieldMeta: true,
      },
    });

    if (!consentUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const consent = parseIntelligenceConsent(consentUser.profileFieldMeta);
    // Purpose-specific checks BEFORE any personal / document / cockpit data access.
    // Do NOT use umbrella hasTaxIntelligenceConsent to load everything.
    const canOptimizer = hasPurposeConsent(consent, 'tax_optimization');
    const canLearn = hasPurposeConsent(consent, 'learning_center');
    const canSim = hasPurposeConsent(consent, 'scenario_simulator');
    const canProfile = hasPurposeConsent(consent, 'personal_tax_profile');
    const anyPersonalTi =
      canOptimizer || canLearn || canSim || canProfile;
    const masterOn = hasTaxIntelligenceConsent(consent);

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
      // Deferred until purpose consent (RUN 2.3)
      countryResolution: null as null | {
        status: string;
        code: string | null;
        unresolved: boolean;
        unsupported: boolean;
      },
      provenance: null as null | {
        flowDe: string;
        pendingReviewCount: number;
        pendingReviewKeys: string[];
        fields: Record<string, unknown>;
      },
      legal,
      features: {
        optimizer: canOptimizer,
        learning: canLearn,
        simulator: canSim,
        personalizedHints: canProfile,
        personalTaxProfile: canProfile,
      },
    };

    if (!anyPersonalTi) {
      return NextResponse.json({
        ...base,
        messageDe:
          'Personal Tax Intelligence ist optional und zweckbezogen. Bitte Einwilligung für die gewünschten Zwecke erteilen — Document Intelligence (Upload/OCR) bleibt ohne Einwilligung nutzbar.',
      });
    }

    // Stage 2: country + profile ONLY after at least one purpose consent
    const needsPersonalProfile = canOptimizer || canProfile || canSim;
    const jurisdictionUser = await db.user.findUnique({
      where: { id: userId },
      select: { country: true, profileFieldMeta: true },
    });
    if (!jurisdictionUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const meta = parseProfileFieldMeta(jurisdictionUser.profileFieldMeta);
    const pendingKeys = listPendingReviewKeys(meta);
    const countryResolved = resolveCountryNoFallback(jurisdictionUser.country);
    base.countryResolution = {
      status: countryResolved.status,
      code: countryResolved.code,
      unresolved: countryResolved.unresolved,
      unsupported: countryResolved.unsupported,
    };
    base.provenance = {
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
    };

    const user = needsPersonalProfile
      ? await db.user.findUnique({
          where: { id: userId },
          select: {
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
          },
        })
      : null;

    // Load documents / cockpit ONLY when a purpose that needs them is granted
    const needsDocs = canOptimizer || canProfile;
    let documents: Array<{
      id: string;
      name: string | null;
      year: number;
      taxAmount: number | null;
      taxCategory: string | null;
      taxRelevantStatus: string | null;
      cockpitIncluded: boolean | null;
      category: { name: string } | null;
    }> = [];
    let cockpit: ReturnType<typeof buildLiveTaxCockpit> | null = null;
    let buckets = emptyBucketTotals();

    if (needsDocs && user) {
      documents = await db.document.findMany({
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

      cockpit = buildLiveTaxCockpit({
        year,
        // No silent DE: pass null when unresolved — cockpit treats honestly
        country: countryResolved.code,
        documents: documents.map((d) => ({
          id: d.id,
          year: d.year,
          taxAmount: d.taxAmount,
          taxCategory: d.taxCategory,
          categoryName: d.category?.name ?? null,
          taxRelevantStatus: d.taxRelevantStatus ?? null,
          cockpitIncluded: d.cockpitIncluded === true,
          name: d.name ?? undefined,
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

      buckets = {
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
    }

    const optimization =
      canOptimizer && user
        ? runOptimizationEngine({
            profile: {
              country: countryResolved.code,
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
              incomeMissing: cockpit?.financeStory.totalIncome == null,
            },
            buckets,
            totalIncome: cockpit?.financeStory.totalIncome ?? null,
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

    const builtBase =
      canSim && user
        ? buildBaseInputFromDraft({
            country: countryResolved.code || jurisdictionUser.country,
            year,
            calculatorDraft: user.calculatorDraft,
            steuerklasse: user.steuerklasse,
            deFilingMode: user.deFilingMode,
            spouseIncome: user.spouseIncome,
          })
        : null;
    const baseCalc = builtBase?.ok ? builtBase.input : null;

    return NextResponse.json({
      ...base,
      profileSummary:
        canProfile && user
          ? {
              name:
                [user.vorname, user.nachname].filter(Boolean).join(' ') || null,
              steuerklasse: user.steuerklasse,
              deFilingMode: user.deFilingMode,
              numberOfChildren: user.numberOfChildren,
              hasEmploymentIncome: user.hasEmploymentIncome,
              hasRentalIncome: user.hasRentalIncome,
              isCrossBorder: user.isCrossBorder,
              pendingReviewCount: pendingKeys.length,
            }
          : null,
      optimization,
      learning,
      simulator:
        canSim && baseCalc
          ? {
              disclaimerDe: SIMULATOR_DISCLAIMER_DE,
              baselineIncome: baseCalc.income,
              baselineTaxWithheld: baseCalc.taxWithheld,
              baselineWerbungskosten:
                baseCalc.deductions.find((d) => d.id === 'werbungskosten')
                  ?.amount ?? 0,
              baselineHomeoffice:
                baseCalc.deductions.find((d) => d.id === 'homeoffice')
                  ?.amount ?? 0,
              jurisdictionUnsupported: false,
            }
          : canSim && builtBase && !builtBase.ok
            ? {
                disclaimerDe: SIMULATOR_DISCLAIMER_DE,
                jurisdictionUnsupported: true,
                reason: builtBase.reason,
                country: builtBase.country,
                messageDe: builtBase.messageDe,
              }
            : null,
      cockpitHref: canProfile || canOptimizer ? '/dashboard#steuer-cockpit' : null,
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

    // Stage 1: consent only
    const consentUser = await db.user.findUnique({
      where: { id: userId },
      select: { profileFieldMeta: true },
    });
    if (!consentUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const consent = parseIntelligenceConsent(consentUser.profileFieldMeta);
    if (!hasPurposeConsent(consent, 'scenario_simulator')) {
      return NextResponse.json(
        {
          error:
            'Szenario-Simulator erfordert Einwilligung (Tax Intelligence + Simulator).',
        },
        { status: 403 }
      );
    }

    // Stage 2: personal draft fields only after simulator consent
    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        calculatorDraft: true,
        steuerklasse: true,
        deFilingMode: true,
        spouseIncome: true,
        country: true,
      },
    });
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const year = parsed.data.year ?? new Date().getFullYear();
    const countryResolved = resolveCountryNoFallback(user.country);
    const built = buildBaseInputFromDraft({
      country: countryResolved.code || user.country,
      year,
      calculatorDraft: user.calculatorDraft,
      steuerklasse: user.steuerklasse,
      deFilingMode: user.deFilingMode,
      spouseIncome: user.spouseIncome,
    });
    if (!built.ok) {
      return NextResponse.json(
        {
          error: built.messageDe,
          reason: built.reason,
          country: built.country,
          jurisdictionUnsupported: true,
        },
        { status: 422 }
      );
    }

    const result = simulateTaxScenario(built.input, {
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
