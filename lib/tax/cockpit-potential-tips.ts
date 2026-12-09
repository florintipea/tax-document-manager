/**
 * Data-driven „weiteres Potenzial“ tips for the live finance cockpit.
 * Legal tips & tricks only — Hilfsmittel / unverbindlich, keine Steuerberatung.
 */

import type { DeductibleBucketId } from '@/lib/tax/deductible-catalog/types';
import { DE_BUCKET_LIMIT_RULES } from '@/lib/tax/deductible-limits';
import { estimateZumutbareBelastung } from '@/lib/tax/zumutbare-belastung';

export type CockpitTipPriority = 'high' | 'medium' | 'low';

export interface CockpitPotentialTip {
  id: string;
  titleDe: string;
  bodyDe: string;
  href: string;
  priority: CockpitTipPriority;
  /** Bucket or theme this tip relates to */
  theme: string;
}

export interface CockpitTipsProfile {
  country?: string | null;
  hasEmploymentIncome?: boolean | null;
  hasSelfEmployment?: boolean | null;
  hasCapitalIncome?: boolean | null;
  hasRentalIncome?: boolean | null;
  isCrossBorder?: boolean | null;
  numberOfChildren?: number | null;
  deFilingMode?: string | null;
  steuerklasse?: string | null;
  religion?: string | null;
  partnerReligion?: string | null;
  /** True when calculator draft / profile has no usable income */
  incomeMissing?: boolean;
}

export interface CockpitTipsBucketTotals {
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
}

const WK_PAUSCH =
  DE_BUCKET_LIMIT_RULES.werbungskosten?.pauschbetragEur ?? 1230;
const SA_PAUSCH =
  DE_BUCKET_LIMIT_RULES.sonderausgaben?.pauschbetragEur ?? 36;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Build ordered tips from Steuerprofil + confirmed Beleg bucket totals.
 * Only legal, educational suggestions — never guarantee savings.
 */
