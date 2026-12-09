/**
 * Virtueller Bescheid / Jahr-Baseline — REFERENCE only.
 * Unverbindliche Schätzung aus Vorjahr-Bescheid / prior ELSTER.
 * KEINE Steuerberatung, KEIN offizieller Bescheid, KEIN ELSTER-Auto-Submit.
 */

import { extractLabeledAmount } from '@/lib/tax/extract-euro';
import {
  extractPriorElsterProfile,
  inferBescheidSourceYear,
  PROFILE_REFRESH_NOTICE_DE,
  type PriorElsterProfileExtract,
} from '@/lib/tax/prior-elster-extract';

export const VIRTUAL_BESCHEID_NOTICE_DE =
  'Virtuelle Vorschau (unverbindlich) — Referenz aus Vorjahr, bitte prüfen. Kein offizieller Bescheid.';

export interface VirtualBescheidLine {
  key: string;
  labelDe: string;
  amount: number | null;
  confidence: number;
  needsReview: boolean;
}

export interface VirtualBescheidPauschalen {
  arbeitnehmerPauschbetrag?: number | null;
  sonderausgabenPauschbetrag?: number | null;
  sparerpauschbetrag?: number | null;
  notesDe?: string;
}

export interface VirtualBescheidPriorTotals {
  festgesetzteSteuer?: number | null;
  erstattungOderNachzahlung?: number | null;
  bruttoArbeitslohn?: number | null;
  summeEinkuenfte?: number | null;
  lohnsteuer?: number | null;
  kirchensteuer?: number | null;
  solidaritaetszuschlag?: number | null;
  vorauszahlungen?: number | null;
  werbungskosten?: number | null;
  sonderausgaben?: number | null;
  aussergewoehnlicheBelastungen?: number | null;
  kinderfreibetrag?: number | null;
  kinderzuschlag?: number | null;
  spouseIncome?: number | null;
  foreignEmploymentIncome?: number | null;
  foreignWithholdingTax?: number | null;
  zuVersteuerndesEinkommen?: number | null;
  verspaetungszuschlag?: number | null;
  nachzahlungszinsen?: number | null;
}

export interface ProfileFieldMetaEntry {
  confidence: number;
  needsReview: boolean;
  source: 'prior_bescheid' | 'user' | 'ai';
  /** 3-state provenance — default pending_review after Bescheid import */
  status?: 'extracted' | 'pending_review' | 'user_confirmed';
}

export interface VirtualYearBaselinePayload {
  year: number;
  detected: boolean;
  confidence: number;
  needsReview: boolean;
  noticeDe: string;
  lines: VirtualBescheidLine[];
  pauschalen: VirtualBescheidPauschalen;
  priorTotals: VirtualBescheidPriorTotals;
  stammdaten: Record<string, unknown>;
  fieldMeta: Record<string, ProfileFieldMetaEntry>;
  profileExtract: PriorElsterProfileExtract;
}

function line(
  key: string,
  labelDe: string,
  amount: number | null,
  confidence: number
): VirtualBescheidLine {
  return {
    key,
    labelDe,
    amount,
    confidence,
    needsReview: amount == null || confidence < 0.7,
  };
}

/**
 * Build unofficial year baseline from prior ELSTER / Steuerbescheid text.
 * Baseline year = Bescheid/Veranlagungsjahr (cockpit for Y uses baseline Y-1).
 */
