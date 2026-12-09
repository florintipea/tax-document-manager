/**
 * Merge structured field extracts from multiple PDF pages.
 *
 * Rules (Bescheid / Stammdaten):
 * - Strings (name, IdNr, address, Steuerklasse): first non-empty wins; later page
 *   may overwrite only if confidence higher OR current empty.
 * - Amounts: prefer later pages when label looks like a total/Festsetzung
 *   (festgesetzte Steuer, Summe der Einkünfte, Vorauszahlungen); otherwise first hit.
 * - Booleans (hasRental/hasCapital/isCrossBorder): OR across pages.
 * - Children / filing mode: prefer higher confidence; else first non-null.
 */

import {
  extractPriorElsterProfile,
  type PriorElsterProfileExtract,
} from '@/lib/tax/prior-elster-extract';
import {
  hasBescheidAmountLabels,
  isLegalBoilerplatePageText,
} from '@/lib/utils/ocr-text-normalize';

const TOTALISH_KEYS = new Set([
  'employmentIncome',
  'summeEinkuenfte',
  'taxWithheld',
  'kirchensteuer',
  'solidaritaetszuschlag',
  'festgesetzteEinkommensteuer',
  'vorauszahlungen',
  'werbungskosten',
  'arbeitnehmerPauschbetrag',
  'sonderausgaben',
  'sonderausgabenPauschbetrag',
  'aussergewoehnlicheBelastungen',
  'kinderfreibetrag',
  'kinderzuschlag',
  'sparerpauschbetrag',
  'erstattungOderNachzahlung',
  'spouseIncome',
  'foreignEmploymentIncome',
  'foreignWithholdingTax',
]);

const STRING_KEYS = [
  'vorname',
  'nachname',
  'geburtsdatum',
  'idNr',
  'steuernummer',
  'finanzamt',
  'street',
  'zip',
  'city',
  'bundesland',
  'steuerklasse',
  'deFilingMode',
  'religionHint',
  'religion',
  'partnerVorname',
  'partnerNachname',
  'partnerIdNr',
  'partnerSteuernummer',
  'partnerSteuerklasse',
  'partnerReligionHint',
  'workCountry',
  'dbaMethodHint',
] as const;

type AmountKey =
  | 'employmentIncome'
  | 'summeEinkuenfte'
  | 'taxWithheld'
  | 'kirchensteuer'
  | 'solidaritaetszuschlag'
  | 'festgesetzteEinkommensteuer'
  | 'vorauszahlungen'
  | 'werbungskosten'
  | 'arbeitnehmerPauschbetrag'
  | 'sonderausgaben'
  | 'sonderausgabenPauschbetrag'
  | 'aussergewoehnlicheBelastungen'
  | 'kinderfreibetrag'
  | 'kinderzuschlag'
  | 'sparerpauschbetrag'
  | 'erstattungOderNachzahlung'
  | 'spouseIncome'
  | 'foreignEmploymentIncome'
  | 'foreignWithholdingTax';

function isBetterAmount(
  key: AmountKey,
  prev: number | null | undefined,
  next: number | null | undefined,
  pageIndex: number
): boolean {
  if (next == null) return false;
  if (prev == null) return true;
  // Totals: prefer later pages (often summary / Festsetzung at end)
  if (TOTALISH_KEYS.has(key) && pageIndex > 0) return true;
  return false;
}

/**
 * Run prior-ELSTER heuristics per page, then merge into one extract over full text too
 * (full-text catch for labels spanning pages / page joiners).
 */
