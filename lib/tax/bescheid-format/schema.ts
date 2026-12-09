/**
 * Data-driven DE Steuerbescheid / Steuererklärung format schema.
 * Learned from Finanzamt typewriter Muster layouts — Hilfsmittel only.
 * Used for OCR label recognition + reusable Muster templates (not an official Bescheid).
 */

export type BescheidColumnId = 'ehemann' | 'ehefrau' | 'insgesamt' | 'single';

export type BescheidSectionId =
  | 'header'
  | 'festsetzung'
  | 'art_der_steuerfestsetzung'
  | 'abrechnung'
  | 'vorauszahlungen'
  | 'jahresvorauszahlungen'
  | 'besteuerungsgrundlagen'
  | 'einkuenfte_nichtselbstaendig'
  | 'einkuenfte_gewerbe'
  | 'einkuenfte_vermietung'
  | 'einkuenfte_kapital'
  | 'summe_einkuenfte'
  | 'sonderausgaben'
  | 'aussergewoehnliche_belastungen'
  | 'zu_versteuerndes_einkommen'
  | 'steuerberechnung'
  | 'verspaetungszuschlag'
  | 'solidaritaetszuschlag'
  | 'zinsen'
  | 'rechtsbehelfsbelehrung'
  | 'legal_boilerplate';

export type BescheidFieldKey =
  | 'employmentIncome'
  | 'spouseIncome'
  | 'summeEinkuenfte'
  | 'taxWithheld'
  | 'festgesetzteEinkommensteuer'
  | 'vorauszahlungen'
  | 'foreignWithholdingTax'
  | 'erstattungOderNachzahlung'
  | 'zuVersteuerndesEinkommen'
  | 'werbungskosten'
  | 'arbeitnehmerPauschbetrag'
  | 'sonderausgaben'
  | 'aussergewoehnlicheBelastungen'
  | 'kinderfreibetrag'
  | 'kinderzuschlag'
  | 'sparerpauschbetrag'
  | 'solidaritaetszuschlag'
  | 'kirchensteuer'
  | 'verspaetungszuschlag'
  | 'nachzahlungszinsen'
  | 'hasRentalIncome'
  | 'hasCapitalIncome'
  | 'hasBusinessIncome'
  | 'isCrossBorder'
  | 'numberOfChildren'
  | 'deFilingMode';

export interface BescheidLabelPattern {
  /** Canonical DE label as printed on Finanzamt Bescheid */
  labelDe: string;
  /** Regex source for OCR / parser matching */
  match: string;
  /** Maps into PriorElster / profile-apply field when amount/flag found */
  fieldKey?: BescheidFieldKey;
  /** Column role when multi-column table */
  column?: BescheidColumnId | 'first' | 'second' | 'third';
  notesDe?: string;
}

export interface BescheidSectionSchema {
  id: BescheidSectionId;
  titleDe: string;
  /** Spaced-out Finanzamt headers sometimes appear like this */
  spacedTitleDe?: string;
  /** Section presence markers (any → section likely present) */
  markers: string[];
  columns?: BescheidColumnId[];
  labels: BescheidLabelPattern[];
  notesDe?: string;
}

export interface BescheidFormatSchema {
  id: string;
  nameDe: string;
  documentKinds: Array<'bescheid' | 'steuererklaerung'>;
  disclaimerDe: string;
  columns: Array<{ id: BescheidColumnId; labelDe: string }>;
  sections: BescheidSectionSchema[];
}

/** Official-looking column triad on Zusammenveranlagung pages. */
export const BESCHEID_COLUMN_MODEL: BescheidFormatSchema['columns'] = [
  { id: 'ehemann', labelDe: 'Ehemann' },
  { id: 'ehefrau', labelDe: 'Ehefrau' },
  { id: 'insgesamt', labelDe: 'insgesamt' },
];

/**
 * Canonical Finanzamt Einkommensteuerbescheid layout sections + labels.
 * Amounts are never invented here — only structure / recognition anchors.
 */
