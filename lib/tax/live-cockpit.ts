/**
 * Live personal tax cockpit — unofficial draft view.
 * Aggregates by country deductible buckets with short legal caveats.
 * Hilfsmittel / unverbindliche Schätzung — KEINE Steuerberatung, KEIN Bescheid, KEIN Auto-Submit.
 */

import {
  calculateCountryTax,
  type DeductionInput,
  type TaxCalculationInput,
} from '@/lib/tax/calculator';
import { isConfirmedTaxRelevant } from '@/lib/documents/tax-relevance';
import {
  DEDUCTIBLE_BUCKET_CAVEATS_DE,
  DEDUCTIBLE_BUCKET_LABELS_DE,
  getDeductibleCatalog,
  isExpenseDeductibleBucket,
  matchDeductibleBucket,
  type DeductibleBucketId,
} from '@/lib/tax/deductible-catalog';
import {
  buildDeductibleLimitHint,
  DE_BUCKET_LIMIT_RULES,
  type DeductibleLimitHint,
} from '@/lib/tax/deductible-limits';
import {
  buildCockpitPotentialTips,
  type CockpitPotentialTip,
} from '@/lib/tax/cockpit-potential-tips';
import {
  VIRTUAL_BESCHEID_NOTICE_DE,
  type VirtualBescheidLine,
  type VirtualBescheidPauschalen,
  type VirtualBescheidPriorTotals,
} from '@/lib/tax/virtual-bescheid';

export const COCKPIT_DISCLAIMER_DE =
  'Virtuelle Vorschau (unverbindlich) — Hilfsmittel / unverbindliche Schätzung. Typischerweise abziehbar / bitte prüfen / abhängig von Voraussetzungen. Keine Steuerberatung, kein offizieller Bescheid, kein ELSTER-Auto-Submit. App hilft, legal möglichst viel zu nutzen — ohne Garantie auf Ersparnis.';

export type { CockpitPotentialTip };
export interface CockpitDocInput {
  id: string;
  year: number;
  taxAmount: number | null;
  taxCategory: string | null;
  categoryName?: string | null;
  taxRelevantStatus: string | null;
  cockpitIncluded: boolean;
  name?: string;
}

export interface CockpitContribution {
  documentId: string;
  name: string;
  amount: number;
  category: string | null;
  deductibleBucket: DeductibleBucketId;
  included: boolean;
  status: string;
}

export interface CockpitDeductibleBucketRow {
  bucket: DeductibleBucketId;
  labelDe: string;
  amount: number;
  caveatDe: string | null;
  docCount: number;
  /** Bottom legal-limit / rule hint for this bucket */
  limitHint: DeductibleLimitHint | null;
}

/** Steuerprofil-driven finance story (all figures unverbindlich) */
export interface CockpitFinanceStory {
  /** Total income from Steuerprofil / Rechner-Entwurf (+ spouse if zusammen) */
  totalIncome: number | null;
  incomeSource: 'profile_draft' | 'missing';
  /** Geschätzte Steuerlast (Einkommen + Steuerklasse + Profil) */
  estimatedTaxDue: number | null;
  /** Lohnsteuer / Vorauszahlungen already withheld or paid */
  taxAlreadyPaid: number;
  taxPaidSource: 'belege' | 'draft' | 'mixed' | 'none';
  /** Positive ≈ Erstattung-Orientierung, negative ≈ Nachzahlung-Orientierung */
  refundOrOwedOrientation: number | null;
  /** Rough tax savings from confirmed Belege vs. Pauschalen-only baseline */
  estimatedBelegTaxSavings: number | null;
  /** §35a tax-credit orientation included in beleg savings */
  section35aCreditEstimate: number;
  marginalRatePercent: number | null;
  steuerklasse: string | null;
  deFilingMode: string | null;
  numberOfChildren: number;
  religion: string | null;
  hasRentalIncome: boolean;
  hasEmploymentIncome: boolean;
}

