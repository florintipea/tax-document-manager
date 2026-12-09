/**
 * Tax-relevance gate (Freigabe 1–6).
 * Default: unclear — never counted in finance / missing-docs totals until relevant.
 * Country-aware deductible catalog suggests relevance for deductible buckets.
 * Hilfsmittel only — no Steuerberatung, no ELSTER auto-submit.
 */

import {
  isExpenseDeductibleBucket,
  matchDeductibleBucket,
} from '@/lib/tax/deductible-catalog';

export const TAX_RELEVANT_STATUSES = [
  'relevant',
  'not_relevant',
  'unclear',
] as const;

export type TaxRelevantStatus = (typeof TAX_RELEVANT_STATUSES)[number];

export type TaxRelevantSource = 'rules' | 'ai' | 'user' | 'soft' | 'legacy';

/** Soft-confirm into cockpit when suggestion confidence ≥ this */
export const COCKPIT_SOFT_CONFIRM_THRESHOLD = 0.85;

/** Below this → review queue */
export const REVIEW_QUEUE_CONFIDENCE_MAX = 0.7;

export interface TaxRelevanceDecision {
  status: TaxRelevantStatus;
  confidence: number;
  source: TaxRelevantSource;
  reasonDe: string;
  /** Suggest soft-include in live cockpit */
  softConfirmCockpit: boolean;
  /** Obvious non-tax junk detected by rules */
  junkSuggested: boolean;
}

const JUNK_PATTERNS: Array<{ re: RegExp; reasonDe: string }> = [
  {
    re: /meme|screenshot|whatsapp|instagram|tiktok|snapchat|selfie|urlaubsfoto|vacation.?photo/i,
    reasonDe: 'Wirkt wie Screenshot/Social/Foto ohne Steuerbezug',
  },
  {
    re: /lieferando|uber\s*eats|deliveroo|pizza|mcdonald|burger\s*king|starbucks/i,
    reasonDe: 'Alltags-Essen/Delivery — meist nicht steuerrelevant',
  },
  {
    re: /netflix|spotify|disney\+|amazon\s*prime|youtube\s*premium/i,
    reasonDe: 'Streaming/Abo privat — meist nicht steuerrelevant',
  },
  {
    re: /geburtstag|einladung|party|hochzeitseinladung/i,
    reasonDe: 'Private Einladung/Event — kein Steuerbeleg',
  },
];

const STRONG_TAX_PATTERNS =
  /lohnsteuer|gehaltsabrechnung|lohnabrechnung|elster|steuerbescheid|festsetzungsbescheid|einkommensteuererklärung|einkommensteuererklaerung|steuererklärung|steuererklaerung|einkommensteuer|anlage\s*[nvkap]|werbungskosten|spendenbescheinigung|zuwendungsbestätigung|fahrtenbuch|homeoffice|fortbildung|mietvertrag|hausgeld|nebenkostenabrechnung|lohnausweis|quellensteuer|kapitalertrag|freistellungsauftrag|identifikationsnummer|steuernummer|vorauszahlung|bescheid|apotheke|pharmacy|apothekenbeleg|arzt|ärztin|gesundheit|medizin|rezept|zahnarzt|außergewöhnliche\s+belastung|aussergewoehnliche\s+belastung/i;

const WEAK_TAX_HINTS =
  /rechnung|quittung|beleg|versicherung|kontoauszug|fahrt|km\b|büro|office|steuer/i;

/** Pharmacy/health with extracted amount → prefer relevant / soft cockpit */
function isHealthWithAmount(blob: string, hasAmountHint?: boolean): boolean {
  return (
    Boolean(hasAmountHint) &&
    /apotheke|pharmacy|apothekenbeleg|arzt|gesundheit|medizin|rezept|zahnarzt/i.test(
      blob
    )
  );
}

export function isConfirmedTaxRelevant(
  status: string | null | undefined
): boolean {
  return status === 'relevant';
}

export function syncIsTaxRelevant(status: TaxRelevantStatus): boolean {
  return status === 'relevant';
}

