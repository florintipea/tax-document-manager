/**
 * Country-aware deductible catalog types.
 * Hilfsmittel only — never „laut Gesetz garantiert abziehbar“.
 */

import type { TaxCountryCode } from '@/lib/tax/country-config';

export type DeductibleCatalogCompleteness = 'full' | 'partial' | 'stub';

/** Stable bucket ids used in cockpit aggregation */
export type DeductibleBucketId =
  | 'werbungskosten'
  | 'sonderausgaben'
  | 'vorsorge'
  | 'aussergewoehnliche_belastungen'
  | 'haushaltsnahe_dienstleistungen'
  | 'handwerkerleistungen'
  | 'kinderbetreuung'
  | 'vermietung_verpachtung'
  | 'spenden'
  | 'income'
  | 'tax_payment'
  | 'other_deductible'
  | 'non_deductible'
  | 'unclear';

export interface DeductibleCatalogEntry {
  id: string;
  bucket: DeductibleBucketId;
  /** Short UI label (prefer DE / locale-neutral key) */
  labelDe: string;
  /** Honest framing — never guarantee */
  typicallyDeductibleNoteDe: string;
  /** Thresholds / Höchstbeträge / zumutbare Belastung — short Hilfsmittel */
  caveatDe: string | null;
  /** Match against filename + content + category + taxCategory */
  matchPatterns: string[];
  /** Map from existing taxLineCategory / beleg categories when present */
  taxCategoryAliases?: string[];
  categoryAliases?: string[];
  /** Prefer expense path in cockpit */
  kind: 'expense' | 'income' | 'tax_payment' | 'unclear';
  /** Suggest taxRelevant when matched + amount (soft path still applies) */
  suggestTaxRelevant: boolean;
  /** Sort priority when multiple match (higher wins) */
  priority: number;
}

export interface CountryDeductibleCatalog {
  /** Tax country or UNSUPPORTED when unresolved/unknown — never silent DE */
  country: TaxCountryCode | 'UNSUPPORTED';
  completeness: DeductibleCatalogCompleteness;
  incompleteNoticeDe: string | null;
  entries: DeductibleCatalogEntry[];
  /** Global disclaimer for this country catalog */
  disclaimerDe: string;
}

export interface DeductibleMatchResult {
  country: TaxCountryCode | 'UNSUPPORTED';
  completeness: DeductibleCatalogCompleteness;
  entry: DeductibleCatalogEntry | null;
  bucket: DeductibleBucketId;
  labelDe: string;
  typicallyDeductibleNoteDe: string;
  caveatDe: string | null;
  kind: DeductibleCatalogEntry['kind'];
  suggestTaxRelevant: boolean;
  incompleteNoticeDe: string | null;
  disclaimerDe: string;
}
