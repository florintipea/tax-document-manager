/**
 * Vorjahr-Bescheid → Preview + Apply (Hilfsmittel only).
 * Never auto-submits to ELSTER. User must confirm before profile/baseline writes.
 */

import {
  classifyPriorTaxDocument,
  priorTaxDocumentLabelDe,
  PROFILE_REFRESH_NOTICE_DE,
  type PriorElsterProfileExtract,
  type PriorTaxDocumentKind,
} from '@/lib/tax/prior-elster-extract';
import {
  buildVirtualYearBaseline,
  VIRTUAL_BESCHEID_NOTICE_DE,
  type VirtualYearBaselinePayload,
} from '@/lib/tax/virtual-bescheid';
import { extractPriorElsterAcrossPages } from '@/lib/tax/merge-page-extracts';
import {
  hasBescheidAmountLabels,
  isLegalBoilerplatePageText,
} from '@/lib/utils/ocr-text-normalize';

export const BESCHEID_IMPORT_PROMPT_DE =
  'Alle lesbaren Daten ins Steuerprofil übernehmen?';

export const BESCHEID_IMPORT_DISCLAIMER_DE =
  'Vollständige Übernahme aller erkannten Einzelfelder als „zur Prüfung“ (Hilfsmittel). Immer editierbar. ELSTER-/Berater-Export erst nach Bestätigung. Keine Steuerberatung, kein Auto-Submit.';

export interface BescheidImportFieldPreview {
  key: string;
  labelDe: string;
  value: string;
  kind: 'stammdaten' | 'betrag' | 'flag';
}

export interface BescheidImportPreview {
  detected: boolean;
  /** bescheid | steuererklaerung — both trigger Steuerprofil takeover */
  documentKind: PriorTaxDocumentKind;
  documentKindLabelDe: string;
  documentId?: string;
  sourceYear: number;
  /** Orientation year for cockpit / calculator draft (usually sourceYear + 1) */
  targetYear: number;
  confidence: number;
  needsReview: true;
  promptDe: string;
  disclaimerDe: string;
  noticeDe: string;
  fields: BescheidImportFieldPreview[];
  lines: Array<{ key: string; labelDe: string; amount: number | null }>;
  profileExtract: PriorElsterProfileExtract;
  baseline: VirtualYearBaselinePayload;
  extractionNoteDe?: string | null;
  pageCount?: number | null;
  pagesProcessed?: number | null;
}