/**
 * Rule-based first pass. AI/heuristic boolean can refine when rules are inconclusive.
 */
export function decideTaxRelevance(input: {
  fileName: string;
  content?: string | null;
  category?: string | null;
  taxCategory?: string | null;
  country?: string | null;
  aiSaysRelevant?: boolean | null;
  aiConfidence?: number | null;
  /** When true, amount was extracted — enables soft-relevant deductible path */
  hasExtractedAmount?: boolean | null;
}): TaxRelevanceDecision {
  const blob = `${input.fileName}\n${input.content || ''}\n${input.category || ''}`;
  const confAi =
    typeof input.aiConfidence === 'number' && Number.isFinite(input.aiConfidence)
      ? Math.max(0, Math.min(1, input.aiConfidence))
      : 0.5;
  const hasAmount = input.hasExtractedAmount === true;

  for (const junk of JUNK_PATTERNS) {
    if (junk.re.test(blob) && !STRONG_TAX_PATTERNS.test(blob)) {
      return {
        status: 'not_relevant',
        confidence: Math.max(0.75, confAi),
        source: 'rules',
        reasonDe: junk.reasonDe,
        softConfirmCockpit: false,
        junkSuggested: true,
      };
    }
  }

  const deductible = matchDeductibleBucket({
    country: input.country,
    fileName: input.fileName,
    content: input.content,
    categoryName: input.category,
    taxCategory: input.taxCategory,
  });

  // Any catalog deductible / income / tax_payment with amount → soft-relevant path
  if (
    deductible.suggestTaxRelevant &&
    hasAmount &&
    deductible.bucket !== 'unclear'
  ) {
    const confidence = Math.max(
      isExpenseDeductibleBucket(deductible.bucket) ? 0.86 : 0.8,
      confAi
    );
    const soft = confidence >= COCKPIT_SOFT_CONFIRM_THRESHOLD;
    const expense = isExpenseDeductibleBucket(deductible.bucket);
    return {
      status: soft ? 'relevant' : 'unclear',
      confidence,
      source: soft ? 'soft' : 'rules',
      reasonDe: soft
        ? `${deductible.labelDe} mit Betrag — vorläufig relevant (${expense ? 'geschätzte absetzbare Position' : 'Steuerprofil/Cockpit'}, unverbindlich, Undo möglich)`
        : `${deductible.labelDe} mit Betrag — bitte als steuerrelevant bestätigen (typischerweise abziehbar / bitte prüfen)`,
      softConfirmCockpit: soft && expense,
      junkSuggested: false,
    };
  }

  // Deductible pattern without amount → review, no fake reduction
  if (
    deductible.suggestTaxRelevant &&
    !hasAmount &&
    isExpenseDeductibleBucket(deductible.bucket)
  ) {
    return {
      status: 'unclear',
      confidence: Math.min(0.55, confAi),
      source: 'rules',
      reasonDe: `${deductible.labelDe} erkannt, aber kein Betrag — bitte prüfen (keine geschätzte Minderung ohne Betrag)`,
      softConfirmCockpit: false,
      junkSuggested: false,
    };
  }

  // Legacy Apotheke helper still covered by catalog; keep strong-tax fallback
  if (isHealthWithAmount(blob, hasAmount)) {
    const confidence = Math.max(0.86, confAi);
    const soft = confidence >= COCKPIT_SOFT_CONFIRM_THRESHOLD;
    return {
      status: soft ? 'relevant' : 'unclear',
      confidence,
      source: soft ? 'soft' : 'rules',
      reasonDe: soft
        ? 'Apotheke/Gesundheit mit Betrag — vorläufig relevant für Außergewöhnliche Belastungen (zumutbare Belastung prüfen, Undo möglich)'
        : 'Apotheke/Gesundheit mit Betrag — bitte als steuerrelevant bestätigen (Zumutbarkeit prüfen)',
      softConfirmCockpit: soft,
      junkSuggested: false,
    };
  }

  if (STRONG_TAX_PATTERNS.test(blob)) {
    const confidence = Math.max(0.72, confAi);
    const soft = confidence >= COCKPIT_SOFT_CONFIRM_THRESHOLD;
    return {
      status: soft ? 'relevant' : 'unclear',
      confidence,
      source: soft ? 'soft' : 'rules',
      reasonDe: soft
        ? 'Klare Steuer-Hinweise — vorläufig als relevant (einfach rückgängig machbar)'
        : 'Steuer-Hinweise erkannt — bitte in der Prüfliste bestätigen',
      softConfirmCockpit: soft,
      junkSuggested: false,
    };
  }

  if (input.aiSaysRelevant === true && confAi >= COCKPIT_SOFT_CONFIRM_THRESHOLD) {
    return {
      status: 'relevant',
      confidence: confAi,
      source: 'soft',
      reasonDe:
        'KI-Vorschlag mit hoher Konfidenz — vorläufig relevant (unverbindlich, bitte prüfen)',
      softConfirmCockpit: true,
      junkSuggested: false,
    };
  }

  if (input.aiSaysRelevant === true && confAi >= 0.55) {
    return {
      status: 'unclear',
      confidence: confAi,
      source: 'ai',
      reasonDe: 'KI vermutet Steuerbezug — bitte bestätigen (Standard: unklar)',
      softConfirmCockpit: false,
      junkSuggested: false,
    };
  }

  if (input.aiSaysRelevant === false && confAi >= 0.7 && !WEAK_TAX_HINTS.test(blob)) {
    return {
      status: 'not_relevant',
      confidence: confAi,
      source: 'ai',
      reasonDe: 'Kein klarer Steuerbezug — als nicht relevant vorgeschlagen',
      softConfirmCockpit: false,
      junkSuggested: false,
    };
  }

  if (WEAK_TAX_HINTS.test(blob)) {
    return {
      status: 'unclear',
      confidence: Math.min(0.55, confAi),
      source: 'rules',
      reasonDe: 'Schwache Hinweise — in Prüfliste prüfen',
      softConfirmCockpit: false,
      junkSuggested: false,
    };
  }

  return {
    status: 'unclear',
    confidence: Math.min(0.45, confAi),
    source: 'rules',
    reasonDe: 'Standard: unklar — zählt nicht in Summen, bis bestätigt',
    softConfirmCockpit: false,
    junkSuggested: false,
  };
}

