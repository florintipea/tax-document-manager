/**
 * Aggregates real user tax/finance data for the dashboard charts.
 * Never invents numbers — missing sources yield null / empty series.
 * Document amounts are Hilfsmittel (extracted Beleg sums), not final tax liability.
 */

import {
  calculateCountryTax,
  createDefaultDeductions,
  type DeductionInput,
  type OptimizationHint,
  type TaxCalculationInput,
} from '@/lib/tax/calculator';
import {
  normalizeCalculatorCountry,
  type Steuerklasse,
  type TaxCountryCode,
} from '@/lib/tax/country-config';
import {
  categoryLabelForBreakdown,
  classifyDocumentAmount,
  type DocumentAmountKind,
} from '@/lib/dashboard/document-amount-kind';
import {
  bescheidFieldsToReceiptParts,
  type BescheidAmountField,
} from '@/lib/tax/bescheid-amounts';

export interface YearTotals {
  year: number;
  income: number;
  expenses: number;
  tax: number | null;
  hasIncomeOrExpenses: boolean;
  sources: string[];
}

export interface MonthlyPoint {
  month: number; // 1–12
  income: number;
  expenses: number;
  tax: number | null;
  /** Quarterly Vorauszahlung from calculator draft (Q1→Mar, Q2→Jun, …) */
  vorauszahlung: number | null;
  hasData: boolean;
}

export interface ReceiptCategoryTotal {
  category: string;
  kind: DocumentAmountKind;
  amount: number;
}

export interface ReceiptYearTotal {
  year: number;
  income: number;
  expenses: number;
  taxPayments: number;
  unclassified: number;
  total: number;
}

/** Extracted Beleg amounts — Hilfsmittel, not Steuerschuld */
export interface ReceiptBreakdown {
  total: number;
  income: number;
  expenses: number;
  taxPayments: number;
  unclassified: number;
  byYear: ReceiptYearTotal[];
  byCategory: ReceiptCategoryTotal[];
  documentCountWithAmount: number;
}

export interface DashboardTip {
  id: string;
  labelKey: string;
  descriptionKey: string;
  href: string;
  estimatedSavingsEur: number | null;
  source: 'static' | 'optimizer';
}

export interface FinanceOverview {
  currentYear: number;
  pie: {
    income: number;
    expenses: number;
    tax: number | null;
    hasData: boolean;
    sources: string[];
  };
  monthly: MonthlyPoint[];
  yearly: YearTotals[];
  /** Sum of extracted document taxAmount fields, classified — not final liability */
  receipts: ReceiptBreakdown;
  /** Present when calculator draft has quarterly Vorauszahlungen */
  vorauszahlungen: {
    q1: number;
    q2: number;
    q3: number;
    q4: number;
    total: number;
    source: 'calculator_draft';
  } | null;
  tips: DashboardTip[];
  empty: {
    noFinanceData: boolean;
    suggestUpload: boolean;
    suggestProfile: boolean;
    suggestCalculator: boolean;
  };
}

interface TaxLineRow {
  year: number;
  kind: string;
  amount: number;
  createdAt?: Date;
  updatedAt?: Date;
}

interface RentalRow {
  year: number;
  grossRent: number;
  operatingCosts: number;
  werbungskosten: number;
  afaAmount: number | null;
}

interface GrenzRow {
  year: number;
  enabled: boolean;
  foreignEmploymentIncome: number;
  foreignWithholdingTax: number;
}

export interface DocRow {
  year: number;
  date: Date;
  taxAmount: number | null;
  isTaxRelevant: boolean;
  /** Gate: only "relevant" counts in totals; unclear/not_relevant are separate */
  taxRelevantStatus?: string | null;
  taxCategory: string | null;
  categoryName?: string | null;
  fileName?: string | null;
  taxLineKind?: 'income' | 'expense' | 'tax_payment' | null;
  taxLineCategory?: string | null;
  /** Distinct Bescheid line amounts when extracted — prefer over single taxAmount */
  bescheidAmounts?: BescheidAmountField[] | null;
  /** Provisional calendar year without content evidence — exclude tiny junk rows */
  yearNeedsReview?: boolean | null;
}

function docIsConfirmedRelevant(doc: DocRow): boolean {
  if (doc.taxRelevantStatus != null) {
    return doc.taxRelevantStatus === 'relevant';
  }
  // Legacy rows without status field
  return doc.isTaxRelevant === true;
}