export function buildVirtualYearBaseline(
  fileName: string,
  content?: string | null,
  opts?: {
    fallbackYear?: number;
    /** Pre-merged extract (e.g. page-wise merge) — skips single-pass heuristic */
    profileOverride?: PriorElsterProfileExtract;
  }
): VirtualYearBaselinePayload {
  const text = content || '';
  const profileExtract =
    opts?.profileOverride ?? extractPriorElsterProfile(fileName, text);
  const year =
    profileExtract.sourceYear ??
    inferBescheidSourceYear(fileName, text) ??
    opts?.fallbackYear ??
    new Date().getFullYear() - 1;

  if (!profileExtract.detected) {
    return {
      year,
      detected: false,
      confidence: 0,
      needsReview: true,
      noticeDe: 'Kein Vorjahr-Bescheid / ELSTER erkannt.',
      lines: [],
      pauschalen: {},
      priorTotals: {},
      stammdaten: {},
      fieldMeta: {},
      profileExtract,
    };
  }

  const brutto =
    profileExtract.employmentIncome ??
    extractLabeledAmount(text, /Bruttoarbeitslohn/) ??
    null;
  const summeEinkuenfte =
    profileExtract.summeEinkuenfte ??
    extractLabeledAmount(
      text,
      /Summe\s+der\s+Einkünfte|Gesamtbetrag\s+der\s+Einkünfte/
    ) ??
    null;
  const lohnsteuer =
    profileExtract.taxWithheld ??
    extractLabeledAmount(text, /Lohnsteuer|einbehaltene\s+Lohnsteuer/) ??
    null;
  const festgesetzt =
    profileExtract.festgesetzteEinkommensteuer ??
    extractLabeledAmount(
      text,
      /festgesetzte\s+Einkommensteuer|Einkommensteuer\s+festgesetzt|festgesetzte\s+Steuer/
    ) ??
    null;
  const kirchensteuer = profileExtract.kirchensteuer ?? null;
  const soli = profileExtract.solidaritaetszuschlag ?? null;
  const vorauszahlungen = profileExtract.vorauszahlungen ?? null;
  const werbungskosten =
    profileExtract.werbungskosten ??
    profileExtract.arbeitnehmerPauschbetrag ??
    extractLabeledAmount(text, /Werbungskosten|Arbeitnehmer-Pauschbetrag/) ??
    null;
  const sonderausgaben =
    profileExtract.sonderausgaben ??
    profileExtract.sonderausgabenPauschbetrag ??
    extractLabeledAmount(text, /Sonderausgaben/) ??
    null;
  const agb =
    profileExtract.aussergewoehnlicheBelastungen ??
    extractLabeledAmount(
      text,
      /au[sß]ergew[oö]hnliche\s+Belastungen|außergewöhnliche\s+Belastungen/
    ) ??
    null;
  const kinderfreibetrag = profileExtract.kinderfreibetrag ?? null;
  const kinderzuschlag = profileExtract.kinderzuschlag ?? null;
  const spouseIncome = profileExtract.spouseIncome ?? null;
  const foreignEmploymentIncome =
    profileExtract.foreignEmploymentIncome ?? null;
  const foreignWithholdingTax = profileExtract.foreignWithholdingTax ?? null;
  const erstattungOderNachzahlung =
    profileExtract.erstattungOderNachzahlung ??
    extractLabeledAmount(
      text,
      /noch\s+zu\s+zahlen|mithin\s+sind\s+zu\s+wenig\s+entrichtet/
    ) ??
    extractLabeledAmount(
      text,
      /Nachzahlung|Abschlusszahlung|verbleibende\s+Steuer|Erstattung|Steuererstattung|Guthaben/
    ) ??
    null;
  const zuVersteuerndesEinkommen =
    profileExtract.zuVersteuerndesEinkommen ??
    extractLabeledAmount(
      text,
      /zu\s+versteuerndes\s+Einkommen|maßgebender\s+Betrag/
    ) ??
    null;
  const verspaetungszuschlag = profileExtract.verspaetungszuschlag ?? null;
  const nachzahlungszinsen = profileExtract.nachzahlungszinsen ?? null;

  const lines: VirtualBescheidLine[] = [
    line('brutto_arbeitslohn', 'Bruttoarbeitslohn (Referenz)', brutto, brutto != null ? 0.7 : 0.3),
    line(
      'summe_einkuenfte',
      'Summe der Einkünfte (Referenz)',
      summeEinkuenfte,
      summeEinkuenfte != null ? 0.7 : 0.3
    ),
    line('spouse_income', 'Einkünfte Ehegatte (Referenz)', spouseIncome, spouseIncome != null ? 0.55 : 0.25),
    line('lohnsteuer', 'Lohnsteuer einbehalten (Referenz)', lohnsteuer, lohnsteuer != null ? 0.7 : 0.3),
    line(
      'kirchensteuer',
      'Kirchensteuer (Referenz)',
      kirchensteuer,
      kirchensteuer != null ? 0.6 : 0.25
    ),
    line('soli', 'Solidaritätszuschlag (Referenz)', soli, soli != null ? 0.6 : 0.25),
    line(
      'vorauszahlungen',
      'Vorauszahlungen (Referenz)',
      vorauszahlungen,
      vorauszahlungen != null ? 0.6 : 0.25
    ),
    line('werbungskosten', 'Werbungskosten / Pauschale (Referenz)', werbungskosten, werbungskosten != null ? 0.55 : 0.25),
    line('sonderausgaben', 'Sonderausgaben (Referenz)', sonderausgaben, sonderausgaben != null ? 0.5 : 0.25),
    line('agb', 'Außergewöhnliche Belastungen (Referenz)', agb, agb != null ? 0.5 : 0.25),
    line('kinderfreibetrag', 'Kinderfreibetrag (Referenz)', kinderfreibetrag, kinderfreibetrag != null ? 0.5 : 0.25),
    line('kinderzuschlag', 'Kinderzuschlag (Referenz)', kinderzuschlag, kinderzuschlag != null ? 0.5 : 0.25),
    line(
      'festgesetzte_steuer',
      'Festgesetzte Einkommensteuer (Referenz)',
      festgesetzt,
      festgesetzt != null ? 0.65 : 0.3
    ),
    line(
      'erstattung_nachzahlung',
      'Noch zu zahlen / Nachzahlung (Referenz)',
      erstattungOderNachzahlung,
      erstattungOderNachzahlung != null ? 0.55 : 0.25
    ),
    line(
      'zu_versteuerndes_einkommen',
      'Zu versteuerndes Einkommen (Referenz)',
      zuVersteuerndesEinkommen,
      zuVersteuerndesEinkommen != null ? 0.6 : 0.25
    ),
    line(
      'verspaetungszuschlag',
      'Verspätungszuschlag (Referenz)',
      verspaetungszuschlag,
      verspaetungszuschlag != null ? 0.55 : 0.25
    ),
    line(
      'nachzahlungszinsen',
      'Nachzahlungszinsen (Referenz)',
      nachzahlungszinsen,
      nachzahlungszinsen != null ? 0.55 : 0.25
    ),
    line(
      'foreign_employment',
      'Ausländischer Arbeitslohn (Referenz)',
      foreignEmploymentIncome,
      foreignEmploymentIncome != null ? 0.5 : 0.25
    ),
    line(
      'foreign_withholding',
      'Abzugsteuer Schweiz / Quellensteuer (Referenz)',
      foreignWithholdingTax,
      foreignWithholdingTax != null ? 0.5 : 0.25
    ),
  ];

  const pauschalen: VirtualBescheidPauschalen = {
    arbeitnehmerPauschbetrag:
      profileExtract.arbeitnehmerPauschbetrag ?? werbungskosten,
    sonderausgabenPauschbetrag:
      profileExtract.sonderausgabenPauschbetrag ?? sonderausgaben,
    sparerpauschbetrag: profileExtract.sparerpauschbetrag ?? null,
    notesDe:
      'Pauschalen nur als Prüf-Referenz aus Vorjahr — aktuelle Werte können abweichen.',
  };

  const priorTotals: VirtualBescheidPriorTotals = {
    festgesetzteSteuer: festgesetzt,
    erstattungOderNachzahlung,
    bruttoArbeitslohn: brutto,
    summeEinkuenfte,
    lohnsteuer,
    kirchensteuer,
    solidaritaetszuschlag: soli,
    vorauszahlungen,
    werbungskosten,
    sonderausgaben,
    aussergewoehnlicheBelastungen: agb,
    kinderfreibetrag,
    kinderzuschlag,
    spouseIncome,
    foreignEmploymentIncome,
    foreignWithholdingTax,
    zuVersteuerndesEinkommen,
    verspaetungszuschlag,
    nachzahlungszinsen,
  };

  const stammdaten: Record<string, unknown> = {};
  const fieldMeta: Record<string, ProfileFieldMetaEntry> = {};
  const conf = profileExtract.confidence;
  const addField = (key: string, value: unknown) => {
    if (value == null || value === '') return;
    stammdaten[key] = value;
    fieldMeta[key] = {
      confidence: conf,
      needsReview: true,
      source: 'prior_bescheid',
      status: 'pending_review',
    };
  };
  addField('vorname', profileExtract.vorname);
  addField('nachname', profileExtract.nachname);
  addField('geburtsdatum', profileExtract.geburtsdatum);
  addField('idNr', profileExtract.idNr);
  addField('steuernummer', profileExtract.steuernummer);
  addField('finanzamt', profileExtract.finanzamt);
  addField('street', profileExtract.street);
  addField('zip', profileExtract.zip);
  addField('city', profileExtract.city);
  addField('steuerklasse', profileExtract.steuerklasse);
  addField('numberOfChildren', profileExtract.numberOfChildren);
  addField('deFilingMode', profileExtract.deFilingMode);
  addField('religion', profileExtract.religion);
  addField('partnerVorname', profileExtract.partnerVorname);
  addField('partnerNachname', profileExtract.partnerNachname);
  addField('partnerIdNr', profileExtract.partnerIdNr);
  addField('partnerSteuernummer', profileExtract.partnerSteuernummer);
  addField('partnerSteuerklasse', profileExtract.partnerSteuerklasse);
  addField('spouseIncome', profileExtract.spouseIncome);
  addField('isCrossBorder', profileExtract.isCrossBorder);
  addField('workCountry', profileExtract.workCountry);
  addField('dbaMethodHint', profileExtract.dbaMethodHint);

  const hitLines = lines.filter((l) => l.amount != null).length;
  const confidence = Math.min(
    0.9,
    0.3 + profileExtract.fieldsUpdated.length * 0.06 + hitLines * 0.05
  );

  return {
    year,
    detected: true,
    confidence,
    needsReview: true,
    noticeDe: `${VIRTUAL_BESCHEID_NOTICE_DE} ${PROFILE_REFRESH_NOTICE_DE}`,
    lines,
    pauschalen,
    priorTotals,
    stammdaten,
    fieldMeta,
    profileExtract,
  };
}

export function serializeBaseline(payload: VirtualYearBaselinePayload): {
  linesJson: string;
  pauschalenJson: string;
  priorTotalsJson: string;
  stammdatenJson: string;
  confidence: number;
  needsReview: boolean;
  noticeDe: string;
  year: number;
} {
  return {
    year: payload.year,
    linesJson: JSON.stringify(payload.lines),
    pauschalenJson: JSON.stringify(payload.pauschalen),
    priorTotalsJson: JSON.stringify(payload.priorTotals),
    stammdatenJson: JSON.stringify({
      fields: payload.stammdaten,
      fieldMeta: payload.fieldMeta,
    }),
    confidence: payload.confidence,
    needsReview: payload.needsReview,
    noticeDe: payload.noticeDe,
  };
}