export function needsTaxRelevanceReview(doc: {
  taxRelevantStatus?: string | null;
  taxRelevantConfidence?: number | null;
  aiConfidence?: number | null;
  yearNeedsReview?: boolean;
}): boolean {
  if (doc.taxRelevantStatus === 'unclear') return true;
  const c =
    doc.taxRelevantConfidence ?? doc.aiConfidence ?? null;
  if (c != null && c < REVIEW_QUEUE_CONFIDENCE_MAX) return true;
  if (doc.yearNeedsReview) return true;
  return false;
}

export function parseTaxRelevantStatus(
  value: unknown
): TaxRelevantStatus | null {
  if (typeof value !== 'string') return null;
  if ((TAX_RELEVANT_STATUSES as readonly string[]).includes(value)) {
    return value as TaxRelevantStatus;
  }
  return null;
}

/** Persist helper fields for Document create/update */
export function taxRelevancePersistFields(decision: TaxRelevanceDecision): {
  taxRelevantStatus: TaxRelevantStatus;
  taxRelevantConfidence: number;
  taxRelevantSource: TaxRelevantSource;
  isTaxRelevant: boolean;
  cockpitIncluded: boolean;
  cockpitIncludedAt: Date | null;
} {
  const relevant = decision.status === 'relevant';
  return {
    taxRelevantStatus: decision.status,
    taxRelevantConfidence: decision.confidence,
    taxRelevantSource: decision.source,
    isTaxRelevant: relevant,
    cockpitIncluded: decision.softConfirmCockpit && relevant,
    cockpitIncludedAt:
      decision.softConfirmCockpit && relevant ? new Date() : null,
  };
}
