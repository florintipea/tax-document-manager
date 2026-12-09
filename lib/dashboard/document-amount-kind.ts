/**
 * Classify extracted Beleg amounts for dashboard finance charts.
 * Prefer taxLineKind / taxLineCategory / mapBelegToElster — substring heuristics last.
 * Hilfsmittel only — not final tax liability.
 *
 * Goal: rarely leave Unklar when amount + document type are detectable.
 * Kontoauszug/bank stays unknown (full statement totals are not one Beleg).
 */

import { normalizeDeBelegCategory } from '@/lib/ai/beleg-sort';
import {
  mapBelegToElster,
  type TaxLineCategoryId,
} from '@/lib/tax/beleg-to-elster';
import { matchDeductibleBucket } from '@/lib/tax/deductible-catalog';

export type DocumentAmountKind =
  | 'income'
  | 'expense'
  | 'tax_payment'
  | 'unknown';

const INCOME_LINE_CATEGORIES = new Set<TaxLineCategoryId>([
  'gehalt',
  'kapital',
  'sonstige_einnahmen',
]);

const EXPENSE_LINE_CATEGORIES = new Set<TaxLineCategoryId>([
  'werbungskosten',
  'sonderausgaben',
  'agb',
  'gesundheit',
  'versicherung',
  'spenden',
]);

function asTaxLineCategory(raw: string | null | undefined): TaxLineCategoryId | null {
  if (!raw) return null;
  const c = raw.trim().toLowerCase() as TaxLineCategoryId;
  if (INCOME_LINE_CATEGORIES.has(c) || EXPENSE_LINE_CATEGORIES.has(c)) return c;
  return null;
}

function looksLikeTaxPayment(label: string | null | undefined): boolean {
  if (!label) return false;
  const c = label.toLowerCase();
  return (
    c.includes('vorauszahlung') ||
    c.includes('lohnsteuer') ||
    c.includes('einkommensteuer') ||
    c.includes('kapitalertragsteuer') ||
    c.includes('quellensteuer') ||
    c.includes('withholding') ||
    c.includes('tax_payment') ||
    c.includes('steuerzahlung') ||
    c === 'tax' ||
    c.includes('bescheid') ||
    c.includes('festsetzung') ||
    c.includes('festgesetzte')
  );
}

function looksLikeBankStatement(label: string | null | undefined): boolean {
  if (!label) return false;
  const c = label.toLowerCase();
  return (
    c === 'bank' ||
    c.includes('kontoauszug') ||
    c.includes('bank statement') ||
    c.includes('sparkasse') ||
    /\bbank\b/.test(c)
  );
}

function kindFromDeCategory(
  category: ReturnType<typeof normalizeDeBelegCategory>
): DocumentAmountKind | null {
  switch (category) {
    case 'Lohnabrechnung':
    case 'Auslandsbeleg':
      return 'income';
    case 'Rechnung':
    case 'Spende':
    case 'Fahrt':
    case 'Versicherung':
    case 'Homeoffice':
    case 'Fortbildung':
      return 'expense';
    case 'Steuerdokument':
      return 'tax_payment';
    case 'Kontoauszug':
      // Full account totals are not a single Beleg bucket
      return 'unknown';
    case 'Mietvertrag':
    case 'Hausgeldabrechnung':
      return 'unknown';
    default:
      return null;
  }
}

/**
 * Resolve a concrete finance bucket for a document amount.
 * Uses stored line kind/category first, then DE Beleg category + filename + catalog.
 */