export interface LiveTaxCockpit {
  year: number;
  country: string;
  catalogCompleteness: string;
  incompleteNoticeDe: string | null;
  disclaimerDe: string;
  baselineNoticeDe: string | null;
  /** @deprecated prefer financeStory.estimatedTaxDue */
  estimatedTaxLiability: number | null;
  estimatedPayments: number;
  estimatedReductions: number;
  pauschalenTotal: number;
  financeStory: CockpitFinanceStory;
  /** Further legal possibilities when potential not exhausted */
  potentialTips: CockpitPotentialTip[];
  deductionTotals: {
    werbungskosten: number;
    sonderausgaben: number;
    aussergewoehnlicheBelastungen: number;
    vorsorge: number;
    haushaltsnahe: number;
    handwerker: number;
    kinderbetreuung: number;
    vermietung: number;
    spenden: number;
    other: number;
    total: number;
  };
  deductibleBuckets: CockpitDeductibleBucketRow[];
  buckets: {
    relevantConfirmed: number;
    unclear: number;
    notRelevant: number;
  };
  contributions: CockpitContribution[];
  baseline: {
    year: number | null;
    lines: VirtualBescheidLine[];
    pauschalen: VirtualBescheidPauschalen;
    priorTotals: VirtualBescheidPriorTotals;
    needsReview: boolean;
  } | null;
  calculatorUsed: boolean;
  checkRequired: true;
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
}

