/**
 * Zumutbare Belastung (§33 EStG) — simplified Hilfsmittel estimate.
 * NOT a full legal engine. Unverbindlich — bitte prüfen.
 *
 * Only AGB amounts ABOVE this personal threshold are typically deductible.
 */

export interface ZumutbareBelastungInput {
  /** Gesamtbetrag der Einkünfte / annual income estimate */
  totalIncome?: number | null;
  /** einzel | zusammen */
  deFilingMode?: string | null;
  numberOfChildren?: number | null;
  /** Already accumulated AGB docs (same year) before this receipt */
  priorAgbTotal?: number | null;
  /** Current receipt amount */
  currentAmount?: number | null;
}

export interface ZumutbareBelastungEstimate {
  /** Always-true rule explanation for UI bottom note */
  ruleNoteDe: string;
  estimated: boolean;
  /** Estimated threshold in EUR when income known */
  thresholdEur: number | null;
  ratePercent: number | null;
  incomeUsed: number | null;
  childrenUsed: number;
  filingMode: string;
  /** Sum of prior AGB + current receipt */
  agbYearTotal: number;
  /** Max(0, agbYearTotal - threshold) — portion that may count */
  amountAboveThreshold: number | null;
  /** How much more AGB needed to reach threshold */
  remainingToThreshold: number | null;
  estimateNoteDe: string;
  missingDataNoteDe: string | null;
  disclaimerDe: string;
}

/** Bottom-of-card rule — always shown for AGB/Apotheke */
export const ZUMUTBARE_BELASTUNG_RULE_DE =
  'Laut Gesetz zählen außergewöhnliche Belastungen (z. B. Apotheke/Gesundheit) typischerweise erst, wenn die Summe Ihrer AGB die zumutbare Belastung (Eigenanteil) übersteigt — nur der Betrag oberhalb dieser Schwelle ist in der Regel absetzbar. Die Schwelle hängt vom Einkommen, Familienstand/Veranlagung und der Zahl der Kinder ab. Hilfsmittel / unverbindlich — bitte prüfen. Keine Steuerberatung.';

export const ZUMUTBARE_BELASTUNG_DISCLAIMER_DE =
  'Schätzung der zumutbaren Belastung ist unverbindlich und vereinfacht (§33 EStG-Orientierung). Keine Garantie auf Abzug.';

/**
 * Simplified % rates by income bracket and children (educational approx.).
 * Brackets roughly follow §33 Abs. 3 EStG structure.
 */
export function zumutbareBelastungRatePercent(
  totalIncome: number,
  numberOfChildren: number
): number {
  const kids = Math.max(0, Math.floor(numberOfChildren));
  // Income brackets (EUR)
  let band: 0 | 1 | 2 | 3 = 0;
  if (totalIncome > 76695) band = 3;
  else if (totalIncome > 51130) band = 2;
  else if (totalIncome > 15340) band = 1;

  // Without children: 5 / 4 / 3 / 2
  // 1–2 children: 4 / 3 / 2 / 1
  // 3+ children: 2 / 1 / 1 / 1
  if (kids >= 3) {
    return [2, 1, 1, 1][band];
  }
  if (kids >= 1) {
    return [4, 3, 2, 1][band];
  }
  return [5, 4, 3, 2][band];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatEur(n: number): string {
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(n);
}

/**
 * Build zumutbare Belastung estimate + UI notes for AGB / Apotheke.
 */
export function estimateZumutbareBelastung(
  input: ZumutbareBelastungInput
): ZumutbareBelastungEstimate {
  const kids = Math.max(0, Math.floor(input.numberOfChildren ?? 0));
  const filing =
    input.deFilingMode === 'zusammen' ? 'zusammen' : 'einzel';
  const prior = Math.max(0, num(input.priorAgbTotal));
  const current = Math.max(0, num(input.currentAmount));
  const agbYearTotal = round2(prior + current);

  const income = num(input.totalIncome);
  const hasIncome = income > 0;

  if (!hasIncome) {
    return {
      ruleNoteDe: ZUMUTBARE_BELASTUNG_RULE_DE,
      estimated: false,
      thresholdEur: null,
      ratePercent: null,
      incomeUsed: null,
      childrenUsed: kids,
      filingMode: filing,
      agbYearTotal,
      amountAboveThreshold: null,
      remainingToThreshold: null,
      estimateNoteDe:
        'Zumutbare Belastung konnte noch nicht geschätzt werden — Einkommen im Steuerprofil / Rechner fehlt.',
      missingDataNoteDe:
        'Bitte Einkommen (und ggf. Kinder / Veranlagung) im Steuerprofil oder Steuerrechner ergänzen, damit wir die Schwelle grob schätzen können. Bis dahin gilt nur die gesetzliche Regel oben — unverbindlich.',
      disclaimerDe: ZUMUTBARE_BELASTUNG_DISCLAIMER_DE,
    };
  }

  const rate = zumutbareBelastungRatePercent(income, kids);
  const threshold = round2(income * (rate / 100));
  const above = round2(Math.max(0, agbYearTotal - threshold));
  const remaining = round2(Math.max(0, threshold - agbYearTotal));

  let estimateNoteDe = `Geschätzte zumutbare Belastung ca. ${formatEur(threshold)} (~${rate} % von ${formatEur(income)}; ${filing === 'zusammen' ? 'Zusammenveranlagung' : 'Einzelveranlagung'}, ${kids} Kind(er)) — unverbindlich.`;
  if (agbYearTotal > 0) {
    estimateNoteDe += ` AGB-Summe bisher (inkl. dieses Belegs, sofern Betrag erkannt): ca. ${formatEur(agbYearTotal)}.`;
  }
  if (remaining > 0) {
    estimateNoteDe += ` Es fehlen grob noch ca. ${formatEur(remaining)}, bevor typischerweise etwas oberhalb der Schwelle absetzbar wäre.`;
  } else if (above > 0) {
    estimateNoteDe += ` Davon könnten grob ca. ${formatEur(above)} oberhalb der Schwelle liegen (keine Garantie).`;
  }

  return {
    ruleNoteDe: ZUMUTBARE_BELASTUNG_RULE_DE,
    estimated: true,
    thresholdEur: threshold,
    ratePercent: rate,
    incomeUsed: income,
    childrenUsed: kids,
    filingMode: filing,
    agbYearTotal,
    amountAboveThreshold: above,
    remainingToThreshold: remaining > 0 ? remaining : 0,
    estimateNoteDe,
    missingDataNoteDe: null,
    disclaimerDe: ZUMUTBARE_BELASTUNG_DISCLAIMER_DE,
  };
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
}

export function isAgbHealthBucket(bucket: string | null | undefined): boolean {
  return bucket === 'aussergewoehnliche_belastungen';
}