interface UserFinanceContext {
  country: string | null;
  steuerklasse: string | null;
  deFilingMode: string | null;
  spouseIncome: number | null;
  /** Persisted Steuerrechner draft JSON on User — survives deploys when DB is on disk */
  calculatorDraft: string | null;
  vorname: string | null;
  nachname: string | null;
  steuernummer: string | null;
  hasRentalIncome?: boolean | null;
  isCrossBorder?: boolean | null;
  numberOfChildren?: number | null;
}

const STATIC_TIPS: DashboardTip[] = [
  {
    id: 'werbungskosten',
    labelKey: 'dashboard.tips.werbungskostenTitle',
    descriptionKey: 'dashboard.tips.werbungskostenDesc',
    href: '/calculator',
    estimatedSavingsEur: null,
    source: 'static',
  },
  {
    id: 'documents',
    labelKey: 'dashboard.tips.documentsTitle',
    descriptionKey: 'dashboard.tips.documentsDesc',
    href: '/documents',
    estimatedSavingsEur: null,
    source: 'static',
  },
  {
    id: 'steuererklaerung',
    labelKey: 'dashboard.tips.steuererklaerungTitle',
    descriptionKey: 'dashboard.tips.steuererklaerungDesc',
    href: '/steuererklaerung',
    estimatedSavingsEur: null,
    source: 'static',
  },
  {
    id: 'grenzgaenger',
    labelKey: 'dashboard.tips.grenzgaengerTitle',
    descriptionKey: 'dashboard.tips.grenzgaengerDesc',
    href: '/grenzgaenger',
    estimatedSavingsEur: null,
    source: 'static',
  },
  {
    id: 'profile',
    labelKey: 'dashboard.tips.profileTitle',
    descriptionKey: 'dashboard.tips.profileDesc',
    href: '/settings',
    estimatedSavingsEur: null,
    source: 'static',
  },
];

