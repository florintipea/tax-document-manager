/**
 * Extract Steuerprofil hints from a prior ELSTER return / Steuerbescheid PDF text.
 * Heuristic only — never claims completeness. No ERiC / no auto-submit.
 * Never invents amounts — only returns values found by labeled heuristics.
 */

import { normalizeIdNr, emptyToNull } from '@/lib/tax/steuerprofil-fields';
import {
  extractLabeledAmount,
  extractLabeledAmounts,
} from '@/lib/tax/extract-euro';
import {
  hasBescheidAmountLabels,
  isLegalBoilerplatePageText,
  normalizeOcrBescheidText,
} from '@/lib/utils/ocr-text-normalize';

export const PROFILE_REFRESH_NOTICE_DE =
  'Aus Bescheid übernommen (zur Prüfung) — du kannst jederzeit ändern';

export interface PriorElsterProfileExtract {
  detected: boolean;
  confidence: number;
  /** Veranlagungsjahr from Bescheid if found */
  sourceYear?: number | null;
  vorname?: string | null;
  nachname?: string | null;
  geburtsdatum?: string | null;
  idNr?: string | null;
  steuernummer?: string | null;
  finanzamt?: string | null;
  street?: string | null;
  zip?: string | null;
  city?: string | null;
  bundesland?: string | null;
  steuerklasse?: string | null;
  numberOfChildren?: number | null;
  deFilingMode?: 'einzel' | 'zusammen' | null;
  /** Soft hint only — never overwrite religion without review */
  religionHint?: string | null;
  /** Mapped religion code when clear (ev|rk) — still needs review */
  religion?: 'ev' | 'rk' | 'sonstige' | null;
  employmentIncome?: number | null;
  summeEinkuenfte?: number | null;
  taxWithheld?: number | null;
  kirchensteuer?: number | null;
  solidaritaetszuschlag?: number | null;
  festgesetzteEinkommensteuer?: number | null;
  vorauszahlungen?: number | null;
  werbungskosten?: number | null;
  arbeitnehmerPauschbetrag?: number | null;
  sonderausgaben?: number | null;
  sonderausgabenPauschbetrag?: number | null;
  aussergewoehnlicheBelastungen?: number | null;
  kinderfreibetrag?: number | null;
  kinderzuschlag?: number | null;
  sparerpauschbetrag?: number | null;
  erstattungOderNachzahlung?: number | null;
  /** zu versteuerndes Einkommen / ESt-Tarif maßgebender Betrag */
  zuVersteuerndesEinkommen?: number | null;
  /** Verspätungszuschlag (§ 152 AO) */
  verspaetungszuschlag?: number | null;
  /** Nachzahlungszinsen / festzusetzende Zinsen */
  nachzahlungszinsen?: number | null;
  /** Partner / Ehegatte (Zusammenveranlagung) */
  partnerVorname?: string | null;
  partnerNachname?: string | null;
  partnerIdNr?: string | null;
  partnerSteuernummer?: string | null;
  partnerSteuerklasse?: string | null;
  partnerReligionHint?: string | null;
  spouseIncome?: number | null;
  hasRentalIncome?: boolean | null;
  hasCapitalIncome?: boolean | null;
  hasBusinessIncome?: boolean | null;
  hasEmploymentIncome?: boolean | null;
  /** Grenzgaenger / DBA / CH */
  isCrossBorder?: boolean | null;
  workCountry?: string | null;
  dbaMethodHint?: 'freistellung' | 'anrechnung' | 'unbekannt' | null;
  foreignEmploymentIncome?: number | null;
  foreignWithholdingTax?: number | null;
  fieldsUpdated: string[];
  notesDe: string;
}

/** Document kinds that feed Steuerprofil takeover (Hilfsmittel). */
export type PriorTaxDocumentKind = 'bescheid' | 'steuererklaerung' | 'other';

/**
 * Distinguish Steuerbescheid vs Steuererklärung vs other Belege.
 * Prefer stronger Bescheid markers when both appear (Bescheid often cites the Erklärung).
 */
