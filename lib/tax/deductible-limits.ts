/**
 * Unified bottom legal-limit / rule notes for deductible buckets (DE-first).
 * Data-driven Hilfsmittel — „laut typischer gesetzlicher Lage / bitte prüfen“.
 * Never claims guaranteed deduction.
 */

import type { DeductibleBucketId } from '@/lib/tax/deductible-catalog/types';
import {
  estimateZumutbareBelastung,
  ZUMUTBARE_BELASTUNG_DISCLAIMER_DE,
  ZUMUTBARE_BELASTUNG_RULE_DE,
} from '@/lib/tax/zumutbare-belastung';

export const LIMIT_HINT_DISCLAIMER_DE =
  'Unverbindlich — laut typischer gesetzlicher Lage / bitte prüfen. Keine Steuerberatung, keine Garantie auf Abzug.';

export type DeductibleLimitKind =
  | 'threshold_above'
  | 'cap_absolute'
  | 'cap_relative_income'
  | 'fraction_with_cap'
  | 'conditions_only';

export interface DeductibleLimitRule {
  bucket: DeductibleBucketId;
  titleDe: string;
  ruleNoteDe: string;
  kind: DeductibleLimitKind;
  absoluteCapEur?: number | null;
  taxCreditCapEur?: number | null;
  deductibleFraction?: number | null;
  incomeCapRate?: number | null;
  pauschbetragEur?: number | null;
  needsIncome?: boolean;
  needsChildren?: boolean;
}

/** DE orientation values — Hilfsmittel, may change by year/law */
export const DE_BUCKET_LIMIT_RULES: Partial<
  Record<DeductibleBucketId, DeductibleLimitRule>
> = {
  aussergewoehnliche_belastungen: {
    bucket: 'aussergewoehnliche_belastungen',
    titleDe: 'Zumutbare Belastung (Eigenanteil)',
    ruleNoteDe: ZUMUTBARE_BELASTUNG_RULE_DE,
    kind: 'threshold_above',
    needsIncome: true,
    needsChildren: true,
  },
  werbungskosten: {
    bucket: 'werbungskosten',
    titleDe: 'Arbeitnehmer-Pauschbetrag',
    ruleNoteDe:
      'Laut typischer gesetzlicher Lage greift oft der Arbeitnehmer-Pauschbetrag (Orientierung ca. 1.230 €/Jahr). Einzelbelege (Fahrt, Homeoffice, Fortbildung …) helfen typischerweise erst, wenn die Summe der Werbungskosten diesen Pauschbetrag übersteigt — nur der darüber liegende Teil wirkt zusätzlich. Unverbindlich / bitte prüfen.',
    kind: 'threshold_above',
    pauschbetragEur: 1230,
  },
  haushaltsnahe_dienstleistungen: {
    bucket: 'haushaltsnahe_dienstleistungen',
    titleDe: '§35a Haushaltsnahe Dienstleistungen',
    ruleNoteDe:
      'Laut typischer gesetzlicher Lage (§35a): oft Steuerermäßigung auf Arbeitskosten (nicht Material), Rechnung + Überweisung üblich; Höchstgrenzen beachten. Keine Barzahlung ohne ordnungsgemäßen Beleg. Unverbindlich / bitte prüfen.',
    kind: 'cap_absolute',
    absoluteCapEur: 20000,
    taxCreditCapEur: 4000,
  },
  handwerkerleistungen: {
    bucket: 'handwerkerleistungen',
    titleDe: '§35a Handwerkerleistungen',
    ruleNoteDe:
      'Laut typischer gesetzlicher Lage (§35a Handwerker): typischerweise nur Arbeitskosten (kein Material), Rechnung + Überweisung; jährlicher Höchstbetrag für die Steuerermäßigung. Unverbindlich / bitte prüfen.',
    kind: 'cap_absolute',
    absoluteCapEur: 6000,
    taxCreditCapEur: 1200,
  },
  spenden: {
    bucket: 'spenden',
    titleDe: 'Spenden / Zuwendungsbestätigung',
    ruleNoteDe:
      'Laut typischer gesetzlicher Lage: Zuwendungsbestätigung / Quittung erforderlich; begünstigte Empfänger; oft Höchstgrenze relativ zum Gesamtbetrag der Einkünfte. Unverbindlich / bitte prüfen.',
    kind: 'cap_relative_income',
    incomeCapRate: 0.2,
    needsIncome: true,
  },
  vorsorge: {
    bucket: 'vorsorge',
    titleDe: 'Vorsorgeaufwendungen — Höchstbeträge',
    ruleNoteDe:
      'Laut typischer gesetzlicher Lage unterliegen Vorsorgeaufwendungen (Basis-/sonstige Vorsorge) Höchstbeträgen; Art der Versicherung entscheidet. Unverbindlich / bitte prüfen — kein vollständiger Tarifrechner.',
    kind: 'cap_absolute',
    absoluteCapEur: 1900,
  },
  kinderbetreuung: {
    bucket: 'kinderbetreuung',
    titleDe: 'Kinderbetreuungskosten — Anteil & Höchstbetrag',
    ruleNoteDe:
      'Laut typischer gesetzlicher Lage sind Kinderbetreuungskosten oft nur anteilig (z. B. 2/3) und bis zu einem Höchstbetrag pro Kind absetzbar — Alter und Nachweis prüfen. Unverbindlich.',
    kind: 'fraction_with_cap',
    deductibleFraction: 2 / 3,
    absoluteCapEur: 4000,
    needsChildren: true,
  },
  sonderausgaben: {
    bucket: 'sonderausgaben',
    titleDe: 'Sonderausgaben — Pauschale / Voraussetzungen',
    ruleNoteDe:
      'Laut typischer gesetzlicher Lage können Sonderausgaben Pauschbeträgen und besonderen Voraussetzungen unterliegen. Einzelpositionen nur nach Prüfung. Unverbindlich.',
    kind: 'conditions_only',
    pauschbetragEur: 36,
  },
  vermietung_verpachtung: {
    bucket: 'vermietung_verpachtung',
    titleDe: 'Vermietung & Verpachtung — Zuordnung',
    ruleNoteDe:
      'Laut typischer gesetzlicher Lage gehören V&V-Kosten zur Anlage V (Werbungskosten der Vermietung); Vermietungsabsicht, AfA und Betriebskosten korrekt zuordnen. Unverbindlich / bitte prüfen.',
    kind: 'conditions_only',
  },
};

