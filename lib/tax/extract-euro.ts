/** Shared EUR amount parsing for DE Beleg heuristics (unverbindlich). */

export function parseGermanAmount(raw: string): number | null {
  const cleaned = raw.replace(/\s/g, '');
  const normalized = cleaned.includes(',')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : cleaned;
  const n = parseFloat(normalized);
  if (!Number.isFinite(n) || n <= 0 || n >= 10_000_000) return null;
  // Reject bare calendar years mistaken as whole-euro amounts
  if (!cleaned.includes(',') && !cleaned.includes('.') && n >= 1990 && n <= 2100) {
    return null;
  }
  return Math.round(n * 100) / 100;
}

/** Prefer decimals; whole euros allowed as fallback (not years). */
const AMOUNT_DEC = '(\\d{1,3}(?:[.\\s]\\d{3})*,\\d{2}|\\d+[.,]\\d{2})';
const AMOUNT_INT = '(\\d{2,7})';

export function extractEuroAmounts(text: string): number[] {
  const amounts: number[] = [];
  const patterns = [
    new RegExp(`${AMOUNT_DEC}\\s*(?:€|EUR|Euro)`, 'gi'),
    new RegExp(`(?:€|EUR|Euro)\\s*${AMOUNT_DEC}`, 'gi'),
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    const r = new RegExp(re.source, re.flags);
    while ((m = r.exec(text)) !== null) {
      const n = parseGermanAmount(m[1]);
      if (n != null) amounts.push(n);
    }
  }
  return amounts;
}

function matchLabeled(
  text: string,
  labelSource: string,
  amountToken: string
): number | null {
  const after = new RegExp(
    `(?:${labelSource})[^0-9]{0,120}(?:€|EUR|Euro)?\\s*${amountToken}`,
    'i'
  );
  const mAfter = text.match(after);
  if (mAfter?.[1]) {
    const n = parseGermanAmount(mAfter[1]);
    if (n != null) return n;
  }

  const afterLoose = new RegExp(
    `(?:${labelSource})[\\s.\\u2026:_\\-]{0,80}${amountToken}\\s*(?:€|EUR|Euro)?`,
    'i'
  );
  const mLoose = text.match(afterLoose);
  if (mLoose?.[1]) {
    const n = parseGermanAmount(mLoose[1]);
    if (n != null) return n;
  }

  const before = new RegExp(
    `${amountToken}\\s*(?:€|EUR|Euro)?[^\\n]{0,40}(?:${labelSource})`,
    'i'
  );
  const mBefore = text.match(before);
  if (mBefore?.[1]) {
    const n = parseGermanAmount(mBefore[1]);
    if (n != null) return n;
  }

  return null;
}

/**
 * Find the first plausible amount near a German label.
 * Tolerates OCR noise: newlines, dots/leaders, EUR before/after amount.
 */
export function extractLabeledAmount(
  text: string,
  labelPattern: RegExp
): number | null {
  const source = labelPattern.source;
  return (
    matchLabeled(text, source, AMOUNT_DEC) ??
    matchLabeled(text, source, AMOUNT_INT)
  );
}

export function extractDateHint(text: string): string | null {
  const m = text.match(
    /\b(\d{1,2})[./](\d{1,2})[./](20\d{2})\b|\b(20\d{2})-(\d{2})-(\d{2})\b/
  );
  if (!m) return null;
  if (m[4]) return `${m[4]}-${m[5]}-${m[6]}`;
  const d = m[1].padStart(2, '0');
  const mo = m[2].padStart(2, '0');
  return `${m[3]}-${mo}-${d}`;
}
