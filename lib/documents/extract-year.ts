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

/**
 * Prefer content match, then filename. If neither → unknown (needs review).
 * Does NOT invent the calendar year as a confident value.
 */
export function extractYearReliable(
  fileName: string,
  fileContent?: string
): YearExtractResult {
  const content = (fileContent || '').trim();
  if (content) {
    const m = content.match(YEAR_RE);
    if (m) {
      const year = parseInt(m[1], 10);
      if (year >= 1990 && year <= 2100) {
        return { year, source: 'content', needsReview: false };
      }
    }
  }

  // Filename fallback even when content exists but has no year
  const name = fileName || '';
  const nameMatch = name.match(YEAR_RE);
  if (nameMatch) {
    const year = parseInt(nameMatch[1], 10);
    if (year >= 1990 && year <= 2100) {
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