function parseDraft(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw);
    return o && typeof o === 'object' ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function buildLiveTaxCockpit(input: {
  year: number;
  country?: string | null;
  documents: CockpitDocInput[];
  calculatorDraft?: string | null;
  steuerklasse?: string | null;
  deFilingMode?: string | null;
  spouseIncome?: number | null;
  numberOfChildren?: number | null;
  religion?: string | null;
  partnerReligion?: string | null;
  hasEmploymentIncome?: boolean | null;
  hasSelfEmployment?: boolean | null;
  hasCapitalIncome?: boolean | null;
  hasRentalIncome?: boolean | null;
  isCrossBorder?: boolean | null;
  baseline?: {
    year: number;
    linesJson: string;
    pauschalenJson: string;
    priorTotalsJson: string;
    needsReview: boolean;
    noticeDe: string | null;
  } | null;
}): LiveTaxCockpit {
  const catalog = getDeductibleCatalog(input.country);
  const draftRaw = parseDraft(input.calculatorDraft ?? null);
  // Honor autofill year — ignore draft seeded for a different orientation year
  const draftMeta =
    draftRaw?.autofillMeta &&
    typeof draftRaw.autofillMeta === 'object' &&
    !Array.isArray(draftRaw.autofillMeta)
      ? (draftRaw.autofillMeta as Record<string, unknown>)
      : null;
  const draftYear =
    typeof draftMeta?.year === 'number' && Number.isFinite(draftMeta.year)
      ? draftMeta.year
      : null;
  const draft =
    draftRaw && (draftYear == null || draftYear === input.year)
      ? draftRaw
      : null;

  const statusBuckets = { relevantConfirmed: 0, unclear: 0, notRelevant: 0 };
  let estimatedPaymentsFromDocs = 0;
  let estimatedReductions = 0;
  const byBucket = new Map<
    DeductibleBucketId,
    { amount: number; docCount: number }
  >();
  const contributions: CockpitContribution[] = [];

  for (const doc of input.documents) {
    if (doc.year !== input.year) continue;
    const status = doc.taxRelevantStatus || 'unclear';
    if (status === 'relevant') statusBuckets.relevantConfirmed += 1;
    else if (status === 'not_relevant') statusBuckets.notRelevant += 1;
    else statusBuckets.unclear += 1;

    const amount =
      doc.taxAmount != null && Number.isFinite(doc.taxAmount)
        ? Math.abs(doc.taxAmount)
        : 0;

    const match = matchDeductibleBucket({
      country: catalog.country,
      fileName: doc.name,
      categoryName: doc.categoryName,
      taxCategory: doc.taxCategory,
    });

    const include =
      isConfirmedTaxRelevant(status) &&
      doc.cockpitIncluded &&
      amount > 0;

    contributions.push({
      documentId: doc.id,
      name: doc.name || doc.id,
      amount,
      category: doc.taxCategory || doc.categoryName || null,
      deductibleBucket: match.bucket,
      included: include,
      status,
    });

    if (!include) continue;

    if (match.kind === 'tax_payment') {
      estimatedPaymentsFromDocs += amount;
    } else if (match.kind === 'income') {
      // income feeds calculator path; not a deduction bucket total
    } else if (isExpenseDeductibleBucket(match.bucket)) {
      const row = byBucket.get(match.bucket) || { amount: 0, docCount: 0 };
      row.amount = round2(row.amount + amount);
      row.docCount += 1;
      byBucket.set(match.bucket, row);
    } else {
      estimatedReductions += amount;
    }
  }

  // Draft soft overlay for empty DE buckets
  if (draft && catalog.country === 'DE') {
    const ensure = (bucket: DeductibleBucketId, value: number) => {
      if (value <= 0) return;
      const cur = byBucket.get(bucket);
      if (!cur || cur.amount <= 0) {
        byBucket.set(bucket, {
          amount: round2(value),
          docCount: cur?.docCount || 0,
        });
      }
    };
    ensure('werbungskosten', num(draft.werbungskosten));
    ensure('sonderausgaben', num(draft.sonderausgaben));
    ensure(
      'aussergewoehnliche_belastungen',
      num(
        draft.aussergewoehnlicheBelastungen ??
          draft.außergewöhnlicheBelastungen ??
          draft.agb
      )
    );
  }

  const draftTaxWithheld = draft
    ? num(draft.taxWithheld ?? draft.lohnsteuer)
    : 0;
  const draftVoraus = draft?.vorauszahlungen
    ? num((draft.vorauszahlungen as { q1?: unknown }).q1) +
      num((draft.vorauszahlungen as { q2?: unknown }).q2) +
      num((draft.vorauszahlungen as { q3?: unknown }).q3) +
      num((draft.vorauszahlungen as { q4?: unknown }).q4)
    : 0;

  let estimatedPayments = estimatedPaymentsFromDocs;
  let taxPaidSource: CockpitFinanceStory['taxPaidSource'] = 'none';
  if (estimatedPaymentsFromDocs > 0 && (draftTaxWithheld > 0 || draftVoraus > 0)) {
    // Prefer documented payments; draft fills gap if docs lower
    const draftPaid = round2(draftTaxWithheld + draftVoraus);
    if (draftPaid > estimatedPayments) {
      estimatedPayments = draftPaid;
      taxPaidSource = 'mixed';
    } else {
      taxPaidSource = 'belege';
    }
  } else if (estimatedPaymentsFromDocs > 0) {
    taxPaidSource = 'belege';
  } else if (draftTaxWithheld > 0 || draftVoraus > 0) {
    estimatedPayments = round2(draftTaxWithheld + draftVoraus);
    taxPaidSource = 'draft';
  }

  // Prior-year Bescheid totals as orientation when current-year payments missing
  if (estimatedPayments <= 0 && input.baseline?.priorTotalsJson) {
    try {
      const pt = JSON.parse(input.baseline.priorTotalsJson || '{}') as Record<
        string,
        unknown
      >;
      const fromBaseline = round2(
        num(pt.lohnsteuer) +
          num(pt.vorauszahlungen) +
          num(pt.kirchensteuer) +
          num(pt.solidaritaetszuschlag)
      );
      if (fromBaseline > 0) {
        estimatedPayments = fromBaseline;
        taxPaidSource = 'draft';
      }
    } catch {
      /* ignore */
    }
  }

  let profileIncome = 0;
  if (draft) {
    profileIncome = num(draft.employmentIncome ?? draft.brutto ?? draft.income);
    if (
      input.deFilingMode === 'zusammen' &&
      num(input.spouseIncome ?? draft.spouseIncome) > 0
    ) {
      profileIncome = round2(
        profileIncome + num(input.spouseIncome ?? draft.spouseIncome)
      );
    }
  } else if (input.baseline?.priorTotalsJson && profileIncome <= 0) {
    try {
      const pt = JSON.parse(input.baseline.priorTotalsJson || '{}') as Record<
        string,
        unknown
      >;
      const fromPrior =
        num(pt.bruttoArbeitslohn) || num(pt.summeEinkuenfte) || 0;
      if (fromPrior > 0) {
        profileIncome = round2(fromPrior);
      }
    } catch {
      /* ignore */
    }
  }

  const pick = (id: DeductibleBucketId) => byBucket.get(id)?.amount || 0;
  const wk = pick('werbungskosten');
  const sa = pick('sonderausgaben');
  const agb = pick('aussergewoehnliche_belastungen');
  const vorsorge = pick('vorsorge');
  const haushaltsnahe = pick('haushaltsnahe_dienstleistungen');
  const handwerker = pick('handwerkerleistungen');
  const kinderbetreuung = pick('kinderbetreuung');
  const vermietung = pick('vermietung_verpachtung');
  const spenden = pick('spenden');

  const deductibleBuckets: CockpitDeductibleBucketRow[] = Array.from(
    byBucket.entries()
  )
    .map(([bucket, v]) => ({
      bucket,
      labelDe: DEDUCTIBLE_BUCKET_LABELS_DE[bucket],
      amount: v.amount,
      caveatDe: DEDUCTIBLE_BUCKET_CAVEATS_DE[bucket] || null,
      docCount: v.docCount,
      limitHint: buildDeductibleLimitHint({
        bucket,
        country: catalog.country,
        currentAmount: 0,
        priorBucketTotal: v.amount,
        totalIncome: profileIncome > 0 ? profileIncome : null,
        deFilingMode: input.deFilingMode,
        numberOfChildren: input.numberOfChildren,
      }),
    }))
    .sort((a, b) => b.amount - a.amount);

  const other =
    pick('other_deductible') +
    deductibleBuckets
      .filter(
        (b) =>
          ![
            'werbungskosten',
            'sonderausgaben',
            'aussergewoehnliche_belastungen',
            'vorsorge',
            'haushaltsnahe_dienstleistungen',
            'handwerkerleistungen',
            'kinderbetreuung',
            'vermietung_verpachtung',
            'spenden',
          ].includes(b.bucket)
      )
      .reduce((s, b) => s + b.amount, 0);

  const kids = Math.max(0, input.numberOfChildren ?? 0);
  const churchMember =
    (input.religion != null && input.religion !== 'keine') ||
    (input.partnerReligion != null && input.partnerReligion !== 'keine');

  let estimatedTaxLiability: number | null = null;
  let calculatorUsed = false;
  let marginalRatePercent: number | null = null;
  let estimatedBelegTaxSavings: number | null = null;
  let refundOrOwedOrientation: number | null = null;
  const section35aCreditEstimate = estimateSection35aCredit(
    haushaltsnahe,
    handwerker
  );

  const primaryIncome = draft
    ? num(draft.employmentIncome ?? draft.brutto ?? draft.income)
    : 0;

  if (catalog.country === 'DE' && primaryIncome > 0) {
    try {
      const steuerklasse =
        (input.steuerklasse as TaxCalculationInput['steuerklasse']) || 'I';
      const deFilingMode =
        (input.deFilingMode as TaxCalculationInput['deFilingMode']) ||
        'einzel';
      const spouseIncome = num(input.spouseIncome ?? draft?.spouseIncome);
      const taxWithheld = Math.max(estimatedPayments, draftTaxWithheld);

      const belegDeductions = buildDeductionsFromBuckets({
        wk,
        sa: round2(sa + spenden),
        agb,
        vorsorge,
        kinderbetreuung,
        kids,
        churchMember,
        draft,
      });

      const baselineDeductions = buildPauschalenOnlyDeductions({
        hasEmployment: input.hasEmploymentIncome !== false,
        churchMember,
        kids,
      });

      const calcWithBelege = calculateCountryTax({
        country: 'DE',
        year: input.year,
        income: primaryIncome,
        taxWithheld,
        deductions: belegDeductions,
        steuerklasse,
        deFilingMode,
        spouseIncome: deFilingMode === 'zusammen' ? spouseIncome : undefined,
        spouseTaxWithheld: num(draft?.spouseTaxWithheld) || undefined,
        vorauszahlungen: draft?.vorauszahlungen as TaxCalculationInput['vorauszahlungen'],
        rental:
          input.hasRentalIncome && vermietung > 0
            ? {
                enabled: true,
                grossRent: 0,
                operatingCosts: vermietung,
              }
            : undefined,
      });

      const calcBaseline = calculateCountryTax({
        country: 'DE',
        year: input.year,
        income: primaryIncome,
        taxWithheld,
        deductions: baselineDeductions,
        steuerklasse,
        deFilingMode,
        spouseIncome: deFilingMode === 'zusammen' ? spouseIncome : undefined,
      });

      estimatedTaxLiability = round2(
        Math.max(0, calcWithBelege.taxOwed - section35aCreditEstimate)
      );
      marginalRatePercent = calcWithBelege.marginalRate;
      calculatorUsed = true;
      refundOrOwedOrientation = round2(
        taxWithheld - estimatedTaxLiability
      );

      const savingsFromIncomeDeductions = Math.max(
        0,
        calcBaseline.taxOwed - calcWithBelege.taxOwed
      );
      estimatedBelegTaxSavings = round2(
        savingsFromIncomeDeductions + section35aCreditEstimate
      );
    } catch {
      calculatorUsed = false;
    }
  }

  let baseline: LiveTaxCockpit['baseline'] = null;
  let baselineNoticeDe: string | null = null;
  if (input.baseline) {
    try {
      baseline = {
        year: input.baseline.year,
        lines: JSON.parse(input.baseline.linesJson || '[]'),
        pauschalen: JSON.parse(input.baseline.pauschalenJson || '{}'),
        priorTotals: JSON.parse(input.baseline.priorTotalsJson || '{}'),
        needsReview: input.baseline.needsReview,
      };
      baselineNoticeDe =
        input.baseline.noticeDe || VIRTUAL_BESCHEID_NOTICE_DE;
    } catch {
      baseline = null;
    }
  }

  const pauschalenTotal =
    num(baseline?.pauschalen?.arbeitnehmerPauschbetrag) +
    num(baseline?.pauschalen?.sonderausgabenPauschbetrag) +
    num(baseline?.pauschalen?.sparerpauschbetrag);

  const expenseTotal = deductibleBuckets
    .filter((b) => isExpenseDeductibleBucket(b.bucket))
    .reduce((s, b) => s + b.amount, 0);

  const financeStory: CockpitFinanceStory = {
    totalIncome: profileIncome > 0 ? round2(profileIncome) : null,
    incomeSource: profileIncome > 0 ? 'profile_draft' : 'missing',
    estimatedTaxDue: estimatedTaxLiability,
    taxAlreadyPaid: round2(estimatedPayments),
    taxPaidSource,
    refundOrOwedOrientation,
    estimatedBelegTaxSavings,
    section35aCreditEstimate: round2(section35aCreditEstimate),
    marginalRatePercent,
    steuerklasse: input.steuerklasse || null,
    deFilingMode: input.deFilingMode || null,
    numberOfChildren: kids,
    religion: input.religion || null,
    hasRentalIncome: Boolean(input.hasRentalIncome),
    hasEmploymentIncome: input.hasEmploymentIncome !== false,
  };

  const potentialTips = buildCockpitPotentialTips({
    profile: {
      country: catalog.country,
      hasEmploymentIncome: input.hasEmploymentIncome,
      hasSelfEmployment: input.hasSelfEmployment,
      hasCapitalIncome: input.hasCapitalIncome,
      hasRentalIncome: input.hasRentalIncome,
      isCrossBorder: input.isCrossBorder,
      numberOfChildren: kids,
      deFilingMode: input.deFilingMode,
      steuerklasse: input.steuerklasse,
      religion: input.religion,
      partnerReligion: input.partnerReligion,
      incomeMissing: profileIncome <= 0,
    },
    buckets: {
      werbungskosten: round2(wk),
      sonderausgaben: round2(sa),
      aussergewoehnlicheBelastungen: round2(agb),
      vorsorge: round2(vorsorge),
      haushaltsnahe: round2(haushaltsnahe),
      handwerker: round2(handwerker),
      kinderbetreuung: round2(kinderbetreuung),
      vermietung: round2(vermietung),
      spenden: round2(spenden),
      other: round2(other),
    },
    totalIncome: financeStory.totalIncome,
    confirmedDocCount: statusBuckets.relevantConfirmed,
    unclearDocCount: statusBuckets.unclear,
  });

  return {
    year: input.year,
    country: catalog.country,
    catalogCompleteness: catalog.completeness,
    incompleteNoticeDe: catalog.incompleteNoticeDe,
    disclaimerDe: COCKPIT_DISCLAIMER_DE,
    baselineNoticeDe,
    estimatedTaxLiability,
    estimatedPayments: round2(estimatedPayments),
    estimatedReductions: round2(estimatedReductions),
    pauschalenTotal: round2(pauschalenTotal),
    financeStory,
    potentialTips,
    deductionTotals: {
      werbungskosten: round2(wk),
      sonderausgaben: round2(sa),
      aussergewoehnlicheBelastungen: round2(agb),
      vorsorge: round2(vorsorge),
      haushaltsnahe: round2(haushaltsnahe),
      handwerker: round2(handwerker),
      kinderbetreuung: round2(kinderbetreuung),
      vermietung: round2(vermietung),
      spenden: round2(spenden),
      other: round2(other),
      total: round2(expenseTotal),
    },
    deductibleBuckets,
    buckets: statusBuckets,
    contributions: contributions
      .filter((c) => c.amount > 0 || c.status === 'unclear')
      .slice(0, 40),
    baseline,
    calculatorUsed,
    checkRequired: true,
  };
}

