/**
 * Country-aware deductible catalog resolver.
 * DE = structured; other countries = stub/partial with incomplete notice.
 * RUN 2.1: NO silent DE fallback for unknown/missing — use CountryRuleRegistry.
 */

import type { TaxCountryCode } from '@/lib/tax/country-config';
import { resolveCountryNoFallback } from '@/lib/tax/country-rule-registry';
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

/**
 * @deprecated Prefer resolveCatalogCountry — does not invent DE for unknown codes.
 * Kept for legacy callers that still expect a TaxCountryCode; returns null when unresolved/unsupported.
 */
export function normalizeTaxCountry(
  country?: string | null
): TaxCountryCode | null {
  const resolved = resolveCountryNoFallback(country);
  if (resolved.status !== 'resolved') return null;
  if (resolved.code in CATALOGS) return resolved.code as TaxCountryCode;
  return null;
}

const UNSUPPORTED_CATALOG: CountryDeductibleCatalog = {
  country: 'UNSUPPORTED',
  completeness: 'stub',
  disclaimerDe:
    'Kein Abzugskatalog: Land unbekannt oder nicht unterstützt. DE-Regeln werden nicht angewandt.',
  incompleteNoticeDe:
    'Land unresolved/unsupported — kein DE-Fallback auf den deutschen Abzugskatalog.',
  entries: [],
};

export function getDeductibleCatalog(
  country?: string | null
): CountryDeductibleCatalog {
  const resolved = resolveCountryNoFallback(country);
  if (resolved.status === 'resolved' && resolved.code in CATALOGS) {
    return CATALOGS[resolved.code as TaxCountryCode];
  }
  // CH/ES keep their own stub catalogs via REGISTRY; unknown → empty, never DE
  return {
    ...UNSUPPORTED_CATALOG,
    country: 'UNSUPPORTED',
    incompleteNoticeDe:
      resolved.status === 'unresolved'
        ? 'Steuerland nicht gesetzt — kein DE-Fallback.'
        : `Kein Abzugskatalog für ${resolved.code} — DE-Regeln werden nicht angewandt.`,
  };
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