function formatValue(v: unknown): string {
  if (v == null || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'ja' : 'nein';
  if (typeof v === 'number' && Number.isFinite(v)) {
    return new Intl.NumberFormat('de-DE', {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0,
    }).format(v);
  }
  return String(v);
}

function field(
  key: string,
  labelDe: string,
  value: unknown,
  kind: BescheidImportFieldPreview['kind']
): BescheidImportFieldPreview | null {
  if (value == null || value === '') return null;
  return { key, labelDe, value: formatValue(value), kind };
}

/**
 * Build a user-facing preview. Does not write to DB.
 */
export function buildBescheidImportPreview(
  fileName: string,
  content?: string | null,
  opts?: {
    documentId?: string;
    extractionNoteDe?: string | null;
    fallbackSourceYear?: number;
    pages?: Array<{ page: number; text: string }>;
    pageCount?: number | null;
    pagesProcessed?: number | null;
  }
): BescheidImportPreview {
  const pages = opts?.pages?.filter((p) => p.text.trim()) ?? [];
  const mergedFromPages =
    pages.length > 0
      ? extractPriorElsterAcrossPages(fileName, pages, content || undefined)
      : null;

  const documentKind = classifyPriorTaxDocument(fileName, content);
  const documentKindLabelDe = priorTaxDocumentLabelDe(documentKind);
  const promptDe =
    documentKind === 'steuererklaerung'
      ? 'Alle lesbaren Steuererklärungs-Daten ins Steuerprofil übernehmen?'
      : documentKind === 'bescheid'
        ? 'Alle lesbaren Bescheid-Daten ins Steuerprofil übernehmen?'
        : BESCHEID_IMPORT_PROMPT_DE;

  const baseline = buildVirtualYearBaseline(fileName, content, {
    fallbackYear: opts?.fallbackSourceYear ?? new Date().getFullYear() - 1,
    profileOverride: mergedFromPages ?? undefined,
  });
  const pe = baseline.profileExtract;
  const sourceYear = baseline.year;
  const targetYear = sourceYear + 1;
  const pagesProcessed =
    opts?.pagesProcessed ??
    mergedFromPages?.pagesProcessed ??
    (pages.length || null);
  const pageCount = opts?.pageCount ?? pagesProcessed;

  const fields: BescheidImportFieldPreview[] = [
    field('vorname', 'Vorname', pe.vorname, 'stammdaten'),
    field('nachname', 'Nachname', pe.nachname, 'stammdaten'),
    field('geburtsdatum', 'Geburtsdatum', pe.geburtsdatum, 'stammdaten'),
    field('idNr', 'IdNr', pe.idNr, 'stammdaten'),
    field('steuernummer', 'Steuernummer', pe.steuernummer, 'stammdaten'),
    field('finanzamt', 'Finanzamt', pe.finanzamt, 'stammdaten'),
    field('street', 'Straße', pe.street, 'stammdaten'),
    field('zip', 'PLZ', pe.zip, 'stammdaten'),
    field('city', 'Ort', pe.city, 'stammdaten'),
    field('steuerklasse', 'Steuerklasse', pe.steuerklasse, 'stammdaten'),
    field('numberOfChildren', 'Kinder (Anzahl)', pe.numberOfChildren, 'stammdaten'),
    field('deFilingMode', 'Veranlagung', pe.deFilingMode, 'stammdaten'),
    field('religionHint', 'Kirchensteuer / Religion (Hinweis)', pe.religionHint, 'flag'),
    field('partnerVorname', 'Ehegatte Vorname', pe.partnerVorname, 'stammdaten'),
    field('partnerNachname', 'Ehegatte Nachname', pe.partnerNachname, 'stammdaten'),
    field('partnerIdNr', 'Ehegatte IdNr', pe.partnerIdNr, 'stammdaten'),
    field('partnerSteuernummer', 'Ehegatte Steuernummer', pe.partnerSteuernummer, 'stammdaten'),
    field('partnerSteuerklasse', 'Ehegatte Steuerklasse', pe.partnerSteuerklasse, 'stammdaten'),
    field('partnerReligionHint', 'Ehegatte Religion (Hinweis)', pe.partnerReligionHint, 'flag'),
    field('employmentIncome', 'Bruttoarbeitslohn / Einkünfte', pe.employmentIncome, 'betrag'),
    field('summeEinkuenfte', 'Summe der Einkünfte', pe.summeEinkuenfte, 'betrag'),
    field('spouseIncome', 'Einkünfte Ehegatte', pe.spouseIncome, 'betrag'),
    field('taxWithheld', 'Lohnsteuer', pe.taxWithheld, 'betrag'),
    field('kirchensteuer', 'Kirchensteuer', pe.kirchensteuer, 'betrag'),
    field('solidaritaetszuschlag', 'Solidaritätszuschlag', pe.solidaritaetszuschlag, 'betrag'),
    field('festgesetzteEinkommensteuer', 'Festgesetzte Einkommensteuer', pe.festgesetzteEinkommensteuer, 'betrag'),
    field('vorauszahlungen', 'Vorauszahlungen (Referenz)', pe.vorauszahlungen, 'betrag'),
    field('werbungskosten', 'Werbungskosten', pe.werbungskosten, 'betrag'),
    field(
      'arbeitnehmerPauschbetrag',
      'Arbeitnehmer-Pauschbetrag',
      pe.arbeitnehmerPauschbetrag,
      'betrag'
    ),
    field('sonderausgaben', 'Sonderausgaben', pe.sonderausgaben, 'betrag'),
    field(
      'sonderausgabenPauschbetrag',
      'Sonderausgaben-Pauschbetrag',
      pe.sonderausgabenPauschbetrag,
      'betrag'
    ),
    field(
      'aussergewoehnlicheBelastungen',
      'Außergewöhnliche Belastungen',
      pe.aussergewoehnlicheBelastungen,
      'betrag'
    ),
    field('kinderfreibetrag', 'Kinderfreibetrag', pe.kinderfreibetrag, 'betrag'),
    field('kinderzuschlag', 'Kinderzuschlag / Entlastung', pe.kinderzuschlag, 'betrag'),
    field('sparerpauschbetrag', 'Sparerpauschbetrag', pe.sparerpauschbetrag, 'betrag'),
    field(
      'erstattungOderNachzahlung',
      'Noch zu zahlen / Nachzahlung',
      pe.erstattungOderNachzahlung,
      'betrag'
    ),
    field(
      'zuVersteuerndesEinkommen',
      'Zu versteuerndes Einkommen',
      pe.zuVersteuerndesEinkommen,
      'betrag'
    ),
    field(
      'verspaetungszuschlag',
      'Verspätungszuschlag',
      pe.verspaetungszuschlag,
      'betrag'
    ),
    field(
      'nachzahlungszinsen',
      'Nachzahlungszinsen',
      pe.nachzahlungszinsen,
      'betrag'
    ),
    field('hasRentalIncome', 'Vermietung erkannt', pe.hasRentalIncome, 'flag'),
    field('hasCapitalIncome', 'Kapitalerträge erkannt', pe.hasCapitalIncome, 'flag'),
    field(
      'hasBusinessIncome',
      'Gewerbebetrieb erkannt',
      pe.hasBusinessIncome,
      'flag'
    ),
    field('isCrossBorder', 'Grenzgänger / Ausland erkannt', pe.isCrossBorder, 'flag'),
    field('workCountry', 'Arbeitsland (Hinweis)', pe.workCountry, 'stammdaten'),
    field('dbaMethodHint', 'DBA-Methode (Hinweis)', pe.dbaMethodHint, 'flag'),
    field(
      'foreignEmploymentIncome',
      'Ausländischer Arbeitslohn',
      pe.foreignEmploymentIncome,
      'betrag'
    ),
    field(
      'foreignWithholdingTax',
      'Abzugsteuer Schweiz / Quellensteuer',
      pe.foreignWithholdingTax,
      'betrag'
    ),
  ].filter(Boolean) as BescheidImportFieldPreview[];

  const pageNote =
    pagesProcessed != null
      ? ` Seiten verarbeitet: ${pagesProcessed}${
          pageCount != null && pageCount !== pagesProcessed
            ? ` / ${pageCount}`
            : ''
        }.`
      : '';

  const amountFields = fields.filter((f) => f.kind === 'betrag');
  const pageTexts = pages.map((p) => p.text);
  const legalPages = pageTexts.filter((t) => isLegalBoilerplatePageText(t)).length;
  const allText = content || pageTexts.join('\n\n');
  let extractionNoteDe = opts?.extractionNoteDe ?? null;
  if (
    baseline.detected &&
    amountFields.length === 0 &&
    (legalPages > 0 || isLegalBoilerplatePageText(allText)) &&
    !hasBescheidAmountLabels(allText)
  ) {
    extractionNoteDe =
      'Diese Scan-Seite(n) sind oft nur rechtliche Hinweise (Zahlung/Datenschutz). Beträge wie Einkünfte, festgesetzte Steuer und Vorauszahlungen stehen auf anderen der 9 Seiten — OCR muss alle Seiten lesen. Hilfsmittel, bitte prüfen.';
  }

  return {
    detected: baseline.detected && documentKind !== 'other',
    documentKind,
    documentKindLabelDe,
    documentId: opts?.documentId,
    sourceYear,
    targetYear,
    confidence: baseline.confidence,
    needsReview: true,
    promptDe,
    disclaimerDe: BESCHEID_IMPORT_DISCLAIMER_DE,
    noticeDe: baseline.detected
      ? `${VIRTUAL_BESCHEID_NOTICE_DE} ${PROFILE_REFRESH_NOTICE_DE} Orientierung für ${targetYear} aus ${documentKindLabelDe} ${sourceYear}.${pageNote}`
      : baseline.noticeDe,
    fields,
    lines: baseline.lines.map((l) => ({
      key: l.key,
      labelDe: l.labelDe,
      amount: l.amount,
    })),
    profileExtract: pe,
    baseline,
    extractionNoteDe,
    pageCount: pageCount ?? null,
    pagesProcessed: pagesProcessed ?? null,
  };
}
