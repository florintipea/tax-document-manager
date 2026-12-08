/**
 * Classify extracted Beleg amounts for dashboard finance charts.
 * Prefer taxLineKind / taxLineCategory / mapBelegToElster — substring heuristics last.
 * Hilfsmittel only — not final tax liability.
 */

import {
  mapBelegToElster,
  type TaxLineCategoryId,
} from '@/lib/tax/beleg-to-elster';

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
    c.includes('steuerzahlung')
  );
}

export function classifyDocumentAmount(input: {
  taxCategory?: string | null;
  categoryName?: string | null;
  taxLineKind?: 'income' | 'expense' | null;
  taxLineCategory?: string | null;
}): DocumentAmountKind {
  if (input.taxLineKind === 'income') return 'income';
  if (input.taxLineKind === 'expense') return 'expense';

  const lineCat =
    asTaxLineCategory(input.taxLineCategory) ||
    asTaxLineCategory(input.taxCategory);
  if (lineCat && INCOME_LINE_CATEGORIES.has(lineCat)) return 'income';
  if (lineCat && EXPENSE_LINE_CATEGORIES.has(lineCat)) return 'expense';

  if (
    looksLikeTaxPayment(input.taxCategory) ||
    looksLikeTaxPayment(input.categoryName) ||
    looksLikeTaxPayment(input.taxLineCategory)
  ) {
    return 'tax_payment';
  }

  const rawLabel = (input.taxCategory || input.categoryName || '').trim();
  // No label → unknown (do not map empty → Sonstiges → expense)
  if (!rawLabel) return 'unknown';

  const mapping = mapBelegToElster(rawLabel);
  if (mapping.taxLineKind === 'income') return 'income';
  if (mapping.taxLineKind === 'expense') {
    // Sonstiges mapping uses expense + sonstige_einnahmen — treat as unknown without clearer signal
    if (
      mapping.storageCategory === 'Sonstiges' &&
      mapping.taxLineCategory === 'sonstige_einnahmen'
    ) {
      return 'unknown';
    }
    return 'expense';
  }
  if (mapping.taxLineCategory && INCOME_LINE_CATEGORIES.has(mapping.taxLineCategory)) {
    return 'income';
  }
  if (mapping.taxLineCategory && EXPENSE_LINE_CATEGORIES.has(mapping.taxLineCategory)) {
    return 'expense';
  }

  // Last-resort heuristics (legacy English/German substrings)
  const c = `${input.taxCategory || ''} ${input.categoryName || ''}`.toLowerCase();
  if (
    c.includes('werbung') ||
    c.includes('ausgabe') ||
    c.includes('expense') ||
    c.includes('spende') ||
    c.includes('versicherung') ||
    c.includes('gesundheit') ||
    c.includes('sonder') ||
    c.includes('agb') ||
    c.includes('kosten')
  ) {
    return 'expense';
  }
  if (
    c.includes('gehalt') ||
    c.includes('lohn') ||
    c.includes('einnahme') ||
    c.includes('income') ||
    c.includes('kapital') ||
    c.includes('miete') ||
    c.includes('rent')
  ) {
    return 'income';
  }

  return 'unknown';
}

export function categoryLabelForBreakdown(input: {
  taxCategory?: string | null;
  categoryName?: string | null;
  taxLineCategory?: string | null;
}): string {
  const mapping = mapBelegToElster(input.taxCategory || input.categoryName || null);
  return (
    input.taxLineCategory ||
    mapping.taxLineCategory ||
    input.taxCategory ||
    input.categoryName ||
    'unbekannt'
  );
}
