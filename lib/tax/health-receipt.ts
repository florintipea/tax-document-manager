/**
 * Pharmacy / health receipts → außergewöhnliche Belastungen (Gesundheitskosten).
 * Fair DE framing: zumutbare Belastung applies — Hilfsmittel only.
 */

export const HEALTH_RECEIPT_PATTERN =
  /apotheke|pharmacy|arzt|ärztin|aerztin|zahnarzt|zahnärztin|gesundheit|medizin|rezept|krankenhaustage|physio|heilpraktiker|optik(?:er)?|hörgerät|horgeraet|apothekenbeleg/i;

export const ZUMUTBARE_BELASTUNG_HINT_DE =
  'Außergewöhnliche Belastungen unterliegen oft der zumutbaren Belastung (Einkommensschwelle) — Hilfsmittel, bitte prüfen. Keine Steuerberatung.';

export function isHealthReceiptText(
  fileName: string,
  content?: string | null,
  category?: string | null
): boolean {
  const blob = `${fileName}\n${content || ''}\n${category || ''}`;
  return HEALTH_RECEIPT_PATTERN.test(blob);
}

export function healthReceiptLabels(): {
  storageCategory: string;
  taxCategory: string;
  anlage: string;
  fieldLabelDe: string;
  categoryHintDe: string;
} {
  return {
    storageCategory: 'Apotheke/Gesundheit',
    taxCategory: 'gesundheit',
    anlage: 'Außergewöhnliche Belastungen',
    fieldLabelDe: 'Gesundheits- / Apothekenkosten',
    categoryHintDe:
      'Vorschlag: Außergewöhnliche Belastungen / Gesundheitskosten (unverbindlich)',
  };
}
