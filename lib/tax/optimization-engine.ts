/**
 * Tax Optimization Engine — rules/catalog driven, separate from LLM.
 * AI may explain results later; it must not invent eligibility or amounts.
 * Hilfsmittel only — no guaranteed savings, no Steuerberatung.
 */

import {
  getDeductibleCatalog,
  type DeductibleBucketId,
} from '@/lib/tax/deductible-catalog';
import {
  buildCockpitPotentialTips,
  tipThemeToBucket,
  type CockpitPotentialTip,
  type CockpitTipsBucketTotals,
  type CockpitTipsProfile,
} from '@/lib/tax/cockpit-potential-tips';
import { DE_BUCKET_LIMIT_RULES } from '@/lib/tax/deductible-limits';
import { OPTIMIZER_DISCLAIMER_DE } from '@/lib/tax/legal-disclaimers';

export const OPTIMIZATION_ENGINE_DISCLAIMER_DE = OPTIMIZER_DISCLAIMER_DE;

export type OptimizationPriority = 'high' | 'medium' | 'low';

export interface OptimizationRuleHit {
  id: string;
  titleDe: string;
  bodyDe: string;
  /** When this tip typically applies */
  eligibilityDe: string;
  /** What evidence / Belege are usually needed */
  evidenceNeededDe: string;
  /** Legal / practical caveats */
  caveatDe: string;
  priority: OptimizationPriority;
  theme: string;
  href: string;
  bucket: DeductibleBucketId | null;
  catalogEntryId: string | null;
  /** Orientation only — never a guaranteed saving */
  estimatedOrientationEur: number | null;
  source: 'cockpit_tip' | 'catalog_rule';
}

export interface OptimizationEngineResult {
  disclaimerDe: string;
  year: number | null;
  hits: OptimizationRuleHit[];
  catalogEntryCount: number;
  tipCount: number;
}

const EVIDENCE_BY_THEME: Record<string, string> = {
  werbungskosten:
    'Fahrtenbuch / Entfernung, Homeoffice-Tage, Arbeitsmittel-Rechnungen, Fortbildungsbelege',
  spenden: 'Zuwendungsbestätigung / Spendenquittung',
  haushaltsnahe_dienstleistungen:
    'Rechnung + Überweisungsnachweis (§35a), Arbeitskosten getrennt von Material',
  aussergewoehnliche_belastungen:
    'Arzt-/Apotheken-/Pflegebelege; Zumutbare Belastung beachten',
  kinderbetreuung: 'Kita-/Hort-/Tagespflege-Rechnung, Überweisung',
  vermietung_verpachtung:
    'Mietvertrag, Hausgeld, Zinsen, Instandhaltung, AfA-Unterlagen',
  sonderausgaben: 'Versicherungsbeiträge, Spenden, Kirchensteuer-Nachweise',
  profile: 'Angaben im Steuerprofil / Rechner-Entwurf ergänzen und bestätigen',
  documents: 'Belege hochladen und Relevanz bestätigen',
  grenzgaenger: 'Lohnausweis, Quellensteuer, Ansässigkeitsnachweis',
  kirchensteuer: 'Lohnsteuerbescheinigung / Kirchensteuer-Ausweis',
  kapital: 'Jahressteuerbescheinigung der Bank',
};

function eligibilityFromTip(tip: CockpitPotentialTip): string {
  if (tip.theme === 'profile') {
    return 'Wenn Profil-/Rechner-Angaben unvollständig sind';
  }
  if (tip.theme === 'documents') {
    return 'Wenn Belege fehlen oder noch unklar sind';
  }
  return `Wenn Thema „${tip.theme}“ laut Profil/Belegen relevant erscheint (regelbasiert)`;
}

function catalogForBucket(
  country: string,
  bucket: DeductibleBucketId | null
) {
  if (!bucket) return null;
  const catalog = getDeductibleCatalog(country);
  return catalog.entries.find((e) => e.bucket === bucket) ?? null;
}

function caveatForTip(tip: CockpitPotentialTip, country: string): string {
  const bucket = tipThemeToBucket(tip.theme);
  // DE limit notes only for DE — never apply DE rules to other countries
  if (
    country === 'DE' &&
    bucket &&
    DE_BUCKET_LIMIT_RULES[bucket]?.ruleNoteDe
  ) {
    return DE_BUCKET_LIMIT_RULES[bucket]!.ruleNoteDe;
  }
  const entry = catalogForBucket(country, bucket);
  if (entry?.caveatDe) return entry.caveatDe;
  return 'Unverbindlich / bitte Voraussetzungen prüfen. Keine Garantie auf Abzug oder Ersparnis.';
}

function evidenceForTip(tip: CockpitPotentialTip): string {
  return (
    EVIDENCE_BY_THEME[tip.theme] ??
    'Passende Belege hochladen und im Cockpit als relevant bestätigen'
  );
}

/**
 * Run the deterministic optimization engine.
 * Country-aware: DE catalog/limits only for DE — never apply DE rules elsewhere.
 */