export interface DeductibleLimitHint {
  bucket: DeductibleBucketId;
  titleDe: string;
  ruleNoteDe: string;
  estimateNoteDe: string;
  missingDataNoteDe: string | null;
  disclaimerDe: string;
  estimated: boolean;
  thresholdOrCapEur: number | null;
  yearBucketTotal: number;
  remainingOrAbove: number | null;
}

export interface BuildLimitHintInput {
  bucket: DeductibleBucketId;
  country?: string | null;
  currentAmount?: number | null;
  priorBucketTotal?: number | null;
  totalIncome?: number | null;
  deFilingMode?: string | null;
  numberOfChildren?: number | null;
}

function formatEur(n: number): string {
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(n);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Build bottom limit/rule hint for a deductible bucket, or null if none.
 */
export function buildDeductibleLimitHint(
  input: BuildLimitHintInput
): DeductibleLimitHint | null {
  // RUN 2.1: missing/unknown ≠ DE — never apply DE limit rules via silent fallback
  const country = (input.country || '').toUpperCase();
  const rule = DE_BUCKET_LIMIT_RULES[input.bucket];
  if (!rule) return null;

  const prior = Math.max(0, num(input.priorBucketTotal));
  const current = Math.max(0, num(input.currentAmount));
  const yearTotal = round2(prior + current);
  const income = num(input.totalIncome);
  const kids = Math.max(0, Math.floor(input.numberOfChildren ?? 0));

  if (country !== 'DE') {
    return {
      bucket: input.bucket,
      titleDe: rule.titleDe,
      ruleNoteDe: country
        ? `Keine DE-Grenzen für ${country} — DE-Regeln werden nicht angewandt.`
        : 'Steuerland nicht gesetzt — kein DE-Fallback auf Grenzregeln.',
      estimateNoteDe:
        'Für dieses Land ist die Grenzenschätzung noch nicht hinterlegt.',
      missingDataNoteDe: 'Kein DE-Fallback — bitte lokal prüfen.',
      disclaimerDe: LIMIT_HINT_DISCLAIMER_DE,
      estimated: false,
      thresholdOrCapEur: null,
      yearBucketTotal: yearTotal,
      remainingOrAbove: null,
    };
  }

  if (input.bucket === 'aussergewoehnliche_belastungen') {
    const z = estimateZumutbareBelastung({
      totalIncome: input.totalIncome,
      deFilingMode: input.deFilingMode,
      numberOfChildren: input.numberOfChildren,
      priorAgbTotal: prior,
      currentAmount: current,
    });
    return {
      bucket: input.bucket,
      titleDe: rule.titleDe,
      ruleNoteDe: z.ruleNoteDe,
      estimateNoteDe: z.estimateNoteDe,
      missingDataNoteDe: z.missingDataNoteDe,
      disclaimerDe: ZUMUTBARE_BELASTUNG_DISCLAIMER_DE,
      estimated: z.estimated,
      thresholdOrCapEur: z.thresholdEur,
      yearBucketTotal: z.agbYearTotal,
      remainingOrAbove:
        z.remainingToThreshold != null && z.remainingToThreshold > 0
          ? z.remainingToThreshold
          : z.amountAboveThreshold,
    };
  }

  let estimateNoteDe = '';
  let missingDataNoteDe: string | null = null;
  let estimated = false;
  let thresholdOrCapEur: number | null = null;
  let remainingOrAbove: number | null = null;

  if (rule.kind === 'threshold_above' && rule.pauschbetragEur != null) {
    thresholdOrCapEur = rule.pauschbetragEur;
    estimated = true;
    const above = round2(Math.max(0, yearTotal - rule.pauschbetragEur));
    const remaining = round2(Math.max(0, rule.pauschbetragEur - yearTotal));
    remainingOrAbove = remaining > 0 ? remaining : above;
    if (yearTotal <= 0) {
      estimateNoteDe = `Orientierung Pauschbetrag ca. ${formatEur(rule.pauschbetragEur)}. Noch keine WK-Belege in der Summe — Einzelbelege helfen typischerweise erst oberhalb dieses Betrags.`;
    } else if (remaining > 0) {
      estimateNoteDe = `WK-Summe (inkl. dieses Belegs): ca. ${formatEur(yearTotal)}. Bis zum Pauschbetrag (ca. ${formatEur(rule.pauschbetragEur)}) fehlen grob noch ${formatEur(remaining)} — darüber hinaus könnte etwas zusätzlich wirken (unverbindlich).`;
    } else {
      estimateNoteDe = `WK-Summe ca. ${formatEur(yearTotal)} liegt grob ${formatEur(above)} über dem Pauschbetrag (ca. ${formatEur(rule.pauschbetragEur)}) — dieser Überhang könnte typischerweise zusätzlich wirken (unverbindlich).`;
    }
  } else if (rule.kind === 'cap_absolute') {
    const cap = rule.absoluteCapEur ?? null;
    thresholdOrCapEur = cap;
    if (cap != null) {
      estimated = true;
      const room = round2(Math.max(0, cap - yearTotal));
      remainingOrAbove = room;
      estimateNoteDe = `Summe in diesem Bucket ca. ${formatEur(yearTotal)} von grob ${formatEur(cap)} Orientierungs-Höchstbetrag (Bemessungsgrundlage).`;
      if (rule.taxCreditCapEur != null) {
        estimateNoteDe += ` Steuerermäßigung oft max. ca. ${formatEur(rule.taxCreditCapEur)} (unverbindlich).`;
      }
      estimateNoteDe +=
        room > 0
          ? ` Verbleibender Spielraum grob ${formatEur(room)}.`
          : ' Cap grob erreicht/überschritten — bitte prüfen.';
    } else {
      estimateNoteDe = 'Höchstbetrag: siehe Regel oben — bitte prüfen.';
    }
    if (rule.bucket === 'vorsorge') {
      estimateNoteDe +=
        ' Die genannte Zahl ist nur eine grobe Orientierung für Teile der Vorsorge — Basisvorsorge kann andere Grenzen haben.';
    }
  } else if (rule.kind === 'cap_relative_income') {
    if (income <= 0) {
      missingDataNoteDe =
        'Einkommen im Steuerprofil / Rechner fehlt — relative Höchstgrenze (z. B. % der Einkünfte) kann nicht geschätzt werden. Regel oben gilt trotzdem.';
      estimateNoteDe =
        'Spenden-Summe bisher: ' +
        (yearTotal > 0 ? `ca. ${formatEur(yearTotal)}` : 'noch keine') +
        ' — Cap relativ zum Einkommen ohne Einkommensangabe nicht berechenbar.';
    } else {
      const rate = rule.incomeCapRate ?? 0.2;
      const cap = round2(income * rate);
      thresholdOrCapEur = cap;
      estimated = true;
      const room = round2(Math.max(0, cap - yearTotal));
      remainingOrAbove = room;
      estimateNoteDe = `Spenden-Summe ca. ${formatEur(yearTotal)}; grobe Höchstgrenze ~${Math.round(rate * 100)} % von ${formatEur(income)} ≈ ${formatEur(cap)}. Verbleibend grob ${formatEur(room)} (unverbindlich, Ausnahmen möglich).`;
    }
  } else if (rule.kind === 'fraction_with_cap') {
    const frac = rule.deductibleFraction ?? 2 / 3;
    const perChildCap = rule.absoluteCapEur ?? 4000;
    const childCount = kids > 0 ? kids : 1;
    const capTotal = perChildCap * childCount;
    thresholdOrCapEur = capTotal;
    estimated = yearTotal > 0;
    const countable = round2(yearTotal * frac);
    const withinCap = round2(Math.min(countable, capTotal));
    remainingOrAbove = round2(Math.max(0, capTotal - withinCap));
    estimateNoteDe = `Betreuungskosten-Summe ca. ${formatEur(yearTotal)} → grob ${Math.round(frac * 100)} % ≈ ${formatEur(countable)}, begrenzt auf ca. ${formatEur(perChildCap)}/Kind`;
    if (kids > 0) {
      estimateNoteDe += ` (${kids} Kind(er), Cap-Summe ca. ${formatEur(capTotal)})`;
    } else {
      missingDataNoteDe =
        'Kinderanzahl im Profil fehlt — Cap pro Kind angenommen (1). Bitte Zahl der Kinder im Steuerprofil setzen.';
      estimateNoteDe += ' (ohne Kinderangabe: 1 Kind angenommen)';
    }
    estimateNoteDe += `. Orientierungs-absetzbar grob ${formatEur(withinCap)} — unverbindlich.`;
  } else {
    estimateNoteDe =
      yearTotal > 0
        ? `Erfasste Summe in diesem Bucket: ca. ${formatEur(yearTotal)} — Voraussetzungen laut Regel oben prüfen.`
        : 'Noch keine Summe in diesem Bucket — Voraussetzungen laut Regel oben prüfen.';
    if (rule.pauschbetragEur != null) {
      estimateNoteDe += ` Pauschale-Orientierung ca. ${formatEur(rule.pauschbetragEur)}.`;
      thresholdOrCapEur = rule.pauschbetragEur;
    }
  }

  if (rule.needsIncome && income <= 0 && !missingDataNoteDe) {
    missingDataNoteDe =
      'Einkommen fehlt im Profil/Rechner — bitte ergänzen für genauere Grenzenschätzung.';
  }

  return {
    bucket: input.bucket,
    titleDe: rule.titleDe,
    ruleNoteDe: rule.ruleNoteDe,
    estimateNoteDe,
    missingDataNoteDe,
    disclaimerDe: LIMIT_HINT_DISCLAIMER_DE,
    estimated,
    thresholdOrCapEur,
    yearBucketTotal: yearTotal,
    remainingOrAbove,
  };
}

export function bucketHasLimitRule(bucket: DeductibleBucketId): boolean {
  return Boolean(DE_BUCKET_LIMIT_RULES[bucket]);
}