export const EINKOMMENSTEUERBESCHEID_FORMAT: BescheidFormatSchema = {
  id: 'de-einkommensteuerbescheid-finanzamt-typewriter',
  nameDe: 'Einkommensteuerbescheid (Finanzamt, Schreibmaschine)',
  documentKinds: ['bescheid'],
  disclaimerDe:
    'Muster-/Schema-Referenz (Hilfsmittel). Kein offizieller Bescheid, keine Steuerberatung, kein ELSTER-Auto-Submit.',
  columns: BESCHEID_COLUMN_MODEL,
  sections: [
    {
      id: 'header',
      titleDe: 'Bescheid-Kopf',
      markers: [
        'Bescheid für',
        'Einkommensteuerbescheid',
        'Veranlagungszeitraum',
        'Solidaritätszuschlag',
      ],
      labels: [
        {
          labelDe: 'Bescheid für Jahr',
          match: 'Bescheid\\s+für(?:\\s+das)?(?:\\s+Jahr)?\\s*(20\\d{2})',
          notesDe: 'Veranlagungsjahr',
        },
        {
          labelDe: 'Zusammenveranlagung / Splittingtarif',
          match: 'Zusammenveranlagung|Splittingtarif',
          fieldKey: 'deFilingMode',
        },
      ],
    },
    {
      id: 'festsetzung',
      titleDe: 'Festsetzung',
      spacedTitleDe: 'F e s t s e t z u n g',
      markers: ['Festsetzung', 'Art der Steuerfestsetzung'],
      notesDe:
        'Vier-Spalten-Tabelle: Einkommensteuer | Zinsen | Verspätungszuschlag | Solidaritätszuschlag',
      labels: [
        {
          labelDe: 'Einkommensteuer / Zinsen / Verspätungszuschlag / Soli',
          match:
            'Einkommensteuer\\s*€|Zinsen\\s+zur\\s+Einkommenst|Versp[aä]tungszuschlag\\s*€|Solidarit[aä]tszuschlag\\s*€',
          notesDe: 'Spaltenköpfe der Festsetzungstabelle',
        },
      ],
    },
    {
      id: 'art_der_steuerfestsetzung',
      titleDe: 'Art der Steuerfestsetzung',
      markers: ['Art der Steuerfestsetzung', 'Festgesetzt werden'],
      labels: [
        {
          labelDe: 'Festgesetzt werden',
          match: 'Festgesetzt\\s+werden',
          fieldKey: 'festgesetzteEinkommensteuer',
          column: 'first',
          notesDe: 'Einkommensteuer-Spalte der Festsetzungstabelle',
        },
        {
          labelDe: 'ab Steuerabzug vom Lohn',
          match: '(?:ab\\s+)?Steuerabzug\\s+vom\\s+Lohn',
          fieldKey: 'taxWithheld',
        },
        {
          labelDe: 'Kapitalertragsteuer',
          match: 'Kapitalertragsteuer',
        },
        {
          labelDe: 'Abzugsteuer Schweiz',
          match: 'Abzugsteuer\\s+Schweiz',
          fieldKey: 'foreignWithholdingTax',
          notesDe: 'Setzt auch Grenzgänger/CH-Hinweis',
        },
        {
          labelDe: 'verbleibende Steuer',
          match: 'verbleibende\\s+Steuer',
        },
      ],
    },
    {
      id: 'abrechnung',
      titleDe: 'Abrechnung',
      markers: ['Abrechnung', 'bereits getilgt', 'noch zu zahlen'],
      labels: [
        {
          labelDe: 'bereits getilgt',
          match: 'bereits\\s+getilgt',
          fieldKey: 'vorauszahlungen',
        },
        {
          labelDe: 'mithin sind zu wenig entrichtet',
          match: 'mithin\\s+sind\\s+zu\\s+wenig\\s+entrichtet',
        },
        {
          labelDe: 'noch zu zahlen',
          match: 'noch\\s+zu\\s+zahlen',
          fieldKey: 'erstattungOderNachzahlung',
          notesDe: 'Offener Saldo — bevorzugt gegenüber verbleibende Steuer',
        },
      ],
    },
    {
      id: 'vorauszahlungen',
      titleDe: 'Vorauszahlungen',
      spacedTitleDe: 'V o r a u s z a h l u n g e n',
      markers: [
        'Vorauszahlungen',
        'Als Vorauszahlungen werden festgesetzt',
        '2026 wie bisher',
        '2028 und weitere Jahre',
      ],
      labels: [
        {
          labelDe: 'Als Vorauszahlungen werden festgesetzt',
          match: 'Als\\s+Vorauszahlungen\\s+werden\\s+festgesetzt',
          fieldKey: 'vorauszahlungen',
        },
        {
          labelDe: 'Nachträglich werden festgesetzt',
          match: 'Nachtr[aä]glich\\s+werden\\s+festgesetzt',
          notesDe: 'Nachträgliche Vorauszahlungs-Festsetzung',
        },
        {
          labelDe: '10. März / Juni / September / Dezember',
          match: '10\\.\\s*(?:März|Juni|September|Dezember)',
          notesDe: 'Quartals-Fälligkeiten Vorauszahlung',
        },
      ],
    },
    {
      id: 'jahresvorauszahlungen',
      titleDe: 'Berechnung der Jahresvorauszahlungen',
      markers: [
        'Jahresvorauszahlungen',
        'Jahresvorauszahlungsbetrag',
        'Berechnung der Jahresvorauszahlungen',
      ],
      labels: [
        {
          labelDe: 'Jahresvorauszahlungsbetrag Einkommensteuer',
          match: 'Jahresvorauszahlungsbetrag.*?Einkommensteuer',
          fieldKey: 'vorauszahlungen',
          notesDe: 'Oft Folgejahr (z. B. 2027) — Orientierung',
        },
        {
          labelDe: 'Abzugsteuer Schweiz vom Lohn',
          match: 'Abzugsteuer\\s+Schweiz\\s+vom\\s+Lohn',
          fieldKey: 'foreignWithholdingTax',
        },
        {
          labelDe: 'Erläuterungen zu den Vorauszahlungen',
          match: 'Erl[aä]uterungen\\s+zu\\s+den\\s+Vorauszahlungen',
        },
      ],
    },
    {
      id: 'besteuerungsgrundlagen',
      titleDe: 'Besteuerungsgrundlagen',
      spacedTitleDe: 'B e s t e u e r u n g s g r u n d l a g e n',
      markers: ['Besteuerungsgrundlagen', 'Berechnung des zu versteuernden Einkommens'],
      columns: ['ehemann', 'ehefrau', 'insgesamt'],
      labels: [
        {
          labelDe: 'Ehemann / Ehefrau / insgesamt',
          match: 'Ehemann|Ehefrau|insgesamt',
        },
      ],
    },
    {
      id: 'einkuenfte_nichtselbstaendig',
      titleDe: 'Einkünfte aus nichtselbständiger Arbeit',
      markers: [
        'Einkünfte aus nichtselbständiger Arbeit',
        'Bruttoarbeitslohn',
        'Entfernungspauschale',
      ],
      columns: ['ehemann', 'ehefrau', 'insgesamt'],
      labels: [
        {
          labelDe: 'Bruttoarbeitslohn',
          match: 'Bruttoarbeitslohn',
          fieldKey: 'employmentIncome',
          column: 'first',
          notesDe: '2. Spalte → spouseIncome',
        },
        {
          labelDe: 'Entfernungspauschale',
          match: 'Entfernungspauschale|Tage\\s*[x×*]\\s*\\d+\\s*km',
          notesDe: 'Tage × km × 0,30/0,38 — Werbungskosten-Detail',
        },
        {
          labelDe: 'Summe der Werbungskosten',
          match: 'Summe\\s+der\\s+Werbungskosten',
          fieldKey: 'werbungskosten',
        },
        {
          labelDe: 'Arbeitnehmer-Pauschbetrag',
          match: 'Arbeitnehmer-?Pauschbetrag',
          fieldKey: 'arbeitnehmerPauschbetrag',
        },
      ],
    },
    {
      id: 'einkuenfte_gewerbe',
      titleDe: 'Einkünfte aus Gewerbebetrieb',
      markers: [
        'Einkünfte aus Gewerbebetrieb',
        'als Einzelunternehmer',
        'Gewerbebetrieb',
      ],
      columns: ['ehemann', 'ehefrau', 'insgesamt'],
      labels: [
        {
          labelDe: 'Einkünfte aus Gewerbebetrieb',
          match: 'Eink[uü]nfte\\s+aus\\s+Gewerbebetrieb|als\\s+Einzelunternehmer',
          fieldKey: 'hasBusinessIncome',
        },
      ],
    },
    {
      id: 'einkuenfte_vermietung',
      titleDe: 'Einkünfte aus Vermietung und Verpachtung',
      markers: ['Vermietung und Verpachtung', 'EW-Aktenzeichen', 'Anlage V'],
      columns: ['ehemann', 'ehefrau', 'insgesamt'],
      labels: [
        {
          labelDe: 'Vermietung und Verpachtung',
          match: 'Vermietung\\s+und\\s+Verpachtung',
          fieldKey: 'hasRentalIncome',
        },
      ],
    },
    {
      id: 'einkuenfte_kapital',
      titleDe: 'Einkünfte aus Kapitalvermögen',
      markers: ['Kapitalerträge', 'Sparer-Pauschbetrag', '§ 32d'],
      columns: ['ehemann', 'ehefrau'],
      labels: [
        {
          labelDe: 'Kapitalerträge',
          match: 'Kapitalerträge',
          fieldKey: 'hasCapitalIncome',
        },
        {
          labelDe: 'Sparer-Pauschbetrag',
          match: 'Sparer-?Pauschbetrag|Sparerpauschbetrag',
          fieldKey: 'sparerpauschbetrag',
        },
      ],
    },
    {
      id: 'summe_einkuenfte',
      titleDe: 'Summe / Gesamtbetrag der Einkünfte',
      markers: ['Summe der Einkünfte', 'Gesamtbetrag der Einkünfte'],
      columns: ['ehemann', 'ehefrau', 'insgesamt'],
      labels: [
        {
          labelDe: 'Summe der Einkünfte',
          match: 'Summe\\s+der\\s+Einkünfte',
          fieldKey: 'summeEinkuenfte',
          column: 'third',
        },
        {
          labelDe: 'Gesamtbetrag der Einkünfte',
          match: 'Gesamtbetrag\\s+der\\s+Einkünfte',
          fieldKey: 'summeEinkuenfte',
          column: 'third',
        },
      ],
    },
    {
      id: 'sonderausgaben',
      titleDe: 'Sonderausgaben',
      markers: [
        'Sonderausgaben',
        'Altersvorsorgeaufwendungen',
        'Krankenversicherung',
        'Kinderbetreuungskosten',
      ],
      labels: [
        {
          labelDe: 'Altersvorsorgeaufwendungen',
          match: 'Altersvorsorgeaufwendungen',
          fieldKey: 'sonderausgaben',
        },
        {
          labelDe: 'Beiträge zur Krankenversicherung',
          match: 'Beiträge\\s+zur\\s+Krankenversicherung',
        },
        {
          labelDe: 'Beiträge zur Pflegeversicherung',
          match: 'Beiträge\\s+zur\\s+Pflegeversicherung',
        },
        {
          labelDe: 'Kinderbetreuungskosten',
          match: 'Kinderbetreuungskosten',
        },
        {
          labelDe: 'Summe der abziehbaren Vorsorgeaufwendungen',
          match: 'Summe\\s+der\\s+abziehbaren\\s+Vorsorgeaufwendungen',
          fieldKey: 'sonderausgaben',
        },
      ],
    },
    {
      id: 'aussergewoehnliche_belastungen',
      titleDe: 'Außergewöhnliche Belastungen',
      markers: ['Krankheitskosten', 'zumutbare Belastung', 'außergewöhnliche Belastungen'],
      labels: [
        {
          labelDe: 'Krankheitskosten',
          match: 'Krankheitskosten',
        },
        {
          labelDe: 'zumutbare Belastung',
          match: 'zumutbare\\s+Belastung',
        },
        {
          labelDe: 'außergewöhnliche Belastungen',
          match: 'au[sß]ergew[oö]hnliche\\s+Belastungen',
          fieldKey: 'aussergewoehnlicheBelastungen',
        },
      ],
    },
    {
      id: 'zu_versteuerndes_einkommen',
      titleDe: 'Zu versteuerndes Einkommen',
      markers: [
        'zu versteuerndes Einkommen',
        'maßgebender Betrag',
        'ESt-Tarif',
      ],
      labels: [
        {
          labelDe: 'zu versteuerndes Einkommen',
          match: 'zu\\s+versteuerndes\\s+Einkommen',
          fieldKey: 'zuVersteuerndesEinkommen',
        },
        {
          labelDe: 'Für die Anwendung des ESt-Tarifs maßgebender Betrag',
          match: 'maßgebender\\s+Betrag',
          fieldKey: 'zuVersteuerndesEinkommen',
        },
        {
          labelDe: 'Freibeträge für Kind(er)',
          match: 'Freibetr[aä]gen?\\s+für\\s+(\\d{1,2})\\s*Kind',
          fieldKey: 'numberOfChildren',
        },
      ],
    },
    {
      id: 'steuerberechnung',
      titleDe: 'Berechnung der Steuer',
      markers: [
        'Berechnung der Steuer',
        'festzusetzende Einkommensteuer',
        'Progressionsvorbehalt',
      ],
      labels: [
        {
          labelDe: 'festzusetzende Einkommensteuer',
          match: 'festzusetzende\\s+Einkommensteuer',
          fieldKey: 'festgesetzteEinkommensteuer',
        },
      ],
    },
    {
      id: 'verspaetungszuschlag',
      titleDe: 'Verspätungszuschlag',
      markers: ['Verspätungszuschlag', '§ 152 AO'],
      labels: [
        {
          labelDe: 'Zuschlag wegen verspäteter Abgabe',
          match: 'Zuschlag\\s+wegen\\s+versp[aä]teter\\s+Abgabe',
          fieldKey: 'verspaetungszuschlag',
        },
      ],
    },
    {
      id: 'solidaritaetszuschlag',
      titleDe: 'Berechnung des Solidaritätszuschlags',
      markers: ['Solidaritätszuschlag', 'Bemessungsgrundlage', 'freibleibender Betrag'],
      labels: [
        {
          labelDe: 'davon 5,5 % Solidaritätszuschlag',
          match: 'Solidarit[aä]tszuschlag',
          fieldKey: 'solidaritaetszuschlag',
        },
      ],
    },
    {
      id: 'zinsen',
      titleDe: 'Berechnung der Zinsen',
      markers: ['Nachzahlungszinsen', 'Zinstage', 'festzusetzende Zinsen'],
      labels: [
        {
          labelDe: 'festzusetzende Zinsen (Nachzahlungszinsen)',
          match: 'Nachzahlungszinsen|festzusetzende\\s+Zinsen',
          fieldKey: 'nachzahlungszinsen',
        },
      ],
    },
    {
      id: 'rechtsbehelfsbelehrung',
      titleDe: 'Rechtsbehelfsbelehrung',
      spacedTitleDe: 'R e c h t s b e h e l f s b e l e h r u n g',
      markers: [
        'Rechtsbehelfsbelehrung',
        'Einspruch',
        'Finanzgericht',
      ],
      notesDe:
        'Rechtsmittel-Seite — wenig Betragsfelder; OCR nicht als Festsetzung werten',
      labels: [
        {
          labelDe: 'Einspruch / Klagefrist',
          match: 'Einspruch|innerhalb\\s+eines\\s+Monats|Finanzgericht',
        },
      ],
    },
    {
      id: 'legal_boilerplate',
      titleDe: 'Rechtliche Hinweise',
      markers: [
        'Grundlagenbescheid',
        'Datenschutzhinweis',
        'Zahlung und Folgen',
        'Mein ELSTER',
      ],
      notesDe: 'Anhang-Seiten ohne Festsetzungsbeträge',
      labels: [],
    },
  ],
};

