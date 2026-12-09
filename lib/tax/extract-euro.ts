/** Shared EUR amount parsing for DE Beleg heuristics (unverbindlich). */

export function parseGermanAmount(raw: string): number | null {
  // OCR lookalikes inside amounts (48O00,OO / 5.2OO,OO)
  const repaired = raw
    .replace(/[Oo]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/[Ss]/g, (ch, offset, str) => {
      // Only treat S as 5 when surrounded by digits/separators
      const prev = str[offset - 1] || '';
      const next = str[offset + 1] || '';
      if (/[\d.,]/.test(prev) || /[\d.,]/.test(next)) return '5';
      return ch;
    });
  const cleaned = repaired.replace(/\s/g, '');

  let normalized: string;
  if (cleaned.includes(',')) {
    // 13.158,00 / 1.864,07 — German decimal comma
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}([.]\d{3})+$/.test(cleaned)) {
    // Finanzamt Besteuerungsgrundlagen often omit ,00: 64.154 → 64154
    normalized = cleaned.replace(/\./g, '');
  } else {
    normalized = cleaned;
  }

  const n = parseFloat(normalized);
  if (!Number.isFinite(n) || n <= 0 || n >= 10_000_000) return null;
  // Reject bare calendar years mistaken as whole-euro amounts
  if (!cleaned.includes(',') && !cleaned.includes('.') && n >= 1990 && n <= 2100) {
    return null;
  }
  return Math.round(n * 100) / 100;
}

/** Prefer German comma decimals; thousands without decimals; int fallback.
 * Digit class includes common OCR lookalikes (O/l) — repaired in parseGermanAmount. */
const D = '[0-9OIl|]';
/** German decimal: 13.158,00 or 75,00 — comma is the decimal separator. */
const AMOUNT_DEC = `((?:${D}{1,3}(?:[.\\s]${D}{3})*|${D}+),${D}{2})`;
/** German thousands without decimals (64.154 / 13.158) — Besteuerungsgrundlagen. */
const AMOUNT_THOUSANDS = `((?:${D}{1,3}(?:[.\\s]${D}{3})+))`;
/** Period decimals only when not a 3-digit thousands group (OCR noise). */
const AMOUNT_DEC_DOT = `((?:${D}{1,3}(?:[.\\s]${D}{3})+|${D}+)\\.${D}{2}(?!${D}))`;
const AMOUNT_INT = `(${D}{2,7})`;

export function extractEuroAmounts(text: string): number[] {
  const amounts: number[] = [];
  const patterns = [
    new RegExp(`${AMOUNT_DEC}\\s*(?:€|EUR|Euro)`, 'gi'),
    new RegExp(`(?:€|EUR|Euro)\\s*${AMOUNT_DEC}`, 'gi'),
    new RegExp(`${AMOUNT_THOUSANDS}\\s*(?:€|EUR|Euro)`, 'gi'),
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

/** Gap between label and amount — must NOT swallow OCR digit lookalikes (O/l/I).
 * Long enough for Finanzamt dotted leaders (................). */
const LABEL_GAP = '[^0-9OIl|€E]{0,200}';
const LABEL_GAP_LOOSE = '[\\s.\\u2026:_\\-·]{0,200}';

function matchLabeled(
  text: string,
  labelSource: string,
  amountToken: string
): number | null {
  const after = new RegExp(
    `(?:${labelSource})${LABEL_GAP}(?:€|EUR|Euro)?\\s*${amountToken}`,
    'i'
  );
  const mAfter = text.match(after);
  if (mAfter?.[1]) {
    const n = parseGermanAmount(mAfter[1]);
    if (n != null) return n;
  }

  const afterLoose = new RegExp(
    `(?:${labelSource})${LABEL_GAP_LOOSE}${amountToken}\\s*(?:€|EUR|Euro)?`,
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
 * Tolerates OCR noise: newlines, dots/leaders, EUR before/after amount,
 * and German thousands without decimals (64.154).
 */
export function extractLabeledAmount(
  text: string,
  labelPattern: RegExp
): number | null {
  const source = labelPattern.source;
  return (
    matchLabeled(text, source, AMOUNT_DEC) ??
    matchLabeled(text, source, AMOUNT_THOUSANDS) ??
    matchLabeled(text, source, AMOUNT_DEC_DOT) ??
    matchLabeled(text, source, AMOUNT_INT)
  );
}

/**
 * Collect up to `max` amounts after a label (Ehemann / Ehefrau / insgesamt columns).
 * Hilfsmittel — order is left-to-right as OCR emitted them.
 */
export function extractLabeledAmounts(
  text: string,
  labelPattern: RegExp,
  max = 3
): number[] {
  const source = labelPattern.source;
  const windowRe = new RegExp(
    `(?:${source})([\\s.\\u2026:_\\-·\\n]{0,220})([0-9OIl|.,\\s€EURuro-]{2,160})`,
    'i'
  );
  const m = text.match(windowRe);
  if (!m?.[2]) {
    const single = extractLabeledAmount(text, labelPattern);
    return single != null ? [single] : [];
  }

  const chunk = m[2];
  // Prefer comma-decimals and thousands groups over ambiguous period-decimals
  const tokenRe = new RegExp(
    `${AMOUNT_DEC}|${AMOUNT_THOUSANDS}|${AMOUNT_DEC_DOT}|${AMOUNT_INT}`,
    'gi'
  );
  const amounts: number[] = [];
  let tm: RegExpExecArray | null;
  while ((tm = tokenRe.exec(chunk)) !== null && amounts.length < max) {
    const raw = tm[0];
    const n = parseGermanAmount(raw);
    if (n != null) amounts.push(n);
  }
  if (amounts.length === 0) {
    const single = extractLabeledAmount(text, labelPattern);
    if (single != null) amounts.push(single);
  }
  return amounts;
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
