/**
 * Year extraction — never silently treat "current year" as known.
 */

export type YearExtractSource = 'content' | 'filename' | 'unknown';

export interface YearExtractResult {
  /** Detected year, or null when unknown */
  year: number | null;
  source: YearExtractSource;
  /** Always true when source === 'unknown' */
  needsReview: boolean;
}

/** Word boundary OR common filename separators (_, -, .) before/after year */
const YEAR_RE = /(?:^|[^0-9])(20\d{2})(?![0-9])/;

function isPlausibleTaxYear(year: number): boolean {
  const current = new Date().getFullYear();
  // Tax docs are almost never for a future calendar year beyond "current"
  if (year < 1990 || year > current) return false;
  return true;
}

/**
 * Prefer content match, then filename. If neither → unknown (needs review).
 * Does NOT invent the calendar year as a confident value.
 * Rejects future years (e.g. OCR noise past current year).
 */
export function extractYearReliable(
  fileName: string,
  fileContent?: string
): YearExtractResult {
  const content = (fileContent || '').trim();
  if (content) {
    // Prefer Veranlagungsjahr / Bescheidjahr labels when present
    const labeled = content.match(
      /(?:Veranlagungszeitraum|Bescheid\s+für(?:\s+das)?\s+Jahr|Steuerjahr|Kalenderjahr)[:\s]*(20\d{2})/i
    );
    if (labeled) {
      const year = parseInt(labeled[1], 10);
      if (isPlausibleTaxYear(year)) {
        return { year, source: 'content', needsReview: false };
      }
    }
    const m = content.match(YEAR_RE);
    if (m) {
      const year = parseInt(m[1], 10);
      if (isPlausibleTaxYear(year)) {
        return { year, source: 'content', needsReview: false };
      }
    }
  }

  // Filename fallback even when content exists but has no year.
  // Prefer Bescheid/ESt assessment year over Vorauszahlung years (VZ 2026+…).
  const name = fileName || '';
  const labeledName = name.match(
    /(?:ESt|Einkommensteuer(?:bescheid)?|Bescheid(?:\s+ESt)?|Veranlagungszeitraum|Steuerjahr)\s*(?:für\s*)?(?:das\s*)?(?:Jahr\s*)?(20\d{2})/i
  );
  if (labeledName) {
    const year = parseInt(labeledName[1], 10);
    if (isPlausibleTaxYear(year)) {
      return { year, source: 'filename', needsReview: false };
    }
  }
  const nameMatch = name.match(YEAR_RE);
  if (nameMatch) {
    const year = parseInt(nameMatch[1], 10);
    if (isPlausibleTaxYear(year)) {
      return { year, source: 'filename', needsReview: false };
    }
  }

  return { year: null, source: 'unknown', needsReview: true };
}

/**
 * Storage helper: provisional year for DB index only when unknown.
 * Callers must still set yearNeedsReview / low confidence.
 */
export function provisionalYearForStorage(result: YearExtractResult): number {
  if (result.year != null) return result.year;
  return new Date().getFullYear();
}