function estimateSection35aCredit(
  haushaltsnahe: number,
  handwerker: number
): number {
  const hhRule = DE_BUCKET_LIMIT_RULES.haushaltsnahe_dienstleistungen;
  const hwRule = DE_BUCKET_LIMIT_RULES.handwerkerleistungen;
  const hhCap = hhRule?.taxCreditCapEur ?? 4000;
  const hwCap = hwRule?.taxCreditCapEur ?? 1200;
  // Orientation: 20 % of labour costs, capped — unverbindlich
  const hhCredit = Math.min(haushaltsnahe * 0.2, hhCap);
  const hwCredit = Math.min(handwerker * 0.2, hwCap);
  return round2(Math.max(0, hhCredit) + Math.max(0, hwCredit));
}

function buildDeductionsFromBuckets(opts: {
  wk: number;
  sa: number;
  agb: number;
  vorsorge: number;
  kinderbetreuung: number;
  kids: number;
  churchMember: boolean;
  draft: Record<string, unknown> | null;
}): DeductionInput[] {
  const wkPausch =
    DE_BUCKET_LIMIT_RULES.werbungskosten?.pauschbetragEur ?? 1230;
  const wkAmount = Math.max(opts.wk, wkPausch);
  const saAmount = Math.max(
    opts.sa,
    num(opts.draft?.sonderausgaben),
    DE_BUCKET_LIMIT_RULES.sonderausgaben?.pauschbetragEur ?? 36
  );
  const kinderFrac =
    DE_BUCKET_LIMIT_RULES.kinderbetreuung?.deductibleFraction ?? 2 / 3;
  const kinderCap =
    (DE_BUCKET_LIMIT_RULES.kinderbetreuung?.absoluteCapEur ?? 4000) *
    Math.max(1, opts.kids || 1);
  const kinderDeductible = Math.min(
    opts.kinderbetreuung * kinderFrac,
    kinderCap
  );

  const list: DeductionInput[] = [
    { id: 'werbungskosten', enabled: true, amount: round2(wkAmount) },
    { id: 'sonderausgaben', enabled: saAmount > 0, amount: round2(saAmount) },
    {
      id: 'aussergewoehnliche_belastungen',
      enabled: opts.agb > 0,
      amount: round2(opts.agb),
    },
    {
      id: 'vorsorgeaufwendungen',
      enabled: opts.vorsorge > 0,
      amount: round2(opts.vorsorge),
    },
  ];

  if (kinderDeductible > 0) {
    // Fold into sonderausgaben-style amount already partially counted; keep AGB separate
    const saRow = list.find((d) => d.id === 'sonderausgaben');
    if (saRow) {
      saRow.amount = round2(saRow.amount + kinderDeductible);
      saRow.enabled = true;
    }
  }

  if (opts.churchMember) {
    list.push({ id: 'kirchensteuer', enabled: true, amount: 0 });
  }

  if (opts.kids > 0) {
    list.push({
      id: 'kinderfreibetrag',
      enabled: true,
      amount: opts.kids,
    });
  }

  // Draft homeoffice / entfernung if present and not already in WK docs
  const homeoffice = num(opts.draft?.homeoffice);
  if (homeoffice > 0) {
    list.push({ id: 'homeoffice', enabled: true, amount: round2(homeoffice) });
  }
  const entfernung = num(
    opts.draft?.entfernungspauschale ?? opts.draft?.commuting
  );
  if (entfernung > 0) {
    list.push({
      id: 'entfernungspauschale',
      enabled: true,
      amount: round2(entfernung),
    });
  }

  return list;
}

function buildPauschalenOnlyDeductions(opts: {
  hasEmployment: boolean;
  churchMember: boolean;
  kids: number;
}): DeductionInput[] {
  const wkPausch =
    DE_BUCKET_LIMIT_RULES.werbungskosten?.pauschbetragEur ?? 1230;
  const saPausch =
    DE_BUCKET_LIMIT_RULES.sonderausgaben?.pauschbetragEur ?? 36;
  const list: DeductionInput[] = [
    {
      id: 'werbungskosten',
      enabled: opts.hasEmployment,
      amount: opts.hasEmployment ? wkPausch : 0,
    },
    { id: 'sonderausgaben', enabled: true, amount: saPausch },
  ];
  if (opts.churchMember) {
    list.push({ id: 'kirchensteuer', enabled: true, amount: 0 });
  }
  if (opts.kids > 0) {
    list.push({
      id: 'kinderfreibetrag',
      enabled: true,
      amount: opts.kids,
    });
  }
  return list;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