export function classifyPriorTaxDocument(
  fileName: string,
  content?: string | null
): PriorTaxDocumentKind {
  const t = normalizeOcrBescheidText(`${fileName}\n${content || ''}`).toLowerCase();

  const bescheidScore =
    Number(/einkommensteuerbescheid|festsetzungsbescheid|lohnsteuerbescheid/.test(t)) * 3 +
    Number(/\bsteuerbescheid\b|\bbescheid\s+für\b|\bbescheid\b/.test(t)) * 2 +
    Number(/festgesetzte\s+(?:einkommen)?steuer|festsetzung/.test(t)) +
    Number(/veranlagungszeitraum/.test(t));

  const erklaerungScore =
    Number(
      /einkommensteuererklärung|einkommensteuererklaerung|steuererklärung|steuererklaerung/.test(
        t
      )
    ) * 3 +
    Number(/mein\s*elster/.test(t)) * 2 +
    Number(/elster/.test(t)) +
    Number(/anlage\s*n\b|veranlagung/.test(t));

  if (bescheidScore >= 2 && bescheidScore >= erklaerungScore) return 'bescheid';
  if (erklaerungScore >= 2 && erklaerungScore > bescheidScore) {
    return 'steuererklaerung';
  }
  // Filename-only hints
  if (/bescheid|festsetz/i.test(fileName)) return 'bescheid';
  if (/erkl[aä]rung|elster|est[_-]?20/i.test(fileName)) return 'steuererklaerung';

  if (
    /identifikationsnummer|idnr|steuerliche\s+identifikationsnummer|steuernummer|finanzamt|einkommensteuer/.test(
      t
    ) &&
    (bescheidScore > 0 || erklaerungScore > 0)
  ) {
    return bescheidScore >= erklaerungScore ? 'bescheid' : 'steuererklaerung';
  }

  return 'other';
}

export function looksLikePriorElster(fileName: string, content: string): boolean {
  return classifyPriorTaxDocument(fileName, content) !== 'other';
}

export function priorTaxDocumentLabelDe(kind: PriorTaxDocumentKind): string {
  if (kind === 'bescheid') return 'Steuerbescheid';
  if (kind === 'steuererklaerung') return 'Steuererklärung';
  return 'Steuerdokument';
}

