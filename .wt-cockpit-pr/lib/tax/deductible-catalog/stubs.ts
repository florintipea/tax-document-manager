/**
 * Non-DE catalogs: honest Level stubs / partial lists — marked incomplete.
 * Prefer expanding DE first; do not fake completeness.
 */

import type {
  CountryDeductibleCatalog,
  DeductibleCatalogEntry,
} from '@/lib/tax/deductible-catalog/types';
import type { TaxCountryCode } from '@/lib/tax/country-config';

const STUB_DISCLAIMER =
  'Katalog unvollständig (Stub) — nur grobe Orientierung. Typischerweise abziehbar / bitte prüfen. Keine Steuerberatung.';

function stubEntry(
  partial: Pick<
    DeductibleCatalogEntry,
    'id' | 'bucket' | 'labelDe' | 'matchPatterns' | 'kind'
  > &
    Partial<DeductibleCatalogEntry>
): DeductibleCatalogEntry {
  return {
    typicallyDeductibleNoteDe:
      'Typischerweise prüfbar — Katalog für dieses Land noch unvollständig.',
    caveatDe: 'Landesregeln unvollständig hinterlegt — bitte lokal prüfen.',
    suggestTaxRelevant: true,
    priority: 40,
    ...partial,
  };
}

function makeStub(
  country: TaxCountryCode,
  entries: DeductibleCatalogEntry[],
  completeness: CountryDeductibleCatalog['completeness'] = 'stub'
): CountryDeductibleCatalog {
  return {
    country,
    completeness,
    incompleteNoticeDe: `Abzugskatalog für ${country} ist ${completeness === 'partial' ? 'teilweise' : 'nur als Stub'} hinterlegt — keine Vollständigkeit.`,
    disclaimerDe: STUB_DISCLAIMER,
    entries,
  };
}

export const US_DEDUCTIBLE_CATALOG = makeStub('US', [
  stubEntry({
    id: 'us-medical',
    bucket: 'aussergewoehnliche_belastungen',
    labelDe: 'Medical expenses (US stub)',
    matchPatterns: ['medical', 'pharmacy', 'hospital', 'doctor'],
    kind: 'expense',
    taxCategoryAliases: ['medicalExpenses'],
  }),
  stubEntry({
    id: 'us-charity',
    bucket: 'spenden',
    labelDe: 'Charitable contributions (US stub)',
    matchPatterns: ['donation', 'charit', 'nonprofit'],
    kind: 'expense',
    taxCategoryAliases: ['charitableContributions'],
  }),
  stubEntry({
    id: 'us-mortgage',
    bucket: 'other_deductible',
    labelDe: 'Mortgage interest (US stub)',
    matchPatterns: ['mortgage', 'interest'],
    kind: 'expense',
    taxCategoryAliases: ['mortgageInterest'],
  }),
]);

export const CA_DEDUCTIBLE_CATALOG = makeStub('CA', [
  stubEntry({
    id: 'ca-medical',
    bucket: 'aussergewoehnliche_belastungen',
    labelDe: 'Medical (CA stub)',
    matchPatterns: ['medical', 'pharmacy', 'dental'],
    kind: 'expense',
  }),
  stubEntry({
    id: 'ca-rrsp',
    bucket: 'vorsorge',
    labelDe: 'RRSP / retirement (CA stub)',
    matchPatterns: ['rrsp', 'retirement'],
    kind: 'expense',
  }),
]);

export const AT_DEDUCTIBLE_CATALOG = makeStub(
  'AT',
  [
    stubEntry({
      id: 'at-wk',
      bucket: 'werbungskosten',
      labelDe: 'Werbungskosten (AT partial)',
      matchPatterns: ['werbungskosten', 'fahrt', 'fortbildung'],
      kind: 'expense',
    }),
    stubEntry({
      id: 'at-sonder',
      bucket: 'sonderausgaben',
      labelDe: 'Sonderausgaben (AT partial)',
      matchPatterns: ['sonderausgabe', 'spende', 'kirchenbeitrag'],
      kind: 'expense',
    }),
    stubEntry({
      id: 'at-agb',
      bucket: 'aussergewoehnliche_belastungen',
      labelDe: 'Außergewöhnliche Belastungen (AT partial)',
      matchPatterns: ['apotheke', 'arzt', 'gesundheit'],
      kind: 'expense',
    }),
  ],
  'partial'
);

export const CH_DEDUCTIBLE_CATALOG = makeStub(
  'CH',
  [
    stubEntry({
      id: 'ch-berufs',
      bucket: 'werbungskosten',
      labelDe: 'Berufskosten (CH partial)',
      matchPatterns: ['berufskosten', 'pendler', 'fahrt'],
      kind: 'expense',
    }),
    stubEntry({
      id: 'ch-saeule',
      bucket: 'vorsorge',
      labelDe: 'Säule 3a / Vorsorge (CH partial)',
      matchPatterns: ['säule', 'saeule', 'vorsorge', '3a'],
      kind: 'expense',
    }),
  ],
  'partial'
);

export const RO_DEDUCTIBLE_CATALOG = makeStub('RO', [
  stubEntry({
    id: 'ro-generic',
    bucket: 'other_deductible',
    labelDe: 'Abzug (RO stub)',
    matchPatterns: ['factura', 'cheltuieli', 'deduct'],
    kind: 'expense',
  }),
]);

export const ES_DEDUCTIBLE_CATALOG = makeStub('ES', [
  stubEntry({
    id: 'es-generic',
    bucket: 'other_deductible',
    labelDe: 'Deducción (ES stub)',
    matchPatterns: ['factura', 'gasto', 'deduccion'],
    kind: 'expense',
  }),
]);

export const GR_DEDUCTIBLE_CATALOG = makeStub('GR', [
  stubEntry({
    id: 'gr-generic',
    bucket: 'other_deductible',
    labelDe: 'Έκπτωση (GR stub)',
    matchPatterns: ['απόδειξη', 'δαπάνη', 'receipt'],
    kind: 'expense',
  }),
]);