const OPTIMIZER_HREF: Record<string, string> = {
  werbungskosten: '/calculator',
  entfernungspauschale: '/calculator',
  homeoffice: '/calculator',
  vorsorgeaufwendungen: '/calculator',
  sonderausgaben: '/calculator',
  kinderfreibetrag: '/calculator',
  kindergeld: '/calculator',
  riester: '/calculator',
  ruerup: '/calculator',
  foreignTaxCredit: '/grenzgaenger',
  grenzgaenger: '/grenzgaenger',
  rentalAfa: '/steuererklaerung',
  vermietung: '/steuererklaerung',
  vorauszahlungen: '/calculator',
  zusammenveranlagung: '/settings',
  ehegattensplitting: '/calculator',
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseDraft(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function num(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = parseFloat(v.replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function buildCalculatorInput(
  user: UserFinanceContext,
  draft: Record<string, unknown> | null,
  year: number
): TaxCalculationInput | null {
  const income = num(draft?.income);
  if (income <= 0) return null;

  const country = normalizeCalculatorCountry(user.country ?? undefined) as TaxCountryCode;
  const defaultDeds = createDefaultDeductions(country);
  const draftDeds = Array.isArray(draft?.deductions)
    ? (draft!.deductions as DeductionInput[])
    : defaultDeds;

  return {
    country,
    income,
    taxWithheld: num(draft?.taxWithheld),
    year,
    filingStatus:
      draft?.filingStatus === 'married' || draft?.filingStatus === 'headOfHousehold'
        ? draft.filingStatus
        : 'single',
    steuerklasse: (user.steuerklasse as Steuerklasse) || 'I',
    deFilingMode: user.deFilingMode === 'zusammen' ? 'zusammen' : 'einzel',
    spouseIncome: user.spouseIncome && user.spouseIncome > 0 ? user.spouseIncome : undefined,
    spouseTaxWithheld: num(draft?.spouseTaxWithheld) || undefined,
    deductions: draftDeds,
    vorauszahlungen: draft?.vorauszahlungen as TaxCalculationInput['vorauszahlungen'],
    crossBorder: draft?.crossBorder as TaxCalculationInput['crossBorder'],
    rental: draft?.rental as TaxCalculationInput['rental'],
    caProvince:
      draft?.caProvince === 'ON' ||
      draft?.caProvince === 'BC' ||
      draft?.caProvince === 'AB' ||
      draft?.caProvince === 'OTHER'
        ? draft.caProvince
        : undefined,
  };
}

function sumLines(lines: TaxLineRow[], year: number, kind: 'income' | 'expense'): number {
  return round2(
    lines
      .filter((l) => l.year === year && l.kind === kind)
      .reduce((s, l) => s + (Number.isFinite(l.amount) ? l.amount : 0), 0)
  );
}

function rentalForYear(rentals: RentalRow[], year: number) {
  const rows = rentals.filter((r) => r.year === year);
  const gross = round2(rows.reduce((s, r) => s + r.grossRent, 0));
  const costs = round2(
    rows.reduce(
      (s, r) => s + r.operatingCosts + r.werbungskosten + (r.afaAmount ?? 0),
      0
    )
  );
  return { gross, costs };
}

function grenzForYear(rows: GrenzRow[], year: number) {
  const row = rows.find((g) => g.year === year && g.enabled);
  if (!row) return { income: 0, tax: 0 };
  return {
    income: round2(row.foreignEmploymentIncome),
    tax: round2(row.foreignWithholdingTax),
  };
}

function documentKind(doc: DocRow): DocumentAmountKind {
  return classifyDocumentAmount({
    taxCategory: doc.taxCategory,
    categoryName: doc.categoryName,
    taxLineKind: doc.taxLineKind,
    taxLineCategory: doc.taxLineCategory,
    fileName: doc.fileName,
  });
}

/** Skip provisional current-year noise (e.g. 2,47 € tagged 2026 without year evidence). */
function shouldSkipProvisionalYearNoise(doc: DocRow): boolean {
  if (!doc.yearNeedsReview) return false;
  const amount =
    doc.taxAmount != null && Number.isFinite(doc.taxAmount)
      ? Math.abs(doc.taxAmount)
      : 0;
  const currentYear = new Date().getFullYear();
  // Tiny amounts with invented year — almost always OCR/filename noise
  if (amount > 0 && amount < 10 && doc.year >= currentYear) return true;
  return false;
}

export function buildReceiptBreakdown(docs: DocRow[]): ReceiptBreakdown {
  const byYearMap = new Map<
    number,
    {
      income: number;
      expenses: number;
      taxPayments: number;
      unclassified: number;
    }
  >();
  const byCategoryMap = new Map<string, { kind: DocumentAmountKind; amount: number }>();

  let income = 0;
  let expenses = 0;
  let taxPayments = 0;
  let unclassified = 0;
  let documentCountWithAmount = 0;

  for (const doc of docs) {
    if (!docIsConfirmedRelevant(doc)) continue;
    if (shouldSkipProvisionalYearNoise(doc)) continue;

    const yearBucket = byYearMap.get(doc.year) || {
      income: 0,
      expenses: 0,
      taxPayments: 0,
      unclassified: 0,
    };

    const bescheidParts =
      doc.bescheidAmounts && doc.bescheidAmounts.length > 0
        ? bescheidFieldsToReceiptParts(doc.bescheidAmounts)
        : null;
    const hasBescheidSplit =
      bescheidParts != null &&
      (bescheidParts.income > 0 ||
        bescheidParts.expenses > 0 ||
        bescheidParts.taxPayments > 0 ||
        bescheidParts.unclassified > 0);

    if (hasBescheidSplit && bescheidParts) {
      documentCountWithAmount += 1;
      income = round2(income + bescheidParts.income);
      expenses = round2(expenses + bescheidParts.expenses);
      taxPayments = round2(taxPayments + bescheidParts.taxPayments);
      unclassified = round2(unclassified + bescheidParts.unclassified);
      yearBucket.income = round2(yearBucket.income + bescheidParts.income);
      yearBucket.expenses = round2(yearBucket.expenses + bescheidParts.expenses);
      yearBucket.taxPayments = round2(
        yearBucket.taxPayments + bescheidParts.taxPayments
      );
      yearBucket.unclassified = round2(
        yearBucket.unclassified + bescheidParts.unclassified
      );
      byYearMap.set(doc.year, yearBucket);

      for (const part of bescheidParts.parts) {
        const cat = byCategoryMap.get(part.label) || {
          kind: part.kind,
          amount: 0,
        };
        cat.amount = round2(cat.amount + part.amount);
        if (cat.kind === 'unknown' && part.kind !== 'unknown') {
          cat.kind = part.kind;
        }
        byCategoryMap.set(part.label, cat);
      }
      continue;
    }

    if (doc.taxAmount == null || !Number.isFinite(doc.taxAmount)) continue;
    const amount = Math.abs(doc.taxAmount);
    if (amount <= 0) continue;
    documentCountWithAmount += 1;
    const kind = documentKind(doc);
    if (kind === 'income') {
      income = round2(income + amount);
      yearBucket.income = round2(yearBucket.income + amount);
    } else if (kind === 'expense') {
      expenses = round2(expenses + amount);
      yearBucket.expenses = round2(yearBucket.expenses + amount);
    } else if (kind === 'tax_payment') {
      taxPayments = round2(taxPayments + amount);
      yearBucket.taxPayments = round2(yearBucket.taxPayments + amount);
    } else {
      unclassified = round2(unclassified + amount);
      yearBucket.unclassified = round2(yearBucket.unclassified + amount);
    }
    byYearMap.set(doc.year, yearBucket);

    const label = categoryLabelForBreakdown({
      taxCategory: doc.taxCategory,
      categoryName: doc.categoryName,
      taxLineCategory: doc.taxLineCategory,
      fileName: doc.fileName,
      kind,
    });
    const cat = byCategoryMap.get(label) || { kind, amount: 0 };
    cat.amount = round2(cat.amount + amount);
    // Prefer a concrete kind over unknown if mixed
    if (cat.kind === 'unknown' && kind !== 'unknown') cat.kind = kind;
    byCategoryMap.set(label, cat);
  }

  const byYear = Array.from(byYearMap.entries())
    .map(([year, v]) => ({
      year,
      income: v.income,
      expenses: v.expenses,
      taxPayments: v.taxPayments,
      unclassified: v.unclassified,
      total: round2(v.income + v.expenses + v.taxPayments + v.unclassified),
    }))
    .sort((a, b) => b.year - a.year);

  const byCategory = Array.from(byCategoryMap.entries())
    .map(([category, v]) => ({
      category,
      kind: v.kind,
      amount: v.amount,
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 12);

  return {
    total: round2(income + expenses + taxPayments + unclassified),
    income,
    expenses,
    taxPayments,
    unclassified,
    byYear,
    byCategory,
    documentCountWithAmount,
  };
}

function documentTotalsForYear(docs: DocRow[], year: number) {
  let income = 0;
  let expenses = 0;
  let taxPayments = 0;
  for (const doc of docs) {
    if (!docIsConfirmedRelevant(doc)) continue;
    if (doc.year !== year || doc.taxAmount == null || !Number.isFinite(doc.taxAmount)) continue;
    const amount = Math.abs(doc.taxAmount);
    if (amount <= 0) continue;
    const kind = documentKind(doc);
    if (kind === 'income') income = round2(income + amount);
    else if (kind === 'expense') expenses = round2(expenses + amount);
    else if (kind === 'tax_payment') taxPayments = round2(taxPayments + amount);
  }
  return { income, expenses, taxPayments };
}

function buildYearTotals(
  year: number,
  lines: TaxLineRow[],
  rentals: RentalRow[],
  grenz: GrenzRow[],
  docs: DocRow[],
  calc: { income: number; expenses: number; tax: number | null } | null
): YearTotals {
  const sources: string[] = [];
  const lineIncome = sumLines(lines, year, 'income');
  const lineExpenses = sumLines(lines, year, 'expense');
  let income = lineIncome;
  let expenses = lineExpenses;
  if (lineIncome > 0 || lineExpenses > 0) sources.push('tax_lines');

  const rental = rentalForYear(rentals, year);
  if (rental.gross > 0 || rental.costs > 0) {
    income = round2(income + rental.gross);
    expenses = round2(expenses + rental.costs);
    sources.push('rental');
  }

  const g = grenzForYear(grenz, year);
  if (g.income > 0) {
    income = round2(income + g.income);
    sources.push('grenzgaenger');
  }

  let tax: number | null = g.tax > 0 ? g.tax : null;

  // Include Beleg amounts when no tax-line rows for this year (avoid double-count with autofill)
  const docTotals = documentTotalsForYear(docs, year);
  if (
    lineIncome === 0 &&
    lineExpenses === 0 &&
    (docTotals.income > 0 || docTotals.expenses > 0)
  ) {
    income = round2(income + docTotals.income);
    expenses = round2(expenses + docTotals.expenses);
    sources.push('documents');
  }
  if (docTotals.taxPayments > 0 && tax === null) {
    tax = docTotals.taxPayments;
    if (!sources.includes('documents')) sources.push('documents');
  }

  // Calculator draft only fills gaps for the current/selected year when lines+docs are empty
  if (calc && income === 0 && expenses === 0) {
    income = calc.income;
    expenses = calc.expenses;
    tax = calc.tax;
    if (income > 0 || expenses > 0 || tax !== null) sources.push('calculator');
  } else if (calc && tax === null && calc.tax !== null && income > 0) {
    tax = calc.tax;
    sources.push('calculator_tax');
  }

  return {
    year,
    income,
    expenses,
    tax,
    hasIncomeOrExpenses: income > 0 || expenses > 0 || (tax !== null && tax > 0),
    sources,
  };
}

function buildMonthlyFromDocuments(docs: DocRow[], year: number): MonthlyPoint[] {
  const buckets = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    income: 0,
    expenses: 0,
    tax: 0,
    hasIncome: false,
    hasExpense: false,
    hasTax: false,
  }));

  for (const doc of docs) {
    if (!docIsConfirmedRelevant(doc)) continue;
    if (doc.year !== year || doc.taxAmount == null || !Number.isFinite(doc.taxAmount)) continue;
    const d = doc.date instanceof Date ? doc.date : new Date(doc.date);
    if (Number.isNaN(d.getTime()) || d.getFullYear() !== year) continue;
    const m = d.getMonth(); // 0–11
    const amount = Math.abs(doc.taxAmount);
    if (amount <= 0) continue;
    const kind = documentKind(doc);
    if (kind === 'expense') {
      buckets[m].expenses = round2(buckets[m].expenses + amount);
      buckets[m].hasExpense = true;
    } else if (kind === 'income') {
      buckets[m].income = round2(buckets[m].income + amount);
      buckets[m].hasIncome = true;
    } else if (kind === 'tax_payment' || docIsConfirmedRelevant(doc)) {
      buckets[m].tax = round2(buckets[m].tax + amount);
      buckets[m].hasTax = true;
    }
  }

  return buckets.map((b) => ({
    month: b.month,
    income: b.income,
    expenses: b.expenses,
    tax: b.hasTax ? b.tax : null,
    vorauszahlung: null,
    hasData: b.hasIncome || b.hasExpense || b.hasTax,
  }));
}

function parseVorauszahlungen(
  draft: Record<string, unknown> | null
): { q1: number; q2: number; q3: number; q4: number; total: number; source: 'calculator_draft' } | null {
  if (!draft?.vorauszahlungen || typeof draft.vorauszahlungen !== 'object') return null;
  const v = draft.vorauszahlungen as { q1?: unknown; q2?: unknown; q3?: unknown; q4?: unknown };
  const q1 = num(v.q1);
  const q2 = num(v.q2);
  const q3 = num(v.q3);
  const q4 = num(v.q4);
  const total = round2(q1 + q2 + q3 + q4);
  if (total <= 0) return null;
  return { q1, q2, q3, q4, total, source: 'calculator_draft' };
}

function applyVorauszahlungenToMonthly(
  monthly: MonthlyPoint[],
  voraus: { q1: number; q2: number; q3: number; q4: number } | null
): MonthlyPoint[] {
  if (!voraus) return monthly;
  const quarters: Array<{ month: number; amount: number }> = [
    { month: 3, amount: voraus.q1 },
    { month: 6, amount: voraus.q2 },
    { month: 9, amount: voraus.q3 },
    { month: 12, amount: voraus.q4 },
  ];
  return monthly.map((p) => {
    const q = quarters.find((x) => x.month === p.month && x.amount > 0);
    if (!q) return p;
    return {
      ...p,
      vorauszahlung: q.amount,
      hasData: true,
    };
  });
}

function tipFromHint(hint: OptimizationHint): DashboardTip {
  return {
    id: `opt-${hint.id}`,
    labelKey: `calculator.optimization.${hint.labelKey}`,
    descriptionKey: `calculator.optimization.${hint.descriptionKey}`,
    href: OPTIMIZER_HREF[hint.id] || '/calculator',
    estimatedSavingsEur: hint.estimatedSavingsEur,
    source: 'optimizer',
  };
}

export function buildFinanceOverview(input: {
  currentYear?: number;
  user: UserFinanceContext;
  taxLines: TaxLineRow[];
  rentals: RentalRow[];
  grenzgaenger: GrenzRow[];
  documents: DocRow[];
}): FinanceOverview {
  const currentYear = input.currentYear ?? new Date().getFullYear();
  const draft = parseDraft(input.user.calculatorDraft);
  const calcInput = buildCalculatorInput(input.user, draft, currentYear);

  let calcSnapshot: { income: number; expenses: number; tax: number | null } | null = null;
  let optimizationHints: OptimizationHint[] = [];

  if (calcInput) {
    const result = calculateCountryTax(calcInput);
    const expenses = round2(
      (calcInput.deductions || [])
        .filter((d) => d.enabled && d.amount > 0)
        .reduce((s, d) => s + d.amount, 0)
    );
    calcSnapshot = {
      income: calcInput.income,
      expenses,
      tax: result.taxOwed,
    };
    optimizationHints = result.savings?.optimizationHints?.slice(0, 4) ?? [];
  }

  const yearsPresent = new Set<number>();
  for (const l of input.taxLines) yearsPresent.add(l.year);
  for (const r of input.rentals) yearsPresent.add(r.year);
  for (const g of input.grenzgaenger) yearsPresent.add(g.year);
  for (const d of input.documents) yearsPresent.add(d.year);
  yearsPresent.add(currentYear);
  if (calcSnapshot) yearsPresent.add(currentYear);

  const yearList = Array.from(yearsPresent)
    .filter((y) => y >= currentYear - 4 && y <= currentYear)
    .sort((a, b) => a - b);

  const yearly = yearList.map((year) =>
    buildYearTotals(
      year,
      input.taxLines,
      input.rentals,
      input.grenzgaenger,
      input.documents,
      year === currentYear ? calcSnapshot : null
    )
  );

  const current = yearly.find((y) => y.year === currentYear) || {
    year: currentYear,
    income: 0,
    expenses: 0,
    tax: null as number | null,
    hasIncomeOrExpenses: false,
    sources: [] as string[],
  };

  let monthly = buildMonthlyFromDocuments(input.documents, currentYear);
  const vorauszahlungen = parseVorauszahlungen(draft);
  monthly = applyVorauszahlungenToMonthly(monthly, vorauszahlungen);

  const receipts = buildReceiptBreakdown(input.documents);

  const optimizerTips = optimizationHints.map(tipFromHint);
  const staticIds = new Set(optimizerTips.map((t) => t.id.replace(/^opt-/, '')));
  let staticTips = STATIC_TIPS.filter((t) => !staticIds.has(t.id));
  if (input.user.isCrossBorder) {
    staticTips = [
      ...staticTips.filter((t) => t.id === 'grenzgaenger'),
      ...staticTips.filter((t) => t.id !== 'grenzgaenger'),
    ];
  }
  if (input.user.hasRentalIncome) {
    const rentalTip: DashboardTip = {
      id: 'rental',
      labelKey: 'dashboard.tips.steuererklaerungTitle',
      descriptionKey: 'dashboard.tips.steuererklaerungDesc',
      href: '/steuererklaerung',
      estimatedSavingsEur: null,
      source: 'static',
    };
    if (!staticTips.some((t) => t.id === 'steuererklaerung' || t.id === 'rental')) {
      staticTips = [rentalTip, ...staticTips];
    }
  }
  const tips = [...optimizerTips, ...staticTips].slice(0, 5);

  const profileSparse =
    !input.user.vorname && !input.user.nachname && !input.user.steuernummer;
  const noFinanceData =
    !current.hasIncomeOrExpenses &&
    !monthly.some((m) => m.hasData) &&
    receipts.total <= 0;

  return {
    currentYear,
    pie: {
      income: current.income,
      expenses: current.expenses,
      tax: current.tax,
      hasData: current.hasIncomeOrExpenses,
      sources: current.sources,
    },
    monthly,
    yearly: yearly.filter((y) => y.hasIncomeOrExpenses || y.year === currentYear),
    receipts,
    vorauszahlungen,
    tips,
    empty: {
      noFinanceData,
      suggestUpload: input.documents.length === 0,
      suggestProfile: profileSparse,
      suggestCalculator: !calcSnapshot,
    },
  };
}