export function inferBescheidSourceYear(
  fileName: string,
  content: string
): number | null {
  const blob = normalizeOcrBescheidText(`${fileName} ${content}`);
  const m =
    blob.match(
      /(?:Veranlagungszeitraum|Bescheid\s+für(?:\s+das)?(?:\s+Jahr)?\s*|Einkommensteuerbescheid\s+|Einkommensteuer\s+)(20\d{2})/i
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

/** Second IdNr often belongs to Ehegatte on joint returns. */
function extractPartnerIdNr(text: string, primaryIdNr?: string | null): string | null {
  const labeled =
    text.match(
      /(?:Ehegatte|Ehegattin|Ehepartner(?:in)?|Partner(?:in)?|Ehemann|Ehefrau)[^\n]{0,80}(?:Identifikationsnummer|IdNr\.?)[:\s]*([0-9OIl|\s]{11,18})/i
    ) ||
    text.match(
      /(?:Identifikationsnummer|IdNr\.?)[^\n]{0,40}(?:Ehegatte|Ehegattin|Partner)[:\s]*([0-9OIl|\s]{11,18})/i
    );
  if (labeled?.[1]) {
    const id = normalizeIdNr(
      labeled[1].replace(/[Oo]/g, '0').replace(/[Il|]/g, '1')
    );
    if (id && id.length === 11 && id !== primaryIdNr) return id;
  }

  const all: string[] = [];
  const re =
    /(?:Identifikationsnummer|IdNr\.?)[:\s]*([0-9OIl|\s]{11,18})/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const id = normalizeIdNr(
      m[1].replace(/[Oo]/g, '0').replace(/[Il|]/g, '1')
    );
    if (id && id.length === 11 && !all.includes(id)) all.push(id);
  }
  if (primaryIdNr) {
    const other = all.find((id) => id !== primaryIdNr);
    return other ?? null;
  }
  return all.length >= 2 ? all[1] : null;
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

function extractFinanzamt(text: string): string | null {
  const m = text.match(
    /Finanzamt\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß\- ]{2,50})(?:\n|,|\s{2}|$)/i
  );
  return emptyToNull(m?.[1]?.trim() ?? null);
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
    if (
      /^Vorname/i.test(m[0].trim()) ||
      /Vorname[\s\S]*Nachname|Familienname/i.test(m[0])
    ) {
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

function extractPartnerName(
  text: string,
  primary?: { vorname?: string; nachname?: string }
): { vorname?: string; nachname?: string } {
  const m =
    text.match(
      /(?:Ehegatte|Ehegattin|Ehepartner(?:in)?|Ehemann|Ehefrau|Partner(?:in)?)[:\s]+([A-ZÄÖÜ][a-zäöüß\-]+)\s*,\s*([A-ZÄÖÜ][a-zäöüß\-]+)/i
    ) ||
    text.match(
      /(?:Ehegatte|Ehegattin|Ehepartner(?:in)?|Ehemann|Ehefrau)[:\s]+([A-ZÄÖÜ][a-zäöüß\-]+)\s+([A-ZÄÖÜ][a-zäöüß\-]+)/i
    );
  if (!m) return {};
  const nachname = m[1];
  const vorname = m[2];
  if (
    primary?.nachname &&
    primary.nachname.toLowerCase() === nachname.toLowerCase() &&
    primary?.vorname &&
    primary.vorname.toLowerCase() === vorname.toLowerCase()
  ) {
    return {};
  }
  return { nachname, vorname };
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

function normalizeSteuerklasse(raw: string): string | null {
  const map: Record<string, string> = {
    '1': 'I',
    '2': 'II',
    '3': 'III',
    '4': 'IV',
    '5': 'V',
    '6': 'VI',
  };
  const up = raw.toUpperCase();
  return map[up] || (/^[IVX]{1,3}$/.test(up) ? up : null);
}

function extractSteuerklasseNear(
  text: string,
  context?: RegExp
): string | null {
  if (context) {
    const block = text.match(
      new RegExp(
        `(?:${context.source})[^\\n]{0,120}Steuerklasse[:\\s]*([IViv]{1,3}|[1-6])`,
        'i'
      )
    );
    if (block?.[1]) return normalizeSteuerklasse(block[1]);
  }
  const sk = text.match(/Steuerklasse[:\s]*([IViv]{1,3}|[1-6])/i);
  if (sk?.[1]) return normalizeSteuerklasse(sk[1]);
  return null;
}

function extractGeburtsdatum(text: string): string | null {
  const m = text.match(
    /(?:Geburtsdatum|geboren\s+am)[:\s]*(\d{1,2})[./](\d{1,2})[./](19\d{2}|20\d{2})/i
  );
  if (!m) return null;
  const d = m[1].padStart(2, '0');
  const mo = m[2].padStart(2, '0');
  return `${m[3]}-${mo}-${d}`;
}

function detectGrenzgaenger(text: string): {
  isCrossBorder: boolean | null;
  workCountry: string | null;
  dbaMethodHint: 'freistellung' | 'anrechnung' | 'unbekannt' | null;
} {
  const gg =
    /Grenzg[aä]nger|Grenzgaenger|Doppelbesteuerungsabkommen|\bDBA\b|Schweiz|Schweizer|Abzugsteuer\s+Schweiz|Quellensteuer\s+(?:Schweiz|CH)|Ans[aä]ssigkeit\s+Schweiz|Arbeitnehmer\s+in\s+der\s+Schweiz|Lohnausweis/i.test(
      text
    );
  if (!gg) {
    return { isCrossBorder: null, workCountry: null, dbaMethodHint: null };
  }
  let workCountry: string | null = null;
  if (/\bSchweiz|\bCH\b|Schweizer/i.test(text)) workCountry = 'CH';
  else if (/\bÖsterreich|\bOesterreich|\bAT\b/i.test(text)) workCountry = 'AT';
  else if (/\bLuxemburg|\bLU\b/i.test(text)) workCountry = 'LU';
  else if (/\bFrankreich|\bFR\b/i.test(text)) workCountry = 'FR';
  else if (/\bNiederlande|\bNL\b/i.test(text)) workCountry = 'NL';

  let dbaMethodHint: 'freistellung' | 'anrechnung' | 'unbekannt' | null =
    'unbekannt';
  if (/Freistellung|freigestellt/i.test(text)) dbaMethodHint = 'freistellung';
  else if (/Anrechnung/i.test(text)) dbaMethodHint = 'anrechnung';

  return { isCrossBorder: true, workCountry, dbaMethodHint };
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
  const finanzamt = extractFinanzamt(text);
  const name = extractName(text);
  const partnerName = extractPartnerName(text, name);
  const addr = extractAddress(text);
  const geburtsdatum = extractGeburtsdatum(text);

  const steuerklasse = extractSteuerklasseNear(text);
  const partnerSteuerklasse = extractSteuerklasseNear(
    text,
    /Ehegatte|Ehegattin|Ehepartner|Ehemann|Ehefrau|Partner/
  );

  let numberOfChildren: number | null = null;
  const kids =
    text.match(
      /(?:Anzahl\s+der\s+Kinder|Anzahl\s+Kinder|Kinderfreibetr[aä]ge?|Kindergeld|Kinder)[:\s]*(\d{1,2})/i
    ) ||
    text.match(
      /Freibetr[aä]gen?\s+für\s+(\d{1,2})\s*Kind(?:er)?/i
    ) ||
    text.match(/für\s+(\d{1,2})\s*Kind(?:er)?/i);
  if (kids?.[1]) numberOfChildren = Math.min(20, parseInt(kids[1], 10));

  let deFilingMode: 'einzel' | 'zusammen' | null = null;
  if (
    /Zusammenveranlagung|zusammen\s+veranlagt|Ehegatten|gemeinsame\s+Veranlagung|Splittingtarif|Ehemann|Ehefrau/i.test(
      text
    )
  ) {
    deFilingMode = 'zusammen';
  } else if (/Einzelveranlagung|einzeln\s+veranlagt/i.test(text)) {
    deFilingMode = 'einzel';
  }

  // Ehemann / Ehefrau columns after Bruttoarbeitslohn (Finanzamt table layout)
  const bruttoCols = extractLabeledAmounts(
    text,
    /Bruttoarbeitslohn|Einkünfte\s+aus\s+nichtselbständiger\s+Arbeit|Arbeitslohn/,
    3
  );
  const employmentIncome = bruttoCols[0] ?? null;
  const summeCols = extractLabeledAmounts(
    text,
    /Summe\s+der\s+Einkünfte|Gesamtbetrag\s+der\s+Einkünfte/,
    3
  );
  // Prefer insgesamt (3rd col) when present, else first labeled amount
  const summeEinkuenfte =
    (summeCols.length >= 3 ? summeCols[2] : summeCols[0]) ?? null;
  const taxWithheld =
    extractLabeledAmount(
      text,
      /Steuerabzug\s+vom\s+Lohn|ab\s+Steuerabzug\s+vom\s+Lohn|Lohnsteuer|einbehaltene\s+Lohnsteuer|anrechenbare\s+Lohnsteuer/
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
      /Festgesetzt\s+werden|festzusetzende\s+Einkommensteuer|festgesetzte\s+Einkommensteuer|Einkommensteuer\s+festgesetzt|festgesetzte\s+Steuer/
    ) || null;
  const vorauszahlungen =
    extractLabeledAmount(
      text,
      /bereits\s+getilgt|(?:Einkommensteuer[-\s]*)?Vorauszahlungen|geleistete\s+Vorauszahlungen|anrechenbare\s+Vorauszahlungen|Einkommenst\.?\s*Vorausz/
    ) || null;

  const arbeitnehmerPauschbetrag =
    extractLabeledAmount(
      text,
      /Arbeitnehmer-Pauschbetrag|Arbeitnehmerpauschbetrag|Pauschbetrag\s+für\s+Werbungskosten/
    ) || null;
  const werbungskosten =
    extractLabeledAmount(
      text,
      /Summe\s+der\s+Werbungskosten|Werbungskosten(?!\s*pausch)|berücksichtigte\s+Werbungskosten/
    ) ||
    arbeitnehmerPauschbetrag ||
    null;
  const sonderausgabenPauschbetrag =
    extractLabeledAmount(
      text,
      /Sonderausgaben-Pauschbetrag|Sonderausgabenpauschbetrag/
    ) || null;
  // Prefer Vorsorge-Summe / Altersvorsorge residual when present
  const sonderausgaben =
    extractLabeledAmount(
      text,
      /Summe\s+der\s+abziehbaren\s+Vorsorgeaufwendungen|abziehbare\s+Vorsorgeaufwendungen/
    ) ||
    extractLabeledAmount(text, /Sonderausgaben(?!-?Pausch)/) ||
    sonderausgabenPauschbetrag ||
    null;
  const aussergewoehnlicheBelastungen =
    extractLabeledAmount(
      text,
      /au[sß]ergew[oö]hnliche\s+Belastungen|außergewöhnliche\s+Belastungen/
    ) || null;
  const kinderfreibetrag =
    extractLabeledAmount(
      text,
      /Kinderfreibetrag|Freibetr[aä]ge?\s+für\s+Kinder/
    ) || null;
  const kinderzuschlag =
    extractLabeledAmount(
      text,
      /Kinderzuschlag|Kinderzulage|Entlastungsbetrag\s+für\s+Alleinerziehende/
    ) || null;
  const sparerpauschbetrag =
    extractLabeledAmount(text, /Sparerpauschbetrag|Sparer-Pauschbetrag/) ||
    null;
  // Prefer final "noch zu zahlen" over intermediate underpayment / verbleibende Steuer
  const nachzahlung =
    extractLabeledAmount(text, /noch\s+zu\s+zahlen/) ||
    extractLabeledAmount(text, /mithin\s+sind\s+zu\s+wenig\s+entrichtet/) ||
    extractLabeledAmount(
      text,
      /Nachzahlung|Abschlusszahlung|zu\s+zahlende\s+Steuer/
    ) ||
    extractLabeledAmount(text, /verbleibende\s+Steuer/) ||
    null;
  const erstattung =
    extractLabeledAmount(
      text,
      /mithin\s+sind\s+zu\s+viel\s+entrichtet|Erstattung|Steuererstattung|Guthaben/
    ) || null;

  const zuVersteuerndesEinkommen =
    extractLabeledAmount(
      text,
      /zu\s+versteuerndes\s+Einkommen|maßgebender\s+Betrag|ESt-Tarifs?\s+maßgebender\s+Betrag/
    ) || null;
  const verspaetungszuschlag =
    extractLabeledAmount(
      text,
      /Zuschlag\s+wegen\s+versp[aä]teter\s+Abgabe(?:\/Nichtabgabe)?(?:\s+der\s+Einkommensteuererkl[aä]rung)?(?:\s*\([^)]*\))?/
    ) ||
    extractLabeledAmount(
      text,
      /Versp[aä]tungszuschlag(?!\s+und)(?!\s*,)/
    ) ||
    null;
  const nachzahlungszinsen =
    extractLabeledAmount(
      text,
      /Nachzahlungszinsen|festzusetzende\s+Zinsen\s*\(?Nachzahlungszinsen\)?/
    ) || null;

  const spouseIncome =
    bruttoCols[1] ??
    (extractLabeledAmount(
      text,
      /(?:Ehegatte|Ehegattin|Ehepartner|Partner|Ehefrau)[^\n]{0,40}(?:Bruttoarbeitslohn|Arbeitslohn|Einkünfte)/
    ) ||
      extractLabeledAmount(
        text,
        /Bruttoarbeitslohn\s+(?:Ehegatte|Ehegattin|Partner|Ehefrau)/
      ) ||
      null);

  const partnerIdNr = extractPartnerIdNr(text, idNr);
  const partnerSteuernummer = (() => {
    const m = text.match(
      /(?:Ehegatte|Ehegattin|Partner)[^\n]{0,60}(?:Steuernummer|StNr\.?)[:\s]*([0-9OIl|/-\s]{8,22})/i
    );
    if (!m?.[1]) return null;
    return emptyToNull(
      m[1]
        .replace(/[Oo]/g, '0')
        .replace(/[Il|]/g, '1')
        .replace(/\s+/g, ' ')
    );
  })();

  let religionHint: string | null = null;
  let religion: 'ev' | 'rk' | 'sonstige' | null = null;
  if (/Kirchensteuer|evangelisch|\bev\b|römisch|katholisch|\brk\b/i.test(text)) {
    if (/evangelisch|\bev\b/i.test(text)) {
      religionHint = 'ev (Hinweis)';
      religion = 'ev';
    } else if (/römisch|katholisch|\brk\b/i.test(text)) {
      religionHint = 'rk (Hinweis)';
      religion = 'rk';
    } else {
      religionHint = 'Kirchensteuer erkannt';
      religion = 'sonstige';
    }
  }

  let partnerReligionHint: string | null = null;
  if (
    /(?:Ehegatte|Ehegattin|Partner).{0,80}(?:evangelisch|\bev\b)/i.test(text)
  ) {
    partnerReligionHint = 'ev (Hinweis)';
  } else if (
    /(?:Ehegatte|Ehegattin|Partner).{0,80}(?:römisch|katholisch|\brk\b)/i.test(
      text
    )
  ) {
    partnerReligionHint = 'rk (Hinweis)';
  }

  const hasRentalIncome = /Vermietung\s+und\s+Verpachtung|Anlage\s+V\b/i.test(
    text
  )
    ? true
    : null;
  const hasCapitalIncome = /Kapitalerträge|Anlage\s+KAP\b/i.test(text)
    ? true
    : null;
  const hasBusinessIncome =
    /Eink[uü]nfte\s+aus\s+Gewerbebetrieb|Gewerbebetrieb|als\s+Einzelunternehmer|Anlage\s+G\b/i.test(
      text
    )
      ? true
      : null;
  const hasEmploymentIncome =
    employmentIncome != null ||
    /nichtselbständiger\s+Arbeit|Anlage\s+N\b|Bruttoarbeitslohn/i.test(text)
      ? true
      : null;

  const gg = detectGrenzgaenger(text);
  const foreignEmploymentIncome =
    extractLabeledAmount(
      text,
      /ausländischer\s+Arbeitslohn|Schweizer\s+Arbeitslohn|Arbeitslohn\s+(?:Schweiz|CH)|foreign\s+employment|Einkünfte\s+aus\s+ausländischer/
    ) || null;
  const foreignWithholdingTax =
    extractLabeledAmount(
      text,
      /Abzugsteuer\s+Schweiz|Quellensteuer|ausländische\s+(?:Steuer|Abzug)|Schweizer\s+Quellensteuer/
    ) || null;

  const sourceYear = inferBescheidSourceYear(fileName, content || '');

  const push = (key: string, v: unknown) => {
    if (v != null && v !== '') fieldsUpdated.push(key);
  };
  push('idNr', idNr);
  push('steuernummer', steuernummer);
  push('finanzamt', finanzamt);
  push('vorname', name.vorname);
  push('nachname', name.nachname);
  push('geburtsdatum', geburtsdatum);
  push('street', addr.street);
  push('zip', addr.zip);
  push('city', addr.city);
  push('steuerklasse', steuerklasse);
  push('numberOfChildren', numberOfChildren);
  push('deFilingMode', deFilingMode);
  push('religionHint', religionHint);
  push('religion', religion);
  push('hasRentalIncome', hasRentalIncome);
  push('hasCapitalIncome', hasCapitalIncome);
  push('hasBusinessIncome', hasBusinessIncome);
  push('hasEmploymentIncome', hasEmploymentIncome);
  push('employmentIncomeHint', employmentIncome);
  push('summeEinkuenfteHint', summeEinkuenfte);
  push('taxWithheldHint', taxWithheld);
  push('kirchensteuerHint', kirchensteuer);
  push('soliHint', solidaritaetszuschlag);
  push('festgesetzteEinkommensteuerHint', festgesetzteEinkommensteuer);
  push('vorauszahlungenHint', vorauszahlungen);
  push('werbungskostenHint', werbungskosten);
  push('arbeitnehmerPauschbetragHint', arbeitnehmerPauschbetrag);
  push('sonderausgabenHint', sonderausgaben);
  push('aussergewoehnlicheBelastungenHint', aussergewoehnlicheBelastungen);
  push('kinderfreibetragHint', kinderfreibetrag);
  push('kinderzuschlagHint', kinderzuschlag);
  push('sparerpauschbetragHint', sparerpauschbetrag);
  // Prefer open balance (noch zu zahlen) over tiny "zu viel entrichtet" credits
  push(
    'erstattungOderNachzahlungHint',
    nachzahlung ?? erstattung
  );
  push('zuVersteuerndesEinkommenHint', zuVersteuerndesEinkommen);
  push('verspaetungszuschlagHint', verspaetungszuschlag);
  push('nachzahlungszinsenHint', nachzahlungszinsen);
  push('partnerVorname', partnerName.vorname);
  push('partnerNachname', partnerName.nachname);
  push('partnerIdNr', partnerIdNr);
  push('partnerSteuernummer', partnerSteuernummer);
  push('partnerSteuerklasse', partnerSteuerklasse);
  push('partnerReligionHint', partnerReligionHint);
  push('spouseIncomeHint', spouseIncome);
  push('isCrossBorder', gg.isCrossBorder);
  push('workCountry', gg.workCountry);
  push('dbaMethodHint', gg.dbaMethodHint);
  push('foreignEmploymentIncomeHint', foreignEmploymentIncome);
  push('foreignWithholdingTaxHint', foreignWithholdingTax);
  if (sourceYear != null) fieldsUpdated.push('sourceYear');

  const hitCount = fieldsUpdated.length;
  const confidence = Math.min(0.9, 0.35 + hitCount * 0.045);
  const legalOnly =
    isLegalBoilerplatePageText(text) && !hasBescheidAmountLabels(text);
  const amountFieldCount = [
    employmentIncome,
    summeEinkuenfte,
    taxWithheld,
    festgesetzteEinkommensteuer,
    vorauszahlungen,
    werbungskosten,
    sonderausgaben,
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
    geburtsdatum,
    idNr,
    steuernummer,
    finanzamt,
    street: addr.street ?? null,
    zip: addr.zip ?? null,
    city: addr.city ?? null,
    bundesland: null,
    steuerklasse,
    numberOfChildren,
    deFilingMode,
    religionHint,
    religion,
    employmentIncome,
    summeEinkuenfte,
    taxWithheld,
    kirchensteuer,
    solidaritaetszuschlag,
    festgesetzteEinkommensteuer,
    vorauszahlungen,
    werbungskosten,
    arbeitnehmerPauschbetrag,
    sonderausgaben,
    sonderausgabenPauschbetrag,
    aussergewoehnlicheBelastungen,
    kinderfreibetrag,
    kinderzuschlag,
    sparerpauschbetrag,
    erstattungOderNachzahlung: nachzahlung ?? erstattung,
    zuVersteuerndesEinkommen,
    verspaetungszuschlag,
    nachzahlungszinsen,
    partnerVorname: partnerName.vorname ?? null,
    partnerNachname: partnerName.nachname ?? null,
    partnerIdNr,
    partnerSteuernummer,
    partnerSteuerklasse,
    partnerReligionHint,
    spouseIncome,
    hasRentalIncome,
    hasCapitalIncome,
    hasBusinessIncome,
    hasEmploymentIncome,
    isCrossBorder: gg.isCrossBorder,
    workCountry: gg.workCountry,
    dbaMethodHint: gg.dbaMethodHint,
    foreignEmploymentIncome,
    foreignWithholdingTax,
    fieldsUpdated,
    notesDe,
  };
}
