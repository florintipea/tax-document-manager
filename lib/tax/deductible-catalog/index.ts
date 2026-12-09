/**
 * Country-aware deductible catalog resolver.
 * DE = structured; other countries = stub/partial with incomplete notice.
 */

import type { TaxCountryCode } from '@/lib/tax/country-config';
import { DE_DEDUCTIBLE_CATALOG } from '@/lib/tax/deductible-catalog/de';
import {
  AT_DEDUCTIBLE_CATALOG,
  CA_DEDUCTIBLE_CATALOG,
  CH_DEDUCTIBLE_CATALOG,
  ES_DEDUCTIBLE_CATALOG,
  GR_DEDUCTIBLE_CATALOG,
  RO_DEDUCTIBLE_CATALOG,
  US_DEDUCTIBLE_CATALOG,
} from '@/lib/tax/deductible-catalog/stubs';
import type {
  CountryDeductibleCatalog,
  DeductibleBucketId,
  DeductibleCatalogEntry,
  DeductibleMatchResult,
} from '@/lib/tax/deductible-catalog/types';

export type {
  CountryDeductibleCatalog,
  DeductibleBucketId,
  DeductibleCatalogEntry,
  DeductibleMatchResult,
  DeductibleCatalogCompleteness,
} from '@/lib/tax/deductible-catalog/types';

const CATALOGS: Record<TaxCountryCode, CountryDeductibleCatalog> = {
  DE: DE_DEDUCTIBLE_CATALOG,
  US: US_DEDUCTIBLE_CATALOG,
  CA: CA_DEDUCTIBLE_CATALOG,
  AT: AT_DEDUCTIBLE_CATALOG,
  CH: CH_DEDUCTIBLE_CATALOG,
  RO: RO_DEDUCTIBLE_CATALOG,
  ES: ES_DEDUCTIBLE_CATALOG,
  GR: GR_DEDUCTIBLE_CATALOG,
};

export const DEDUCTIBLE_BUCKET_LABELS_DE: Record<DeductibleBucketId, string> = {
  werbungskosten: 'Werbungskosten',
  sonderausgaben: 'Sonderausgaben',
  vorsorge: 'Vorsorgeaufwendungen',
  aussergewoehnliche_belastungen: 'Außergewöhnliche Belastungen',
  haushaltsnahe_dienstleistungen: 'Haushaltsnahe Dienstleistungen (§35a)',
  handwerkerleistungen: 'Handwerkerleistungen (§35a)',
  kinderbetreuung: 'Kinderbetreuung',
  vermietung_verpachtung: 'Vermietung & Verpachtung',
  spenden: 'Spenden',
  income: 'Einkünfte',
  tax_payment: 'Steuerzahlungen',
  other_deductible: 'Sonstige Abzüge',
  non_deductible: 'Nicht abziehbar',
  unclear: 'Unklar / prüfen',
};

/** Short caveats shown once per bucket in cockpit */
export const DEDUCTIBLE_BUCKET_CAVEATS_DE: Partial<
  Record<DeductibleBucketId, string>
> = {
  aussergewoehnliche_belastungen:
    'Zumutbare Belastung möglich — nur Übersteigendes kann wirken.',
  haushaltsnahe_dienstleistungen:
    '§35a: Höchstbeträge / Arbeitskostenanteil — bitte prüfen.',
  handwerkerleistungen:
    '§35a: nur Arbeitskosten, Höchstbetrag — bitte prüfen.',
  kinderbetreuung: 'Oft 2/3 und Höchstbetrag pro Kind — bitte prüfen.',
  spenden: 'Höchstgrenzen / begünstigte Empfänger — bitte prüfen.',
  vorsorge: 'Höchstbeträge Vorsorge — bitte prüfen.',
  werbungskosten:
    'Arbeitnehmer-Pauschbetrag kann greifen — Einzelbelege nur wenn höher.',
  vermietung_verpachtung: 'Anlage V zuordnen — bitte prüfen.',
};

export function normalizeTaxCountry(
  country?: string | null
): TaxCountryCode {
  const c = (country || 'DE').toUpperCase();
  if (c in CATALOGS) return c as TaxCountryCode;
  return 'DE';
}

export function getDeductibleCatalog(
  country?: string | null
): CountryDeductibleCatalog {
  return CATALOGS[normalizeTaxCountry(country)];
}

function blobMatches(entry: DeductibleCatalogEntry, blob: string): boolean {
  for (const p of entry.matchPatterns) {
    if (blob.includes(p.toLowerCase())) return true;
  }
  return false;
}

function aliasHit(
  aliases: string[] | undefined,
  value: string | null | undefined
): boolean {
  if (!aliases?.length || !value) return false;
  const v = value.toLowerCase();
  return aliases.some((a) => v.includes(a.toLowerCase()) || a.toLowerCase() === v);
}

/**
 * Resolve best deductible catalog entry for a document.
 */
export function matchDeductibleBucket(input: {
  country?: string | null;
  fileName?: string | null;
  content?: string | null;
  categoryName?: string | null;
  taxCategory?: string | null;
}): DeductibleMatchResult {
  const catalog = getDeductibleCatalog(input.country);
  const blob = [
    input.fileName || '',
    input.content || '',
    input.categoryName || '',
    input.taxCategory || '',
  ]
    .join('\n')
    .toLowerCase();

  let best: DeductibleCatalogEntry | null = null;
  for (const entry of catalog.entries) {
    const hit =
      blobMatches(entry, blob) ||
      aliasHit(entry.taxCategoryAliases, input.taxCategory) ||
      aliasHit(entry.categoryAliases, input.categoryName);
    if (!hit) continue;
    if (!best || entry.priority > best.priority) best = entry;
  }

  if (!best) {
    return {
      country: catalog.country,
      completeness: catalog.completeness,
      entry: null,
      bucket: 'unclear',
      labelDe: DEDUCTIBLE_BUCKET_LABELS_DE.unclear,
      typicallyDeductibleNoteDe:
        'Keine klare Abzugs-Kategorie erkannt — bitte manuell zuordnen. Typischerweise abziehbar nur nach Prüfung.',
      caveatDe: null,
      kind: 'unclear',
      suggestTaxRelevant: false,
      incompleteNoticeDe: catalog.incompleteNoticeDe,
      disclaimerDe: catalog.disclaimerDe,
    };
  }

  return {
    country: catalog.country,
    completeness: catalog.completeness,
    entry: best,
    bucket: best.bucket,
    labelDe: best.labelDe,
    typicallyDeductibleNoteDe: best.typicallyDeductibleNoteDe,
    caveatDe:
      best.caveatDe ||
      DEDUCTIBLE_BUCKET_CAVEATS_DE[best.bucket] ||
      null,
    kind: best.kind,
    suggestTaxRelevant: best.suggestTaxRelevant,
    incompleteNoticeDe: catalog.incompleteNoticeDe,
    disclaimerDe: catalog.disclaimerDe,
  };
}

export function isExpenseDeductibleBucket(bucket: DeductibleBucketId): boolean {
  return ![
    'income',
    'tax_payment',
    'non_deductible',
    'unclear',
  ].includes(bucket);
}
