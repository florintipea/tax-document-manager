/**
 * Extract Steuerprofil hints from a prior ELSTER return / Steuerbescheid PDF text.
 * Heuristic only — never claims completeness. No ERiC / no auto-submit.
 */

import { normalizeIdNr, emptyToNull } from '@/lib/tax/steuerprofil-fields';
import { extractLabeledAmount } from '@/lib/tax/extract-euro';
import {
  hasBescheidAmountLabels,
  isLegalBoilerplatePageText,
  normalizeOcrBescheidText,
} from '@/lib/utils/ocr-text-normalize';

export const PROFILE_REFRESH_NOTICE_DE =
  'Steuerprofil aus Vorjahr-Bescheid (bitte prüfen)';

export interface PriorElsterProfileExtract {
  detected: boolean;
  confidence: number;
  /** Veranlagungsjahr from Bescheid if found */
  sourceYear?: number | null;
  vorname?: string | null;
  nachname?: string | null;
  idNr?: string | null;
  steuernummer?: string | null;
  street?: string | null;
  zip?: string | null;
  city?: string | null;
  steuerklasse?: string | null;
  numberOfChildren?: number | null;
  deFilingMode?: 'einzel' | 'zusammen' | null;
  /** Soft hint only — never overwrite religion without review */
  religionHint?: string | null;
  employmentIncome?: number | null;
  summeEinkuenfte?: number | null;
  taxWithheld?: number | null;
  kirchensteuer?: number | null;
  solidaritaetszuschlag?: number | null;
  festgesetzteEinkommensteuer?: number | null;
  vorauszahlungen?: number | null;
  hasRentalIncome?: boolean | null;
  hasCapitalIncome?: boolean | null;
  fieldsUpdated: string[];
  notesDe: string;
}

export function looksLikePriorElster(fileName: string, content: string): boolean {
  const t = normalizeOcrBescheidText(`${fileName} ${content}`).toLowerCase();
  return /elster|einkommensteuererklärung|einkommensteuererklaerung|einkommensteuerbescheid|steuerbescheid|lohnsteuerbescheid|festsetzungsbescheid|feststellung|festsetzung|mein\s*elster|anlage\s*n|veranlagung|identifikationsnummer|idnr|steuerliche\s+identifikationsnummer|bescheid\s+für|\best[_\s.-]?20\d{2}\b|einkommensteuer|finanzamt|\bbescheid\b/.test(
    t
  );
}

export function inferBescheidSourceYear(
  fileName: string,
  content: string
): number | null {
  const blob = normalizeOcrBescheidText(`${fileName} ${content}`);
  const m =
    blob.match(
      /(?:Veranlagungszeitraum|Bescheid\s+für(?:\s+das)?\s+Jahr|Einkommensteuerbescheid\s+|Einkommensteuer\s+)(20\d{2})/i
    ) || blob.match(/\b(20[1-2]\d)\b/);
  if (!m?.[1]) return null;
  const y = parseInt(m[1], 10);
  return y >= 2000 && y <= 2100 ? y : null;
}

function extractIdNr(text: string): string | null {
  const patterns = [
    /(?:Identifikationsnummer|IdNr\.?|steuerliche\s+Identifikationsnummer)[:\s]*([0-9OIl|\s]{11,18})/i,
    /\b([0-9OIl|]{2}\s?[0-9OIl|]{3}\s?[0-9OIl|]{3}\s?[0-9OIl|]{3})\b/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (!m?.[1]) continue;
    const repaired = m[1].replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
    const id = normalizeIdNr(repaired);
    if (id && id.length === 11) return id;
  }
  return null;
}

function extractSteuernummer(text: string): string | null {
  const m = text.match(
    /(?:Steuernummer|StNr\.?)[:\s]*([0-9OIl|/-\s]{8,22})/i
  );
  if (!m?.[1]) return null;
  const repaired = m[1]
    .replace(/[Oo]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/\s+/g, ' ');
  return emptyToNull(repaired);
}

function extractName(text: string): { vorname?: string; nachname?: string } {
  const m =
    text.match(
      /(?:Name\s*\/\s*Vorname|Name,\s*Vorname|Steuerpflichtige[r]?)[:\s]+([A-ZÄÖÜ][a-zäöüß\-]+)\s*,\s*([A-ZÄÖÜ][a-zäöüß\-]+)/i
    ) ||
    text.match(
      /(?:Nachname|Familienname)[:\s]+([A-ZÄÖÜ][a-zäöüß\-]+)[\s\S]*?(?:Vorname)[:\s]+([A-ZÄÖÜ][a-zäöüß\-]+)/i
    ) ||
    text.match(
      /(?:Vorname)[:\s]+([A-ZÄÖÜ][a-zäöüß\-]+)[\s\S]*?(?:Nachname|Familienname)[:\s]+([A-ZÄÖÜ][a-zäöüß\-]+)/i
    );
  if (m) {
    if (/nachname|familienname/i.test(m[0]) && !/^Vorname/i.test(m[0].trim())) {
      return { nachname: m[1], vorname: m[2] };
    }
    if (/^Vorname/i.test(m[0].trim()) || /Vorname[\s\S]*Nachname|Familienname/i.test(m[0])) {
      return { vorname: m[1], nachname: m[2] };
    }
    return { nachname: m[1], vorname: m[2] };
  }
  const m2 = text.match(
    /\b([A-ZÄÖÜ][a-zäöüß\-]+)\s+([A-ZÄÖÜ][a-zäöüß\-]+)\s+(?:Steuerklasse|IdNr)/
  );
  if (m2) return { vorname: m2[1], nachname: m2[2] };
  return {};
}