export const STEUERERKLAERUNG_FORMAT: BescheidFormatSchema = {
  id: 'de-einkommensteuererklaerung-elster',
  nameDe: 'Einkommensteuererklärung (ELSTER-Endmuster-Struktur)',
  documentKinds: ['steuererklaerung'],
  disclaimerDe:
    'Muster-/Schema-Referenz für Steuererklärungs-Layouts (Hilfsmittel). Kein offizieller Vordruck, keine Steuerberatung.',
  columns: BESCHEID_COLUMN_MODEL,
  sections: EINKOMMENSTEUERBESCHEID_FORMAT.sections.filter((s) =>
    [
      'header',
      'besteuerungsgrundlagen',
      'einkuenfte_nichtselbstaendig',
      'einkuenfte_vermietung',
      'einkuenfte_kapital',
      'summe_einkuenfte',
      'sonderausgaben',
      'aussergewoehnliche_belastungen',
      'zu_versteuerndes_einkommen',
    ].includes(s.id)
  ),
};

export const BESCHEID_FORMAT_CATALOG: BescheidFormatSchema[] = [
  EINKOMMENSTEUERBESCHEID_FORMAT,
  STEUERERKLAERUNG_FORMAT,
];

/** Flat list of OCR/parser label → field mappings from the Bescheid schema. */
export function listBescheidFieldMappings(
  schema: BescheidFormatSchema = EINKOMMENSTEUERBESCHEID_FORMAT
): Array<{ sectionId: BescheidSectionId; labelDe: string; fieldKey: BescheidFieldKey; match: string }> {
  const out: Array<{
    sectionId: BescheidSectionId;
    labelDe: string;
    fieldKey: BescheidFieldKey;
    match: string;
  }> = [];
  for (const section of schema.sections) {
    for (const label of section.labels) {
      if (!label.fieldKey) continue;
      out.push({
        sectionId: section.id,
        labelDe: label.labelDe,
        fieldKey: label.fieldKey,
        match: label.match,
      });
    }
  }
  return out;
}

/** Detect which schema sections appear in OCR text (presence only). */
export function detectBescheidSections(
  text: string,
  schema: BescheidFormatSchema = EINKOMMENSTEUERBESCHEID_FORMAT
): BescheidSectionId[] {
  const t = text || '';
  const found: BescheidSectionId[] = [];
  for (const section of schema.sections) {
    const hit = section.markers.some((m) =>
      new RegExp(m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(t)
    );
    if (hit) found.push(section.id);
  }
  return found;
}