export function runOptimizationEngine(input: {
  profile: CockpitTipsProfile;
  buckets: CockpitTipsBucketTotals;
  totalIncome: number | null;
  confirmedDocCount: number;
  unclearDocCount: number;
  year?: number | null;
  /** Optional: only include themes matching these buckets */
  focusBuckets?: DeductibleBucketId[];
}): OptimizationEngineResult {
  // RUN 2.1: no silent DE fallback — unresolved/unsupported get empty catalog
  const countryRaw = input.profile.country;
  const country = (countryRaw || '').toUpperCase() || 'UNRESOLVED';
  const catalog = getDeductibleCatalog(countryRaw);

  const tips = buildCockpitPotentialTips({
    profile: input.profile,
    buckets: input.buckets,
    totalIncome: input.totalIncome,
    confirmedDocCount: input.confirmedDocCount,
    unclearDocCount: input.unclearDocCount,
  });

  const focus = input.focusBuckets?.length
    ? new Set(input.focusBuckets)
    : null;

  const hits: OptimizationRuleHit[] = tips
    .map((tip): OptimizationRuleHit => {
      const bucket = tipThemeToBucket(tip.theme);
      const entry = catalogForBucket(country, bucket);
      return {
        id: `rule-${tip.id}`,
        titleDe: tip.titleDe,
        bodyDe: tip.bodyDe,
        eligibilityDe: eligibilityFromTip(tip),
        evidenceNeededDe: evidenceForTip(tip),
        caveatDe: caveatForTip(tip, country),
        priority: tip.priority,
        theme: tip.theme,
        href: tip.href.startsWith('/')
          ? tip.href === '/settings'
            ? '/tax-intelligence?tab=profile'
            : tip.href === '/calculator'
              ? '/tax-intelligence?tab=simulator'
              : tip.href
          : tip.href,
        bucket,
        catalogEntryId: entry?.id ?? null,
        estimatedOrientationEur: null,
        source: 'cockpit_tip',
      };
    })
    .filter((h) => (focus && h.bucket ? focus.has(h.bucket) : true));

  // Catalog coverage: DE full catalog only. Other countries use stub catalog
  // entries without inventing DE eligibility.
  if (!focus && country === 'DE') {
    const coveredThemes = new Set(hits.map((h) => h.theme));
    for (const entry of catalog.entries) {
      if (entry.kind !== 'expense' || !entry.suggestTaxRelevant) continue;
      if (entry.bucket === 'other_deductible' || entry.bucket === 'unclear') {
        continue;
      }
      if (coveredThemes.has(entry.bucket)) continue;
      const amount = bucketAmount(input.buckets, entry.bucket);
      if (amount > 0) continue;
      hits.push({
        id: `catalog-${entry.id}`,
        titleDe: `${entry.labelDe} — Belege prüfen?`,
        bodyDe: entry.typicallyDeductibleNoteDe,
        eligibilityDe:
          'Wenn solche Kosten im Veranlagungszeitraum angefallen sind (Katalogregel)',
        evidenceNeededDe:
          EVIDENCE_BY_THEME[entry.bucket] ??
          'Rechnung / Nachweis hochladen und Relevanz bestätigen',
        caveatDe: entry.caveatDe ?? catalog.disclaimerDe,
        priority: 'low',
        theme: entry.bucket,
        href: '/documents',
        bucket: entry.bucket,
        catalogEntryId: entry.id,
        estimatedOrientationEur: null,
        source: 'catalog_rule',
      });
      coveredThemes.add(entry.bucket);
      if (hits.filter((h) => h.source === 'catalog_rule').length >= 3) break;
    }
  }

  const priorityRank: Record<OptimizationPriority, number> = {
    high: 0,
    medium: 1,
    low: 2,
  };

  hits.sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]);

  const disclaimerDe =
    country === 'DE'
      ? OPTIMIZATION_ENGINE_DISCLAIMER_DE
      : [
          OPTIMIZATION_ENGINE_DISCLAIMER_DE,
          catalog.incompleteNoticeDe ||
            (country === 'UNRESOLVED'
              ? 'Steuerland nicht gesetzt — kein DE-Fallback.'
              : `Kein vollständiger Abzugskatalog für ${country} — DE-Regeln werden nicht angewandt.`),
        ]
          .filter(Boolean)
          .join(' ');

  return {
    disclaimerDe,
    year: input.year ?? null,
    hits: hits.slice(0, 12),
    catalogEntryCount: catalog.entries.length,
    tipCount: tips.length,
  };
}

function bucketAmount(
  buckets: CockpitTipsBucketTotals,
  bucket: DeductibleBucketId
): number {
  switch (bucket) {
    case 'werbungskosten':
      return buckets.werbungskosten;
    case 'sonderausgaben':
      return buckets.sonderausgaben;
    case 'aussergewoehnliche_belastungen':
      return buckets.aussergewoehnlicheBelastungen;
    case 'vorsorge':
      return buckets.vorsorge;
    case 'haushaltsnahe_dienstleistungen':
      return buckets.haushaltsnahe;
    case 'handwerkerleistungen':
      return buckets.handwerker;
    case 'kinderbetreuung':
      return buckets.kinderbetreuung;
    case 'vermietung_verpachtung':
      return buckets.vermietung;
    case 'spenden':
      return buckets.spenden;
    default:
      return buckets.other;
  }
}

export function emptyBucketTotals(): CockpitTipsBucketTotals {
  return {
    werbungskosten: 0,
    sonderausgaben: 0,
    aussergewoehnlicheBelastungen: 0,
    vorsorge: 0,
    haushaltsnahe: 0,
    handwerker: 0,
    kinderbetreuung: 0,
    vermietung: 0,
    spenden: 0,
    other: 0,
  };
}