function extractAddress(text: string): {
  street?: string;
  zip?: string;
  city?: string;
} {
  const m = text.match(
    /(?:Anschrift|Wohnsitz|Straße|Strasse)[:\s]+([^\n,]{5,80})[,\n\s]+(\d{5})\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß\- ]{2,40})/i
  );
  if (!m) {
    const m2 = text.match(/\b(\d{5})\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß\- ]{2,40})\b/);
    if (m2) return { zip: m2[1], city: m2[2].trim() };
    return {};
  }
  return {
    street: emptyToNull(m[1]) ?? undefined,
    zip: m[2],
    city: emptyToNull(m[3]) ?? undefined,
  };
}

export function extractPriorElsterProfile(
  fileName: string,
  content?: string
): PriorElsterProfileExtract {
  // Normalize OCR digit/letter confusions before field heuristics
  const text = normalizeOcrBescheidText(`${fileName}\n${content || ''}`);
  const detected = looksLikePriorElster(fileName, content || '');
  if (!detected) {
    return {
      detected: false,
      confidence: 0,
      fieldsUpdated: [],
      notesDe: 'Kein Hinweis auf frühere ELSTER-Erklärung / Steuerbescheid.',
    };
  }

  const fieldsUpdated: string[] = [];
  const idNr = extractIdNr(text);
  const steuernummer = extractSteuernummer(text);
  const name = extractName(text);
  const addr = extractAddress(text);

  let steuerklasse: string | null = null;
  const sk = text.match(/Steuerklasse[:\s]*([IViv]{1,3}|[1-6])/i);
  if (sk?.[1]) {
    const map: Record<string, string> = {
      '1': 'I',
      '2': 'II',
      '3': 'III',
      '4': 'IV',
      '5': 'V',
      '6': 'VI',
    };
    const raw = sk[1].toUpperCase();
    steuerklasse = map[raw] || raw;
  }

  let numberOfChildren: number | null = null;
  const kids = text.match(
    /(?:Anzahl\s+der\s+Kinder|Anzahl\s+Kinder|Kinderfreibetr[aä]ge?|Kindergeld|Kinder)[:\s]*(\d{1,2})/i
  );
  if (kids?.[1]) numberOfChildren = Math.min(20, parseInt(kids[1], 10));

  let deFilingMode: 'einzel' | 'zusammen' | null = null;
  if (
    /Zusammenveranlagung|zusammen\s+veranlagt|Ehegatten|gemeinsame\s+Veranlagung/i.test(
      text
    )
  ) {
    deFilingMode = 'zusammen';
  } else if (/Einzelveranlagung|einzeln\s+veranlagt/i.test(text)) {
    deFilingMode = 'einzel';
  }

  const employmentIncome =
    extractLabeledAmount(
      text,
      /Bruttoarbeitslohn|Einkünfte\s+aus\s+nichtselbständiger\s+Arbeit|Arbeitslohn/
    ) || null;
  const summeEinkuenfte =
    extractLabeledAmount(
      text,
      /Summe\s+der\s+Einkünfte|Gesamtbetrag\s+der\s+Einkünfte/
    ) || null;
  const taxWithheld =
    extractLabeledAmount(
      text,
      /Lohnsteuer|einbehaltene\s+Lohnsteuer|anrechenbare\s+Lohnsteuer/
    ) || null;
  const kirchensteuer =
    extractLabeledAmount(
      text,
      /Kirchensteuer|ev\.\s*Kirchensteuer|rk\.\s*Kirchensteuer/
    ) || null;
  const solidaritaetszuschlag =
    extractLabeledAmount(
      text,
      /Solidarit[aä]tszuschlag|Soli(?:zuschlag)?/
    ) || null;
  const festgesetzteEinkommensteuer =
    extractLabeledAmount(
      text,
      /festgesetzte\s+Einkommensteuer|Einkommensteuer\s+festgesetzt|festgesetzte\s+Steuer/
    ) || null;
  const vorauszahlungen =
    extractLabeledAmount(
      text,
      /(?:Einkommensteuer[-\s]*)?Vorauszahlungen|geleistete\s+Vorauszahlungen|anrechenbare\s+Vorauszahlungen/
    ) || null;

  let religionHint: string | null = null;
  if (/Kirchensteuer|evangelisch|\bev\b|römisch|katholisch|\brk\b/i.test(text)) {
    if (/evangelisch|\bev\b/i.test(text)) religionHint = 'ev (Hinweis)';
    else if (/römisch|katholisch|\brk\b/i.test(text)) religionHint = 'rk (Hinweis)';
    else religionHint = 'Kirchensteuer erkannt';
  }

  const hasRentalIncome = /Vermietung\s+und\s+Verpachtung|Anlage\s+V\b/i.test(
    text
  )
    ? true
    : null;
  const hasCapitalIncome = /Kapitalerträge|Anlage\s+KAP\b/i.test(text)
    ? true
    : null;

  const sourceYear = inferBescheidSourceYear(fileName, content || '');

  if (idNr) fieldsUpdated.push('idNr');
  if (steuernummer) fieldsUpdated.push('steuernummer');
  if (name.vorname) fieldsUpdated.push('vorname');
  if (name.nachname) fieldsUpdated.push('nachname');
  if (addr.street) fieldsUpdated.push('street');
  if (addr.zip) fieldsUpdated.push('zip');
  if (addr.city) fieldsUpdated.push('city');
  if (steuerklasse) fieldsUpdated.push('steuerklasse');
  if (numberOfChildren != null) fieldsUpdated.push('numberOfChildren');
  if (deFilingMode) fieldsUpdated.push('deFilingMode');
  if (religionHint) fieldsUpdated.push('religionHint');
  if (hasRentalIncome) fieldsUpdated.push('hasRentalIncome');
  if (hasCapitalIncome) fieldsUpdated.push('hasCapitalIncome');
  if (employmentIncome != null) fieldsUpdated.push('employmentIncomeHint');
  if (summeEinkuenfte != null) fieldsUpdated.push('summeEinkuenfteHint');
  if (taxWithheld != null) fieldsUpdated.push('taxWithheldHint');
  if (kirchensteuer != null) fieldsUpdated.push('kirchensteuerHint');
  if (solidaritaetszuschlag != null) fieldsUpdated.push('soliHint');
  if (festgesetzteEinkommensteuer != null) {
    fieldsUpdated.push('festgesetzteEinkommensteuerHint');
  }
  if (vorauszahlungen != null) fieldsUpdated.push('vorauszahlungenHint');
  if (sourceYear != null) fieldsUpdated.push('sourceYear');

  const hitCount = fieldsUpdated.length;
  const confidence = Math.min(0.9, 0.35 + hitCount * 0.06);
  const legalOnly =
    isLegalBoilerplatePageText(text) && !hasBescheidAmountLabels(text);
  const amountFieldCount = [
    employmentIncome,
    summeEinkuenfte,
    taxWithheld,
    festgesetzteEinkommensteuer,
    vorauszahlungen,
  ].filter((v) => v != null).length;

  let notesDe: string;
  if (hitCount > 0) {
    notesDe = `${PROFILE_REFRESH_NOTICE_DE}. Extrahierte Felder: ${fieldsUpdated.join(', ')}. Unverbindlich.`;
  } else if (legalOnly) {
    notesDe =
      'Rechtliche Hinweis-Seite erkannt (Zahlung/Datenschutz/Grundlagenbescheid) — hier stehen meist keine Beträge. Einkünfte, festgesetzte Steuer und Vorauszahlungen stehen typischerweise auf anderen Seiten; alle Seiten müssen OCR-gelesen werden.';
  } else if (!hasBescheidAmountLabels(text) && amountFieldCount === 0) {
    notesDe =
      'Bescheid erkannt, aber keine Festsetzung-/Einkünfte-Zeilen in diesem Text. Bitte prüfen, ob alle Seiten (nicht nur die rechtlichen Anhänge) gelesen wurden.';
  } else {
    notesDe =
      'Frühere Erklärung erkannt, aber kaum Felder lesbar — bitte manuell prüfen.';
  }

  return {
    detected: true,
    confidence,
    sourceYear,
    vorname: name.vorname ?? null,
    nachname: name.nachname ?? null,
    idNr,
    steuernummer,
    street: addr.street ?? null,
    zip: addr.zip ?? null,
    city: addr.city ?? null,
    steuerklasse,
    numberOfChildren,
    deFilingMode,
    religionHint,
    employmentIncome,
    summeEinkuenfte,
    taxWithheld,
    kirchensteuer,
    solidaritaetszuschlag,
    festgesetzteEinkommensteuer,
    vorauszahlungen,
    hasRentalIncome,
    hasCapitalIncome,
    fieldsUpdated,
    notesDe,
  };
}