export function buildCockpitPotentialTips(input: {
  profile: CockpitTipsProfile;
  buckets: CockpitTipsBucketTotals;
  totalIncome: number | null;
  /** Confirmed relevant doc count this year */
  confirmedDocCount: number;
  /** Unclear docs still to review */
  unclearDocCount: number;
}): CockpitPotentialTip[] {
  const tips: CockpitPotentialTip[] = [];
  const p = input.profile;
  const b = input.buckets;
  const income = input.totalIncome != null && input.totalIncome > 0
    ? input.totalIncome
    : null;
  const kids = Math.max(0, p.numberOfChildren ?? 0);
  const isEmployee = p.hasEmploymentIncome !== false;
  // RUN 2.1: no silent DE — missing/unknown country ≠ DE catalog tips
  const country = (p.country || '').toUpperCase();

  if (country !== 'DE') {
    tips.push({
      id: 'country-partial',
      titleDe: country
        ? 'Länderspezifischer Katalog unvollständig'
        : 'Steuerland nicht gesetzt',
      bodyDe: country
        ? `Für ${country} sind Abzugs-Hinweise nur teilweise hinterlegt — DE-Regeln werden nicht angewandt. Bitte lokal übliche Nachweise prüfen (unverbindlich, keine Steuerberatung).`
        : 'Bitte Steuerland im Profil setzen. Ohne Land kein DE-Fallback auf den deutschen Abzugskatalog.',
      href: '/settings',
      priority: 'medium',
      theme: 'profile',
    });
    return tips.slice(0, 8);
  }

  if (p.incomeMissing || income == null) {
    tips.push({
      id: 'profile-income',
      titleDe: 'Einkommen im Steuerprofil / Rechner ergänzen',
      bodyDe:
        'Ohne Brutto-/Einkünfte-Angabe können Steuerlast und Erstattung nur grob geschätzt werden. Tragen Sie Einkommen und Steuerklasse im Profil oder Rechner-Entwurf ein (Hilfsmittel).',
      href: '/settings',
      priority: 'high',
      theme: 'profile',
    });
  }

  if (!p.steuerklasse) {
    tips.push({
      id: 'profile-steuerklasse',
      titleDe: 'Steuerklasse prüfen',
      bodyDe:
        'Die Steuerklasse beeinflusst Lohnsteuer und Schätzungen. Bitte im Steuerprofil setzen — unverbindliche Orientierung.',
      href: '/settings',
      priority: 'high',
      theme: 'profile',
    });
  }

  if (input.unclearDocCount > 0) {
    tips.push({
      id: 'review-unclear',
      titleDe: `${input.unclearDocCount} Beleg(e) noch unklar`,
      bodyDe:
        'Unklare Belege fließen nicht in die Cockpit-Summe. In der Prüfliste als relevant/nicht relevant bestätigen — nur bestätigte Positionen zählen.',
      href: '/documents',
      priority: 'high',
      theme: 'documents',
    });
  }

  if (isEmployee && b.werbungskosten < WK_PAUSCH) {
    const gap = round2(WK_PAUSCH - b.werbungskosten);
    tips.push({
      id: 'wk-below-pausch',
      titleDe: 'Werbungskosten unter Arbeitnehmer-Pauschbetrag',
      bodyDe: `Aktuell ca. ${formatEur(b.werbungskosten)} erfasst — der Pauschbetrag (Orientierung ca. ${formatEur(WK_PAUSCH)}) greift typischerweise ohnehin. Einzelbelege (Fahrt, Homeoffice, Fortbildung) helfen oft erst, wenn die Summe den Pauschbetrag übersteigt (noch ca. ${formatEur(gap)}). Unverbindlich.`,
      href: '/calculator',
      priority: 'medium',
      theme: 'werbungskosten',
    });
  } else if (isEmployee && b.werbungskosten >= WK_PAUSCH) {
    tips.push({
      id: 'wk-above-pausch',
      titleDe: 'WK über Pauschbetrag — Nachweise prüfen',
      bodyDe:
        'Ihre erfassten Werbungskosten liegen grob über dem Pauschbetrag. Prüfen Sie, ob alle beruflichen Kosten (Pendeln, Homeoffice, Arbeitsmittel) vollständig und nachweisbar sind — unverbindlich.',
      href: '/documents',
      priority: 'low',
      theme: 'werbungskosten',
    });
  }

  if (b.spenden <= 0) {
    tips.push({
      id: 'spenden-missing',
      titleDe: 'Spenden / Zuwendungsbestätigungen',
      bodyDe:
        'Noch keine Spendenbelege im Cockpit. Zuwendungen an begünstigte Empfänger können typischerweise als Sonderausgaben prüfbar sein (Quittung/Zuwendungsbestätigung). Unverbindlich — bitte Voraussetzungen prüfen.',
      href: '/documents',
      priority: 'medium',
      theme: 'spenden',
    });
  }

  if (b.haushaltsnahe <= 0 && b.handwerker <= 0) {
    tips.push({
      id: 'section-35a',
      titleDe: '§35a Haushaltsnahe / Handwerkerleistungen',
      bodyDe:
        'Keine §35a-Belege erfasst. Reinigung, Garten, Pflegehilfe oder Handwerker-Arbeitskosten (Rechnung + Überweisung, oft nur Arbeitsanteil) können eine Steuerermäßigung ermöglichen — Höchstbeträge beachten. Unverbindlich.',
      href: '/documents',
      priority: 'medium',
      theme: 'haushaltsnahe_dienstleistungen',
    });
  } else if (b.handwerker > 0 && b.haushaltsnahe <= 0) {
    tips.push({
      id: 'section-35a-hh',
      titleDe: 'Auch haushaltsnahe Dienstleistungen (§35a)?',
      bodyDe:
        'Handwerkerbelege sind erfasst — prüfen Sie zusätzlich haushaltsnahe Dienstleistungen (z. B. Reinigung, Garten), falls vorhanden. Unverbindlich.',
      href: '/documents',
      priority: 'low',
      theme: 'haushaltsnahe_dienstleistungen',
    });
  }

  if (income != null) {
    const z = estimateZumutbareBelastung({
      totalIncome: income,
      deFilingMode: p.deFilingMode,
      numberOfChildren: kids,
    });
    const threshold = z.thresholdEur ?? null;
    if (
      threshold != null &&
      b.aussergewoehnlicheBelastungen > 0 &&
      b.aussergewoehnlicheBelastungen < threshold
    ) {
      tips.push({
        id: 'agb-below-threshold',
        titleDe: 'Außergewöhnliche Belastungen unter zumutbarer Belastung',
        bodyDe: `Erfasste AGB ca. ${formatEur(b.aussergewoehnlicheBelastungen)} — die zumutbare Belastung liegt grob bei ca. ${formatEur(threshold)}. Typischerweise wirkt nur der Betrag oberhalb dieser Schwelle. Belege weiter sammeln kann helfen — unverbindlich.`,
        href: '/documents',
        priority: 'medium',
        theme: 'aussergewoehnliche_belastungen',
      });
    } else if (threshold != null && b.aussergewoehnlicheBelastungen <= 0) {
      tips.push({
        id: 'agb-track',
        titleDe: 'Außergewöhnliche Belastungen tracken',
        bodyDe: `Orientierung zumutbare Belastung ca. ${formatEur(threshold)}. Krankheits-/Pflegekosten u. Ä. sammeln — oft erst oberhalb der Schwelle absetzbar. Unverbindlich / bitte prüfen.`,
        href: '/documents',
        priority: 'low',
        theme: 'aussergewoehnliche_belastungen',
      });
    }
  }

  if (kids > 0 && b.kinderbetreuung <= 0) {
    tips.push({
      id: 'kinderbetreuung',
      titleDe: 'Kinderbetreuungskosten prüfen',
      bodyDe: `Laut Profil: ${kids} Kind(er). Kita, Hort, Tagesmutter o. Ä. können typischerweise anteilig (z. B. 2/3, Cap/Kind) absetzbar sein — Nachweise hochladen. Unverbindlich.`,
      href: '/documents',
      priority: 'high',
      theme: 'kinderbetreuung',
    });
  }

  if (p.hasRentalIncome && b.vermietung <= 0) {
    tips.push({
      id: 'vv-costs',
      titleDe: 'Vermietung: Kosten & AfA dokumentieren',
      bodyDe:
        'Profil: Vermietung aktiv. Nebenkosten, Finanzierungzinsen, Instandhaltung und AfA der Anlage V zuordnen — Belege hochladen. Unverbindlich, keine vollständige V&V-Berechnung.',
      href: '/steuererklaerung',
      priority: 'high',
      theme: 'vermietung_verpachtung',
    });
  }

  if (p.isCrossBorder) {
    tips.push({
      id: 'grenzgaenger',
      titleDe: 'Grenzgänger: Auslandsbelege & Anrechnung',
      bodyDe:
        'Profil: Grenzgänger. Lohnausweis, Quellensteuer und Ansässigkeitsnachweise prüfen — ausländische Steuer kann ggf. angerechnet werden. Unverbindlich, DBA beachten.',
      href: '/grenzgaenger',
      priority: 'high',
      theme: 'grenzgaenger',
    });
  }

  const churchMember =
    (p.religion && p.religion !== 'keine') ||
    (p.partnerReligion && p.partnerReligion !== 'keine');
  if (churchMember) {
    tips.push({
      id: 'kirchensteuer',
      titleDe: 'Kirchensteuer im Rechner berücksichtigen',
      bodyDe:
        'Laut Profil Kirchenmitgliedschaft — Kirchensteuer kann die Gesamtsteuerlast beeinflussen. Im Steuerrechner/Profil prüfen (Hilfsmittel, keine Beratung).',
      href: '/calculator',
      priority: 'low',
      theme: 'kirchensteuer',
    });
  }

  if (b.sonderausgaben <= 0 && b.spenden <= 0) {
    tips.push({
      id: 'sa-pausch',
      titleDe: 'Sonderausgaben über Pauschbetrag',
      bodyDe: `Ohne Einzelbelege greift oft nur der geringe Sonderausgaben-Pauschbetrag (Orientierung ca. ${formatEur(SA_PAUSCH)}). Spenden, Versicherungsbeiträge o. Ä. separat prüfen. Unverbindlich.`,
      href: '/calculator',
      priority: 'low',
      theme: 'sonderausgaben',
    });
  }

  if (p.hasCapitalIncome) {
    tips.push({
      id: 'kapital',
      titleDe: 'Kapitalerträge: Steuerbescheinigung',
      bodyDe:
        'Profil: Kapitaleinkünfte. Jahressteuerbescheinigung der Bank hochladen — Verlustverrechnung / Freistellung prüfen. Unverbindlich.',
      href: '/documents',
      priority: 'medium',
      theme: 'kapital',
    });
  }

  if (input.confirmedDocCount === 0) {
    tips.push({
      id: 'upload-first',
      titleDe: 'Erste Belege hochladen & bestätigen',
      bodyDe:
        'Noch keine bestätigten steuerrelevanten Belege im Jahr. Laden Sie Lohnabrechnungen, Spenden, §35a-Rechnungen o. Ä. hoch und bestätigen Sie die Relevanz — dann erscheint die geschätzte Minderung hier.',
      href: '/documents',
      priority: 'high',
      theme: 'documents',
    });
  }

  // Deduplicate by id, sort by priority, cap
  const priorityRank: Record<CockpitTipPriority, number> = {
    high: 0,
    medium: 1,
    low: 2,
  };
  const seen = new Set<string>();
  return tips
    .filter((t) => {
      if (seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    })
    .sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority])
    .slice(0, 8);
}

function formatEur(n: number): string {
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(n);
}

/** Map tip theme → deductible bucket when applicable */
export function tipThemeToBucket(
  theme: string
): DeductibleBucketId | null {
  const map: Record<string, DeductibleBucketId> = {
    werbungskosten: 'werbungskosten',
    spenden: 'spenden',
    haushaltsnahe_dienstleistungen: 'haushaltsnahe_dienstleistungen',
    aussergewoehnliche_belastungen: 'aussergewoehnliche_belastungen',
    kinderbetreuung: 'kinderbetreuung',
    vermietung_verpachtung: 'vermietung_verpachtung',
    sonderausgaben: 'sonderausgaben',
  };
  return map[theme] ?? null;
}