export function classifyDocumentAmount(input: {
  taxCategory?: string | null;
  categoryName?: string | null;
  taxLineKind?: 'income' | 'expense' | 'tax_payment' | null;
  taxLineCategory?: string | null;
  fileName?: string | null;
  contentSnippet?: string | null;
}): DocumentAmountKind {
  if (input.taxLineKind === 'income') return 'income';
  if (input.taxLineKind === 'expense') return 'expense';
  if (input.taxLineKind === 'tax_payment') return 'tax_payment';

  const blob = [
    input.fileName,
    input.categoryName,
    input.taxCategory,
    input.taxLineCategory,
    input.contentSnippet,
  ]
    .filter(Boolean)
    .join(' ');

  // Bank statements: keep Unklar — do not dump Kontostand into Einnahmen
  if (
    looksLikeBankStatement(input.taxCategory) ||
    looksLikeBankStatement(input.categoryName) ||
    looksLikeBankStatement(input.taxLineCategory) ||
    looksLikeBankStatement(input.fileName)
  ) {
    const deBank = normalizeDeBelegCategory(blob);
    if (deBank === 'Kontoauszug') return 'unknown';
  }

  const lineCat =
    asTaxLineCategory(input.taxLineCategory) ||
    asTaxLineCategory(input.taxCategory);
  // sonstige_einnahmen alone is often the opaque Sonstiges default — only trust
  // it as income when something else also looks like income / not bare Sonstiges.
  if (lineCat && lineCat !== 'sonstige_einnahmen' && INCOME_LINE_CATEGORIES.has(lineCat)) {
    return 'income';
  }
  if (lineCat && EXPENSE_LINE_CATEGORIES.has(lineCat)) return 'expense';

  if (
    looksLikeTaxPayment(input.taxCategory) ||
    looksLikeTaxPayment(input.categoryName) ||
    looksLikeTaxPayment(input.taxLineCategory) ||
    looksLikeTaxPayment(input.fileName)
  ) {
    return 'tax_payment';
  }

  // DE Beleg category from any available label / filename
  const deCat = normalizeDeBelegCategory(blob || input.taxCategory || input.categoryName);
  const fromDe = kindFromDeCategory(deCat);
  if (fromDe) return fromDe;

  // Deductible catalog (filename + category hints)
  if (blob.trim()) {
    const match = matchDeductibleBucket({
      country: 'DE',
      fileName: input.fileName || '',
      content: input.contentSnippet || '',
      categoryName: input.categoryName,
      taxCategory: input.taxCategory,
    });
    if (match.bucket === 'income') return 'income';
    if (match.bucket === 'tax_payment') return 'tax_payment';
    if (
      match.bucket !== 'unclear' &&
      match.bucket !== 'non_deductible' &&
      match.kind === 'expense'
    ) {
      return 'expense';
    }
    if (match.kind === 'income') return 'income';
    if (match.kind === 'tax_payment') return 'tax_payment';
  }

  const rawLabel = (input.taxCategory || input.categoryName || '').trim();
  if (!rawLabel && !input.fileName) return 'unknown';

  const mapping = mapBelegToElster(rawLabel || input.fileName, {
    fileName: input.fileName || undefined,
    content: input.contentSnippet || undefined,
  });

  if (mapping.taxLineKind === 'income') return 'income';
  if (mapping.taxLineKind === 'expense') {
    // Opaque Sonstiges default (expense + sonstige_einnahmen) — try filename again
    if (
      mapping.storageCategory === 'Sonstiges' &&
      mapping.taxLineCategory === 'sonstige_einnahmen'
    ) {
      if (input.fileName) {
        const fromName = kindFromDeCategory(
          normalizeDeBelegCategory(input.fileName)
        );
        if (fromName) return fromName;
      }
      // Bare Sonstiges with amount still unknown
      return 'unknown';
    }
    return 'expense';
  }
  if (mapping.taxLineCategory && mapping.taxLineCategory !== 'sonstige_einnahmen') {
    if (INCOME_LINE_CATEGORIES.has(mapping.taxLineCategory)) return 'income';
    if (EXPENSE_LINE_CATEGORIES.has(mapping.taxLineCategory)) return 'expense';
  }

  // Last-resort heuristics
  const c = blob.toLowerCase();
  if (
    c.includes('vorauszahlung') ||
    c.includes('lohnsteuer') ||
    c.includes('kirchensteuer') ||
    c.includes('solidarit') ||
    c.includes('quellensteuer') ||
    c.includes('festgesetzte') ||
    c.includes('einkommensteuer') ||
    c.includes('steuerzahlung')
  ) {
    return 'tax_payment';
  }
  if (
    c.includes('werbung') ||
    c.includes('ausgabe') ||
    c.includes('expense') ||
    c.includes('spende') ||
    c.includes('versicherung') ||
    c.includes('gesundheit') ||
    c.includes('apotheke') ||
    c.includes('rechnung') ||
    c.includes('quittung') ||
    c.includes('sonder') ||
    c.includes('agb') ||
    c.includes('kosten') ||
    c.includes('kinderzuschlag') ||
    c.includes('kinderfreibetrag') ||
    c.includes('pauschbetrag') ||
    c.includes('homeoffice') ||
    c.includes('fahrtkosten')
  ) {
    return 'expense';
  }
  if (
    c.includes('gehaltsabrechnung') ||
    c.includes('lohnabrechnung') ||
    c.includes('lohnsteuerbescheinigung') ||
    c.includes('bruttoarbeitslohn') ||
    c.includes('gehalt') ||
    (c.includes('lohn') && !c.includes('lohnsteuer')) ||
    c.includes('einnahme') ||
    c.includes('income') ||
    c.includes('kapital') ||
    c.includes('ehegatte') ||
    c.includes('grenzg')
  ) {
    return 'income';
  }
  if (c.includes('bescheid') || c.includes('finanzamt') || c.includes('elster')) {
    return 'tax_payment';
  }

  // Amount present but opaque label — still surface as pending review via unknown,
  // callers should import with needsReview rather than drop the row.
  return 'unknown';
}