export function extractPriorElsterAcrossPages(
  fileName: string,
  pages: Array<{ page: number; text: string }>,
  fullText?: string
): PriorElsterProfileExtract & {
  pagesProcessed: number;
  mergeNoteDe: string;
} {
  const pageExtracts = pages
    .filter((p) => p.text.trim())
    .map((p) => ({
      page: p.page,
      extract: extractPriorElsterProfile(fileName, p.text),
    }));

  const full = extractPriorElsterProfile(
    fileName,
    fullText || pages.map((p) => p.text).join('\n\n')
  );

  if (!pageExtracts.length) {
    return {
      ...full,
      pagesProcessed: 0,
      mergeNoteDe: 'Keine Seitentechte — nur Gesamtext/Dateiname.',
    };
  }

  const merged: PriorElsterProfileExtract = {
    detected: false,
    confidence: 0,
    fieldsUpdated: [],
    notesDe: '',
  };

  let pageIdx = 0;
  for (const { extract } of pageExtracts) {
    if (!extract.detected) {
      pageIdx += 1;
      continue;
    }
    merged.detected = true;
    if (extract.sourceYear != null && merged.sourceYear == null) {
      merged.sourceYear = extract.sourceYear;
    }
    for (const key of STRING_KEYS) {
      const next = extract[key];
      const prev = merged[key];
      if (next && (!prev || extract.confidence > (merged.confidence || 0))) {
        (merged as unknown as Record<string, unknown>)[key] = next;
      }
    }
    if (extract.numberOfChildren != null) {
      if (
        merged.numberOfChildren == null ||
        extract.confidence >= (merged.confidence || 0)
      ) {
        merged.numberOfChildren = extract.numberOfChildren;
      }
    }
    for (const key of TOTALISH_KEYS) {
      const k = key as AmountKey;
      const next = extract[k] as number | null | undefined;
      const prev = merged[k] as number | null | undefined;
      if (isBetterAmount(k, prev, next, pageIdx)) {
        (merged as unknown as Record<string, unknown>)[k] = next;
      }
    }
    if (extract.hasRentalIncome) merged.hasRentalIncome = true;
    if (extract.hasCapitalIncome) merged.hasCapitalIncome = true;
    if (extract.hasEmploymentIncome) merged.hasEmploymentIncome = true;
    if (extract.isCrossBorder) merged.isCrossBorder = true;
    merged.confidence = Math.max(merged.confidence, extract.confidence);
    pageIdx += 1;
  }

  // Fill gaps from full-document pass (labels that only match across join)
  if (full.detected) {
    merged.detected = true;
    for (const key of STRING_KEYS) {
      if (!merged[key] && full[key]) {
        (merged as unknown as Record<string, unknown>)[key] = full[key];
      }
    }
    for (const key of TOTALISH_KEYS) {
      const k = key as AmountKey;
      if (merged[k] == null && full[k] != null) {
        (merged as unknown as Record<string, unknown>)[k] = full[k];
      }
    }
    if (merged.numberOfChildren == null && full.numberOfChildren != null) {
      merged.numberOfChildren = full.numberOfChildren;
    }
    if (merged.sourceYear == null && full.sourceYear != null) {
      merged.sourceYear = full.sourceYear;
    }
    if (full.hasRentalIncome) merged.hasRentalIncome = true;
    if (full.hasCapitalIncome) merged.hasCapitalIncome = true;
    if (full.hasEmploymentIncome) merged.hasEmploymentIncome = true;
    if (full.isCrossBorder) merged.isCrossBorder = true;
    merged.confidence = Math.max(merged.confidence, full.confidence);
  }

  const fieldsUpdated: string[] = [];
  const push = (k: string, v: unknown) => {
    if (v != null && v !== '') fieldsUpdated.push(k);
  };
  push('idNr', merged.idNr);
  push('steuernummer', merged.steuernummer);
  push('finanzamt', merged.finanzamt);
  push('vorname', merged.vorname);
  push('nachname', merged.nachname);
  push('geburtsdatum', merged.geburtsdatum);
  push('street', merged.street);
  push('zip', merged.zip);
  push('city', merged.city);
  push('steuerklasse', merged.steuerklasse);
  push('numberOfChildren', merged.numberOfChildren);
  push('deFilingMode', merged.deFilingMode);
  push('religionHint', merged.religionHint);
  push('religion', merged.religion);
  push('employmentIncomeHint', merged.employmentIncome);
  push('summeEinkuenfteHint', merged.summeEinkuenfte);
  push('taxWithheldHint', merged.taxWithheld);
  push('kirchensteuerHint', merged.kirchensteuer);
  push('soliHint', merged.solidaritaetszuschlag);
  push('festgesetzteEinkommensteuerHint', merged.festgesetzteEinkommensteuer);
  push('vorauszahlungenHint', merged.vorauszahlungen);
  push('werbungskostenHint', merged.werbungskosten);
  push('arbeitnehmerPauschbetragHint', merged.arbeitnehmerPauschbetrag);
  push('sonderausgabenHint', merged.sonderausgaben);
  push(
    'aussergewoehnlicheBelastungenHint',
    merged.aussergewoehnlicheBelastungen
  );
  push('kinderfreibetragHint', merged.kinderfreibetrag);
  push('kinderzuschlagHint', merged.kinderzuschlag);
  push('sparerpauschbetragHint', merged.sparerpauschbetrag);
  push('erstattungOderNachzahlungHint', merged.erstattungOderNachzahlung);
  push('partnerVorname', merged.partnerVorname);
  push('partnerNachname', merged.partnerNachname);
  push('partnerIdNr', merged.partnerIdNr);
  push('partnerSteuernummer', merged.partnerSteuernummer);
  push('partnerSteuerklasse', merged.partnerSteuerklasse);
  push('spouseIncomeHint', merged.spouseIncome);
  push('isCrossBorder', merged.isCrossBorder);
  push('workCountry', merged.workCountry);
  push('dbaMethodHint', merged.dbaMethodHint);
  push('foreignEmploymentIncomeHint', merged.foreignEmploymentIncome);
  push('foreignWithholdingTaxHint', merged.foreignWithholdingTax);
  if (merged.hasRentalIncome) fieldsUpdated.push('hasRentalIncome');
  if (merged.hasCapitalIncome) fieldsUpdated.push('hasCapitalIncome');
  if (merged.hasEmploymentIncome) fieldsUpdated.push('hasEmploymentIncome');
  if (merged.sourceYear != null) fieldsUpdated.push('sourceYear');

  merged.fieldsUpdated = fieldsUpdated;

  const amountHits = [
    merged.employmentIncome,
    merged.summeEinkuenfte,
    merged.taxWithheld,
    merged.festgesetzteEinkommensteuer,
    merged.vorauszahlungen,
    merged.werbungskosten,
    merged.sonderausgaben,
  ].filter((v) => v != null).length;
  const legalPageCount = pages.filter((p) =>
    isLegalBoilerplatePageText(p.text)
  ).length;
  const mergedText = fullText || pages.map((p) => p.text).join('\n\n');
  const missingAmounts =
    merged.detected &&
    amountHits === 0 &&
    !hasBescheidAmountLabels(mergedText);

  if (!merged.detected) {
    merged.notesDe = 'Kein Vorjahr-Bescheid erkannt.';
  } else if (missingAmounts && legalPageCount > 0) {
    merged.notesDe = `Seitenweise Extraktion (${pageExtracts.length} Seiten mit Text). ${legalPageCount} rechtliche Hinweis-Seite(n) ohne Beträge — Einkünfte/festgesetzte Steuer/Vorauszahlungen stehen typischerweise auf anderen Seiten. Unverbindlich — bitte prüfen.`;
  } else {
    merged.notesDe = `Seitenweise Extraktion (${pageExtracts.length} Seiten mit Text) zusammengeführt. Unverbindlich — bitte prüfen.`;
  }

  // Confidence: do not let legal-only appendix pages alone look like a failed extract
  if (missingAmounts && pageExtracts.length >= 2) {
    merged.confidence = Math.min(merged.confidence, 0.4);
  } else {
    merged.confidence = Math.min(
      0.9,
      Math.max(merged.confidence, 0.35 + fieldsUpdated.length * 0.045)
    );
  }

  return {
    ...merged,
    pagesProcessed: pageExtracts.length,
    mergeNoteDe: merged.notesDe,
  };
}
