/**
 * Plausibility flags for extracted Belege — Hilfsmittel only.
 * Never auto-correct or auto-decide; user must confirm.
 */

export type PlausibilityCode =
  | 'year_vs_date'
  | 'year_vs_filename'
  | 'gross_net_mismatch'
  | 'possible_duplicate'
  | 'missing_year'
  | 'missing_category'
  | 'missing_amount_when_expected'
  | 'low_confidence';

export type PlausibilitySeverity = 'info' | 'warn' | 'high';

export interface PlausibilityFlag {
  code: PlausibilityCode;
  severity: PlausibilitySeverity;
  messageDe: string;
  messageEn: string;
  /** Always true — never silent auto-fix */
  needsUserConfirm: true;
  detail?: Record<string, string | number | boolean | null>;
}

export interface PlausibilityInput {
  fileName: string;
  extractedText?: string | null;
  year?: number | null;
  yearNeedsReview?: boolean;
  documentDate?: Date | string | null;
  category?: string | null;
  taxAmount?: number | null;
  taxCategory?: string | null;
  isTaxRelevant?: boolean;
  confidence?: number | null;
  /** Set when upload-time duplicate matcher found a peer */
  duplicateMatchType?: 'file' | 'content' | 'text' | null;
  duplicateSimilarity?: number | null;
}

const GROSS_RE =
  /(?:brutto(?:betrag)?|gross)\s*[:=]?\s*([\d.,]+)\s*(?:€|eur)?/gi;
const NET_RE =
  /(?:netto(?:betrag)?|net)\s*[:=]?\s*([\d.,]+)\s*(?:€|eur)?/gi;

function parseEuroToken(raw: string): number | null {
  const cleaned = raw.replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function filenameYear(fileName: string): number | null {
  const m = fileName.match(/(?:19|20)\d{2}/);
  if (!m) return null;
  const y = Number(m[0]);
  return y >= 1990 && y <= 2100 ? y : null;
}

function asDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Build user-facing plausibility flags. Does not mutate analysis values.
 */
export function buildPlausibilityFlags(
  input: PlausibilityInput
): PlausibilityFlag[] {
  const flags: PlausibilityFlag[] = [];
  const text = input.extractedText || '';
  const date = asDate(input.documentDate);

  if (input.yearNeedsReview || input.year == null) {
    flags.push({
      code: 'missing_year',
      severity: 'warn',
      messageDe:
        'Steuerjahr unklar — bitte bestätigen (kein stillschweigendes Kalenderjahr).',
      messageEn: 'Tax year unclear — please confirm (no silent current-year).',
      needsUserConfirm: true,
    });
  }

  if (input.year != null && date) {
    const dateYear = date.getFullYear();
    if (Math.abs(dateYear - input.year) > 1) {
      flags.push({
        code: 'year_vs_date',
        severity: 'warn',
        messageDe: `Dokumentjahr ${input.year} weicht vom Datum (${dateYear}) ab — bitte prüfen.`,
        messageEn: `Document year ${input.year} differs from date (${dateYear}) — please review.`,
        needsUserConfirm: true,
        detail: { year: input.year, dateYear },
      });
    }
  }

  const nameYear = filenameYear(input.fileName);
  if (
    input.year != null &&
    nameYear != null &&
    Math.abs(nameYear - input.year) >= 1
  ) {
    flags.push({
      code: 'year_vs_filename',
      severity: 'info',
      messageDe: `Jahr ${input.year} vs. Dateiname (${nameYear}) — bitte bestätigen.`,
      messageEn: `Year ${input.year} vs filename (${nameYear}) — please confirm.`,
      needsUserConfirm: true,
      detail: { year: input.year, filenameYear: nameYear },
    });
  }

  // Gross/net: flag only when both found and net > gross (clear inconsistency)
  const grosses: number[] = [];
  const nets: number[] = [];
  for (const m of text.matchAll(GROSS_RE)) {
    const n = parseEuroToken(m[1]);
    if (n != null) grosses.push(n);
  }
  for (const m of text.matchAll(NET_RE)) {
    const n = parseEuroToken(m[1]);
    if (n != null) nets.push(n);
  }
  if (grosses.length && nets.length) {
    const gross = Math.max(...grosses);
    const net = Math.max(...nets);
    if (net > gross * 1.02) {
      flags.push({
        code: 'gross_net_mismatch',
        severity: 'high',
        messageDe: `Mögliches Brutto/Netto-Missverhältnis (Netto ${net} > Brutto ${gross}) — bitte manuell prüfen.`,
        messageEn: `Possible gross/net mismatch (net ${net} > gross ${gross}) — please review.`,
        needsUserConfirm: true,
        detail: { gross, net },
      });
    }
  }

  if (input.duplicateMatchType) {
    flags.push({
      code: 'possible_duplicate',
      severity: input.duplicateMatchType === 'file' ? 'high' : 'warn',
      messageDe:
        'Möglicherweise Duplikat eines vorhandenen Dokuments — behalten oder löschen Sie bewusst.',
      messageEn:
        'Possible duplicate of an existing document — keep or delete deliberately.',
      needsUserConfirm: true,
      detail: {
        matchType: input.duplicateMatchType,
        similarity: input.duplicateSimilarity ?? null,
      },
    });
  }

  const cat = (input.category || '').trim();
  if (!cat || /^other|sonstiges$/i.test(cat)) {
    flags.push({
      code: 'missing_category',
      severity: 'info',
      messageDe: 'Kategorie unsicher — bitte bestätigen oder zuordnen.',
      messageEn: 'Category uncertain — please confirm or assign.',
      needsUserConfirm: true,
    });
  }

  const expectsAmount =
    input.isTaxRelevant === true &&
    /gehalt|lohn|rechnung|miete|kapital|einkünfte|income|invoice/i.test(
      `${cat} ${input.taxCategory || ''} ${input.fileName}`
    );
  if (
    expectsAmount &&
    (input.taxAmount == null || !(input.taxAmount > 0))
  ) {
    flags.push({
      code: 'missing_amount_when_expected',
      severity: 'info',
      messageDe:
        'Betrag fehlt oder nicht erkannt — bei Bedarf manuell ergänzen (Hilfsmittel).',
      messageEn:
        'Amount missing or unrecognized — add manually if needed (assistant only).',
      needsUserConfirm: true,
    });
  }

  if (
    typeof input.confidence === 'number' &&
    input.confidence > 0 &&
    input.confidence < 0.45
  ) {
    flags.push({
      code: 'low_confidence',
      severity: 'warn',
      messageDe: 'Niedrige Extraktions-Konfidenz — Felder bitte prüfen.',
      messageEn: 'Low extraction confidence — please review fields.',
      needsUserConfirm: true,
      detail: { confidence: input.confidence },
    });
  }

  return flags;
}

export function plausibilitySummaryDe(flags: PlausibilityFlag[]): string | null {
  if (!flags.length) return null;
  const high = flags.filter((f) => f.severity === 'high').length;
  const warn = flags.filter((f) => f.severity === 'warn').length;
  return `${flags.length} Plausibilitäts-Hinweis(e)${
    high ? `, ${high} hoch` : ''
  }${warn ? `, ${warn} Warnung(en)` : ''} — bitte bestätigen, keine Auto-Korrektur.`;
}