export function categoryLabelForBreakdown(input: {
  taxCategory?: string | null;
  categoryName?: string | null;
  taxLineCategory?: string | null;
  fileName?: string | null;
  kind?: DocumentAmountKind;
}): string {
  const kind =
    input.kind ||
    classifyDocumentAmount({
      taxCategory: input.taxCategory,
      categoryName: input.categoryName,
      taxLineCategory: input.taxLineCategory,
      fileName: input.fileName,
    });

  const mapping = mapBelegToElster(
    input.taxCategory || input.categoryName || input.fileName || null,
    { fileName: input.fileName || undefined }
  );

  // Prefer concrete line category over opaque sonstige_einnahmen label
  const line =
    input.taxLineCategory && input.taxLineCategory !== 'sonstige_einnahmen'
      ? input.taxLineCategory
      : null;
  if (line) return line;

  if (
    mapping.taxLineCategory &&
    mapping.taxLineCategory !== 'sonstige_einnahmen'
  ) {
    return mapping.taxLineCategory;
  }

  // mapping.taxLineCategory is narrowed to sonstige_einnahmen | null above
  if (kind === 'income') {
    return 'gehalt';
  }
  if (kind === 'expense') {
    return mapping.storageCategory || 'werbungskosten';
  }
  if (kind === 'tax_payment') return 'steuerzahlung';

  // Bank / truly unclear
  if (looksLikeBankStatement(input.taxCategory) || looksLikeBankStatement(input.categoryName)) {
    return 'bank';
  }

  return (
    input.taxCategory ||
    input.categoryName ||
    'unbekannt'
  );
}

/**
 * Suggested persisted taxCategory for reanalyze (stable DE line id / hint).
 */
export function suggestedTaxCategoryForPersist(input: {
  taxCategory?: string | null;
  categoryName?: string | null;
  fileName?: string | null;
  contentSnippet?: string | null;
}): { taxCategory: string; taxLineKind: DocumentAmountKind } {
  const kind = classifyDocumentAmount(input);
  const deCat = normalizeDeBelegCategory(
    [input.fileName, input.categoryName, input.taxCategory, input.contentSnippet]
      .filter(Boolean)
      .join(' ')
  );
  const mapping = mapBelegToElster(deCat, {
    fileName: input.fileName || undefined,
    content: input.contentSnippet || undefined,
  });

  if (kind === 'tax_payment') {
    return { taxCategory: 'steuerzahlung', taxLineKind: kind };
  }
  if (kind === 'income') {
    return {
      taxCategory: mapping.taxLineCategory === 'kapital' ? 'kapital' : 'gehalt',
      taxLineKind: kind,
    };
  }
  if (kind === 'expense') {
    return {
      taxCategory:
        mapping.taxLineCategory && mapping.taxLineCategory !== 'sonstige_einnahmen'
          ? mapping.taxLineCategory
          : 'werbungskosten',
      taxLineKind: kind,
    };
  }
  if (deCat === 'Kontoauszug') {
    return { taxCategory: 'bank', taxLineKind: 'unknown' };
  }
  return {
    taxCategory: input.taxCategory || 'unclear',
    taxLineKind: 'unknown',
  };
}
