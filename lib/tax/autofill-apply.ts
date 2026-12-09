/**
 * Side-effects for batch autofill: profile refresh, Immobilien, Hausgeld, Calculator.
 * All suggestions — user must verify. No ERiC / no auto-submit.
 */

import { db } from '@/lib/db/client';
import {
  extractPriorElsterProfile,
  PROFILE_REFRESH_NOTICE_DE,
  type PriorElsterProfileExtract,
} from '@/lib/tax/prior-elster-extract';
import { extractPriorElsterAcrossPages } from '@/lib/tax/merge-page-extracts';
import { extractMietvertrag } from '@/lib/tax/mietvertrag-extract';
import { extractHausgeld } from '@/lib/tax/hausgeld-extract';
import {
  buildCalculatorDraftFromBelege,
  type CalculatorAutofillDraft,
} from '@/lib/tax/beleg-to-calculator';
import {
  parseDocumentIdList,
  serializeDocumentIds,
} from '@/lib/tax/elster-preview';
import {
  decryptSensitiveUserFields,
  encryptSensitiveUserFields,
} from '@/lib/security/field-crypto';
import {
  buildVirtualYearBaseline,
  serializeBaseline,
} from '@/lib/tax/virtual-bescheid';
import {
  isUserConfirmedField,
  markPendingReview,
  parseProfileFieldMeta,
  type ProfileFieldMetaMap,
  type ProfileFieldProvenance,
} from '@/lib/tax/field-provenance';

/** @deprecated use ProfileFieldMetaMap — kept for callers */
export type ProfileFieldTrustMeta = ProfileFieldMetaMap;

export {
  parseProfileFieldMeta,
  isUserConfirmedField,
} from '@/lib/tax/field-provenance';

/**
 * Pure merge with trust:
 * - never overwrite source=user
 * - fill empty / default profile values
 * - allow refresh of prior_bescheid / unset fields on explicit apply
 */
export function mergePriorElsterIntoProfile(
  existing: {
    vorname?: string | null;
    nachname?: string | null;
    name?: string | null;
    geburtsdatum?: string | null;
    idNr?: string | null;
    steuernummer?: string | null;
    street?: string | null;
    zip?: string | null;
    city?: string | null;
    steuerklasse?: string | null;
    numberOfChildren?: number | null;
    deFilingMode?: string | null;
    religion?: string | null;
    spouseIncome?: number | null;
    isCrossBorder?: boolean | null;
    hasRentalIncome?: boolean | null;
    hasCapitalIncome?: boolean | null;
    hasEmploymentIncome?: boolean | null;
    partnerVorname?: string | null;
    partnerNachname?: string | null;
    partnerIdNr?: string | null;
    partnerSteuernummer?: string | null;
    partnerSteuerklasse?: string | null;
    partnerReligion?: string | null;
    partnerIsCrossBorder?: boolean | null;
  },
  extracted: ReturnType<typeof extractPriorElsterProfile>,
  opts?: {
    fieldMeta?: ProfileFieldMetaMap | null;
    /** Soft: OCR/AI uncertain — still import, flag zur Prüfung */
    relevanceUnclear?: boolean;
  }
): {
  data: Record<string, unknown>;
  fieldsUpdated: string[];
  fieldMetaPatch: ProfileFieldMetaMap;
  skippedUserConfirmed: string[];
} {
  const data: Record<string, unknown> = {};
  const fieldsUpdated: string[] = [];
  const fieldMetaPatch: ProfileFieldMetaMap = {};
  const skippedUserConfirmed: string[] = [];
  const meta = opts?.fieldMeta || {};
  const empty = (v: unknown) =>
    v == null || (typeof v === 'string' && v.trim() === '');
  const conf = extracted.confidence;
  const relevanceUnclear =
    opts?.relevanceUnclear === true || extracted.confidence < 0.45;

  const mark = (key: string) => {
    fieldMetaPatch[key] = markPendingReview({
      confidence: conf,
      source: 'prior_bescheid',
      relevanceUnclear,
    });
  };

  const setStr = (
    key: string,
    value: string | null | undefined,
    current: string | null | undefined,
    treatDefaultAsEmpty?: string
  ) => {
    if (!value) return;
    if (isUserConfirmedField(meta, key)) {
      skippedUserConfirmed.push(key);
      return;
    }
    // Full takeover of non-confirmed fields (pending_review / unset)
    void current;
    void treatDefaultAsEmpty;
    data[key] = value;
    fieldsUpdated.push(key);
    mark(key);
  };

  const setNum = (
    key: string,
    value: number | null | undefined,
    current: number | null | undefined,
    emptyValue = 0
  ) => {
    if (value == null) return;
    if (isUserConfirmedField(meta, key)) {
      skippedUserConfirmed.push(key);
      return;
    }
    void current;
    void emptyValue;
    data[key] = value;
    fieldsUpdated.push(key);
    mark(key);
  };

  const setBoolTrue = (
    key: string,
    value: boolean | null | undefined,
    current: boolean | null | undefined
  ) => {
    if (!value) return;
    if (isUserConfirmedField(meta, key)) {
      skippedUserConfirmed.push(key);
      return;
    }
    if (!current) {
      data[key] = true;
      fieldsUpdated.push(key);
      mark(key);
    }
  };

  setStr('vorname', extracted.vorname, existing.vorname);
  setStr('nachname', extracted.nachname, existing.nachname);
  setStr('geburtsdatum', extracted.geburtsdatum, existing.geburtsdatum);
  setStr('idNr', extracted.idNr, existing.idNr);
  setStr('steuernummer', extracted.steuernummer, existing.steuernummer);
  setStr('street', extracted.street, existing.street);
  setStr('zip', extracted.zip, existing.zip);
  setStr('city', extracted.city, existing.city);
  setStr('steuerklasse', extracted.steuerklasse, existing.steuerklasse, 'I');
  setStr('deFilingMode', extracted.deFilingMode, existing.deFilingMode, 'einzel');
  // Religion: full takeover unless userConfirmed
  setStr('religion', extracted.religion, existing.religion);

  setNum('numberOfChildren', extracted.numberOfChildren, existing.numberOfChildren, 0);
  setNum('spouseIncome', extracted.spouseIncome, existing.spouseIncome, 0);

  setStr('partnerVorname', extracted.partnerVorname, existing.partnerVorname);
  setStr('partnerNachname', extracted.partnerNachname, existing.partnerNachname);
  setStr('partnerIdNr', extracted.partnerIdNr, existing.partnerIdNr);
  setStr(
    'partnerSteuernummer',
    extracted.partnerSteuernummer,
    existing.partnerSteuernummer
  );
  setStr(
    'partnerSteuerklasse',
    extracted.partnerSteuerklasse,
    existing.partnerSteuerklasse
  );
  if (
    extracted.partnerReligionHint &&
    empty(existing.partnerReligion) &&
    !isUserConfirmedField(meta, 'partnerReligion')
  ) {
    const code = /ev/i.test(extracted.partnerReligionHint)
      ? 'ev'
      : /rk/i.test(extracted.partnerReligionHint)
        ? 'rk'
        : null;
    if (code) {
      data.partnerReligion = code;
      fieldsUpdated.push('partnerReligion');
      mark('partnerReligion');
    }
  }

  setBoolTrue('hasRentalIncome', extracted.hasRentalIncome, existing.hasRentalIncome);
  setBoolTrue('hasCapitalIncome', extracted.hasCapitalIncome, existing.hasCapitalIncome);
  setBoolTrue(
    'hasEmploymentIncome',
    extracted.hasEmploymentIncome,
    existing.hasEmploymentIncome
  );
  setBoolTrue('isCrossBorder', extracted.isCrossBorder, existing.isCrossBorder);
  if (extracted.isCrossBorder && extracted.workCountry) {
    setBoolTrue(
      'partnerIsCrossBorder',
      extracted.isCrossBorder && Boolean(extracted.partnerVorname),
      existing.partnerIsCrossBorder
    );
  }

  const vor = (data.vorname as string | undefined) || extracted.vorname;
  const nach = (data.nachname as string | undefined) || extracted.nachname;
  if (vor || nach) {
    if (isUserConfirmedField(meta, 'name')) {
      skippedUserConfirmed.push('name');
    } else {
      data.name = [vor, nach].filter(Boolean).join(' ');
      if (!fieldsUpdated.includes('name')) fieldsUpdated.push('name');
      mark('name');
    }
  }

  // Amounts are calculator / baseline hints — track for apply path
  if (extracted.employmentIncome != null) fieldsUpdated.push('employmentIncomeHint');
  if (extracted.taxWithheld != null) fieldsUpdated.push('taxWithheldHint');
  if (extracted.vorauszahlungen != null) fieldsUpdated.push('vorauszahlungenHint');
  if (extracted.werbungskosten != null) fieldsUpdated.push('werbungskostenHint');
  if (extracted.sonderausgaben != null) fieldsUpdated.push('sonderausgabenHint');
  if (extracted.aussergewoehnlicheBelastungen != null) {
    fieldsUpdated.push('aussergewoehnlicheBelastungenHint');
  }
  if (extracted.spouseIncome != null) fieldsUpdated.push('spouseIncomeHint');
  if (extracted.isCrossBorder) fieldsUpdated.push('grenzgaengerHint');

  return { data, fieldsUpdated, fieldMetaPatch, skippedUserConfirmed };
}

function isHintOnlyField(key: string): boolean {
  return key.endsWith('Hint') || key === 'grenzgaengerHint';
}

export async function applyPriorElsterProfileRefresh(opts: {
  userId: string;
  fileName: string;
  content?: string | null;
  documentId: string;
  /** Orientation / Grenzgaenger year (usually Bescheidjahr + 1) */
  targetYear?: number;
  /** Per-page OCR text — preferred for multi-page Bescheid */
  pages?: Array<{ page: number; text: string }>;
  /** Soft: OCR unclear but still import as zur Prüfung */
  relevanceUnclear?: boolean;
}): Promise<{
  applied: boolean;
  notice?: string;
  fieldsUpdated: string[];
  skippedUserConfirmed: string[];
  employmentIncomeHint?: number | null;
  taxWithheldHint?: number | null;
  vorauszahlungenHint?: number | null;
  werbungskostenHint?: number | null;
  sonderausgabenHint?: number | null;
  aussergewoehnlicheBelastungenHint?: number | null;
  spouseIncomeHint?: number | null;
  extracted: PriorElsterProfileExtract;
  messageDe: string;
}> {
  const pageList = (opts.pages || []).filter((p) => p.text?.trim());
  const extracted: PriorElsterProfileExtract =
    pageList.length > 0
      ? extractPriorElsterAcrossPages(
          opts.fileName,
          pageList,
          opts.content || undefined
        )
      : extractPriorElsterProfile(opts.fileName, opts.content || undefined);
  if (!extracted.detected || extracted.fieldsUpdated.length === 0) {
    return {
      applied: false,
      fieldsUpdated: [],
      skippedUserConfirmed: [],
      extracted,
      messageDe: extracted.notesDe,
    };
  }

  const userRow = await db.user.findUnique({ where: { id: opts.userId } });
  if (!userRow) {
    return {
      applied: false,
      fieldsUpdated: [],
      skippedUserConfirmed: [],
      extracted,
      messageDe: 'Nutzer nicht gefunden',
    };
  }

  const user = decryptSensitiveUserFields({ ...userRow });
  const existingMeta = parseProfileFieldMeta(
    (userRow as { profileFieldMeta?: string | null }).profileFieldMeta
  );
  const relevanceUnclear =
    opts.relevanceUnclear === true || extracted.confidence < 0.45;
  const merged = mergePriorElsterIntoProfile(user, extracted, {
    fieldMeta: existingMeta,
    relevanceUnclear,
  });

  const baselinePayload = buildVirtualYearBaseline(
    opts.fileName,
    opts.content,
    {
      fallbackYear: new Date().getFullYear() - 1,
      profileOverride: extracted,
    }
  );
  const baseline = serializeBaseline(baselinePayload);
  const sourceYear = baselinePayload.year;
  const targetYear = opts.targetYear ?? sourceYear + 1;

  // Preserve user_confirmed; refresh pending_review / unset from this apply
  const nextMeta: ProfileFieldMetaMap = { ...existingMeta };
  const toPending = (
    key: string,
    confidence: number,
    relevanceUnclear?: boolean
  ): ProfileFieldProvenance =>
    markPendingReview({
      confidence,
      source: 'prior_bescheid',
      relevanceUnclear,
    });
  for (const [k, v] of Object.entries(baselinePayload.fieldMeta)) {
    if (isUserConfirmedField(nextMeta, k)) continue;
    nextMeta[k] = toPending(
      k,
      v.confidence ?? extracted.confidence,
      relevanceUnclear || (v.confidence != null && v.confidence < 0.45)
    );
  }
  for (const [k, v] of Object.entries(merged.fieldMetaPatch)) {
    if (isUserConfirmedField(nextMeta, k)) continue;
    nextMeta[k] = v;
  }

  const substantive = merged.fieldsUpdated.filter((f) => !isHintOnlyField(f));
  const hasAmounts =
    extracted.employmentIncome != null ||
    extracted.taxWithheld != null ||
    extracted.werbungskosten != null ||
    extracted.sonderausgaben != null ||
    extracted.vorauszahlungen != null ||
    extracted.festgesetzteEinkommensteuer != null ||
    extracted.isCrossBorder === true;

  // Always write baseline + meta when Bescheid detected; profile rows when mapped
  if (substantive.length > 0 || hasAmounts || baselinePayload.detected) {
    await db.user.update({
      where: { id: opts.userId },
      data: {
        ...(substantive.length > 0
          ? encryptSensitiveUserFields(merged.data)
          : {}),
        profileRefreshNotice: PROFILE_REFRESH_NOTICE_DE,
        profileRefreshedAt: new Date(),
        profileFieldMeta: JSON.stringify(nextMeta),
      },
    });
  } else {
    return {
      applied: false,
      fieldsUpdated: merged.fieldsUpdated,
      skippedUserConfirmed: merged.skippedUserConfirmed,
      employmentIncomeHint: extracted.employmentIncome,
      taxWithheldHint: extracted.taxWithheld,
      extracted,
      messageDe: extracted.notesDe,
    };
  }

  // Virtueller Bescheid / Jahr-Baseline — REFERENCE only (upsert by user+year)
  if (baselinePayload.detected) {
    await db.virtualYearBaseline.upsert({
      where: {
        userId_year: { userId: opts.userId, year: baseline.year },
      },
      create: {
        userId: opts.userId,
        year: baseline.year,
        sourceDocumentId: opts.documentId,
        linesJson: baseline.linesJson,
        pauschalenJson: baseline.pauschalenJson,
        priorTotalsJson: baseline.priorTotalsJson,
        stammdatenJson: baseline.stammdatenJson,
        confidence: baseline.confidence,
        needsReview: baseline.needsReview,
        noticeDe: baseline.noticeDe,
      },
      update: {
        sourceDocumentId: opts.documentId,
        linesJson: baseline.linesJson,
        pauschalenJson: baseline.pauschalenJson,
        priorTotalsJson: baseline.priorTotalsJson,
        stammdatenJson: baseline.stammdatenJson,
        confidence: baseline.confidence,
        needsReview: true,
        noticeDe: baseline.noticeDe,
      },
    });
  }

  // All recognizable line items → TaxLines (zur Prüfung). Hilfsmittel only.
  const lineHints: Array<{
    kind: 'income' | 'expense' | 'tax_payment';
    category: string;
    amount: number | null | undefined;
    label: string;
  }> = [
    {
      kind: 'income',
      category: 'gehalt',
      amount: extracted.employmentIncome ?? extracted.summeEinkuenfte,
      label: `Bruttoarbeitslohn / Einkünfte — ${opts.fileName}`,
    },
    {
      kind: 'income',
      category: 'sonstige_einnahmen',
      amount: extracted.spouseIncome,
      label: `Einkünfte Ehegatte (Referenz) — ${opts.fileName}`,
    },
    {
      kind: 'expense',
      category: 'werbungskosten',
      amount: extracted.werbungskosten ?? extracted.arbeitnehmerPauschbetrag,
      label: `Werbungskosten / Arbeitnehmer-Pauschbetrag — ${opts.fileName}`,
    },
    {
      kind: 'expense',
      category: 'sonderausgaben',
      amount: extracted.sonderausgaben ?? extracted.sonderausgabenPauschbetrag,
      label: `Sonderausgaben / Pauschbetrag — ${opts.fileName}`,
    },
    {
      kind: 'expense',
      category: 'agb',
      amount: extracted.aussergewoehnlicheBelastungen,
      label: `Außergewöhnliche Belastungen — ${opts.fileName}`,
    },
    {
      kind: 'expense',
      category: 'agb',
      amount: extracted.kinderzuschlag,
      label: `Kinderzuschlag / Entlastung — ${opts.fileName}`,
    },
    {
      kind: 'expense',
      category: 'sonderausgaben',
      amount: extracted.sparerpauschbetrag,
      label: `Sparerpauschbetrag — ${opts.fileName}`,
    },
    {
      kind: 'tax_payment',
      category: 'lohnsteuer',
      amount: extracted.taxWithheld,
      label: `Lohnsteuer (einbehalten) — ${opts.fileName}`,
    },
    {
      kind: 'tax_payment',
      category: 'vorauszahlung',
      amount: extracted.vorauszahlungen,
      label: `Vorauszahlungen — ${opts.fileName}`,
    },
    {
      kind: 'tax_payment',
      category: 'einkommensteuer',
      amount: extracted.festgesetzteEinkommensteuer,
      label: `Festgesetzte Einkommensteuer — ${opts.fileName}`,
    },
    {
      kind: 'tax_payment',
      category: 'kirchensteuer',
      amount: extracted.kirchensteuer,
      label: `Kirchensteuer — ${opts.fileName}`,
    },
    {
      kind: 'tax_payment',
      category: 'soli',
      amount: extracted.solidaritaetszuschlag,
      label: `Solidaritätszuschlag — ${opts.fileName}`,
    },
    {
      kind: 'income',
      category: 'gehalt',
      amount: extracted.foreignEmploymentIncome,
      label: `Ausländischer Arbeitslohn — ${opts.fileName}`,
    },
    {
      kind: 'tax_payment',
      category: 'quellensteuer',
      amount: extracted.foreignWithholdingTax,
      label: `Abzugsteuer Schweiz / Quellensteuer — ${opts.fileName}`,
    },
    {
      kind: 'income',
      category: 'zvE',
      amount: extracted.zuVersteuerndesEinkommen,
      label: `Zu versteuerndes Einkommen — ${opts.fileName}`,
    },
    {
      kind: 'tax_payment',
      category: 'verspaetungszuschlag',
      amount: extracted.verspaetungszuschlag,
      label: `Verspätungszuschlag — ${opts.fileName}`,
    },
    {
      kind: 'tax_payment',
      category: 'nachzahlungszinsen',
      amount: extracted.nachzahlungszinsen,
      label: `Nachzahlungszinsen — ${opts.fileName}`,
    },
    {
      kind: 'tax_payment',
      category: 'nachzahlung',
      amount: extracted.erstattungOderNachzahlung,
      label: `Noch zu zahlen / Nachzahlung — ${opts.fileName}`,
    },
  ];
  for (const h of lineHints) {
    if (h.amount != null && Number.isFinite(h.amount) && Math.abs(h.amount) > 0) {
      await ensureCategoryTaxLine({
        userId: opts.userId,
        year: targetYear,
        documentId: opts.documentId,
        kind: h.kind,
        category: h.category,
        label: h.label.slice(0, 200),
        amount: Math.abs(h.amount),
        relevanceUnclear,
      });
    }
  }

  // Grenzgaenger year data when Bescheid shows CH/DBA/GG markers
  if (extracted.isCrossBorder) {
    const existingGg = await db.grenzgaengerYearEntry.findUnique({
      where: {
        userId_year: { userId: opts.userId, year: targetYear },
      },
    });
    const ggMetaOk =
      !existingGg ||
      existingGg.needsReview !== false ||
      !isUserConfirmedField(existingMeta, 'grenzgaengerYearEntry');
    if (ggMetaOk) {
      const docIds = existingGg
        ? Array.from(
            new Set([
              ...parseDocumentIdList(existingGg.documentIds),
              opts.documentId,
            ])
          )
        : [opts.documentId];
      const foreignIncome =
        extracted.foreignEmploymentIncome ??
        existingGg?.foreignEmploymentIncome ??
        0;
      const foreignTax =
        extracted.foreignWithholdingTax ??
        existingGg?.foreignWithholdingTax ??
        0;
      await db.grenzgaengerYearEntry.upsert({
        where: {
          userId_year: { userId: opts.userId, year: targetYear },
        },
        create: {
          userId: opts.userId,
          year: targetYear,
          enabled: true,
          workCountry: extracted.workCountry || 'CH',
          residenceCountry: 'DE',
          foreignEmploymentIncome: foreignIncome,
          foreignWithholdingTax: foreignTax,
          dbaMethodHint: extracted.dbaMethodHint || 'unbekannt',
          notes: `Aus Bescheid ${sourceYear} übernommen — bitte prüfen und jederzeit editieren.`,
          documentIds: serializeDocumentIds(docIds),
          needsReview: true,
        },
        update: {
          enabled: true,
          workCountry: extracted.workCountry || existingGg?.workCountry || 'CH',
          foreignEmploymentIncome:
            extracted.foreignEmploymentIncome ??
            existingGg?.foreignEmploymentIncome ??
            0,
          foreignWithholdingTax:
            extracted.foreignWithholdingTax ??
            existingGg?.foreignWithholdingTax ??
            0,
          dbaMethodHint:
            extracted.dbaMethodHint ||
            existingGg?.dbaMethodHint ||
            'unbekannt',
          notes: `Aus Bescheid ${sourceYear} übernommen — bitte prüfen und jederzeit editieren.`,
          documentIds: serializeDocumentIds(docIds),
          needsReview: true,
        },
      });
    }
  }

  const skippedNote =
    merged.skippedUserConfirmed.length > 0
      ? ` Manuell geänderte Felder behalten: ${merged.skippedUserConfirmed.join(', ')}.`
      : '';

  return {
    applied: true,
    notice: PROFILE_REFRESH_NOTICE_DE,
    fieldsUpdated: merged.fieldsUpdated,
    skippedUserConfirmed: merged.skippedUserConfirmed,
    employmentIncomeHint: extracted.employmentIncome,
    taxWithheldHint: extracted.taxWithheld,
    vorauszahlungenHint: extracted.vorauszahlungen,
    werbungskostenHint:
      extracted.werbungskosten ?? extracted.arbeitnehmerPauschbetrag,
    sonderausgabenHint:
      extracted.sonderausgaben ?? extracted.sonderausgabenPauschbetrag,
    aussergewoehnlicheBelastungenHint: extracted.aussergewoehnlicheBelastungen,
    spouseIncomeHint: extracted.spouseIncome,
    extracted,
    messageDe: `${extracted.notesDe}${skippedNote}`,
  };
}

export async function applyMietvertragProperty(opts: {
  userId: string;
  year: number;
  documentId: string;
  fileName: string;
  content?: string | null;
}): Promise<{
  applied: boolean;
  propertyId?: string;
  roleHint?: string;
  messageDe: string;
}> {
  const extracted = extractMietvertrag(opts.fileName, opts.content || undefined);
  if (!extracted.detected) {
    return { applied: false, messageDe: extracted.notesDe };
  }
  if (!extracted.shouldUpsertProperty || !extracted.address) {
    return {
      applied: false,
      roleHint: extracted.roleHint,
      messageDe: extracted.notesDe,
    };
  }

  const existing = await db.property.findMany({
    where: { userId: opts.userId },
    orderBy: { updatedAt: 'desc' },
  });

  const addrNorm = extracted.address.toLowerCase().replace(/\s+/g, ' ').trim();
  let match = existing.find((p) => {
    const ids = parseDocumentIdList(p.documentIds);
    return ids.includes(opts.documentId);
  });
  if (!match) {
    match = existing.find(
      (p) => p.address.toLowerCase().replace(/\s+/g, ' ').trim() === addrNorm
    );
  }

  const docIds = match
    ? Array.from(new Set([...parseDocumentIdList(match.documentIds), opts.documentId]))
    : [opts.documentId];

  const payload = {
    label: extracted.label || match?.label || null,
    address: extracted.address,
    monthlyRent: extracted.monthlyRent ?? match?.monthlyRent ?? null,
    contractStart: extracted.contractStart ?? match?.contractStart ?? null,
    contractEnd: extracted.contractEnd ?? match?.contractEnd ?? null,
    landlordName: extracted.landlordName ?? match?.landlordName ?? null,
    tenantName: extracted.tenantName ?? match?.tenantName ?? null,
    roleHint: extracted.roleHint,
    needsReview: true,
    sourceHint: 'mietvertrag',
    notes:
      `${extracted.notesDe} Quelle: ${opts.fileName}`.slice(0, 4000) || null,
    documentIds: serializeDocumentIds(docIds),
  };

  let propertyId: string;
  if (match) {
    const updated = await db.property.update({
      where: { id: match.id },
      data: payload,
    });
    propertyId = updated.id;
  } else {
    const created = await db.property.create({
      data: { userId: opts.userId, ...payload },
    });
    propertyId = created.id;
  }

  if (extracted.roleHint === 'vermieter' || extracted.monthlyRent) {
    await db.user.update({
      where: { id: opts.userId },
      data: { hasRentalIncome: true },
    });

    if (extracted.monthlyRent && extracted.monthlyRent > 0) {
      const annual = Math.round(extracted.monthlyRent * 12 * 100) / 100;
      const rentals = await db.rentalYearEntry.findMany({
        where: { userId: opts.userId, year: opts.year, propertyId },
      });
      if (rentals.length === 0) {
        await db.rentalYearEntry.create({
          data: {
            userId: opts.userId,
            propertyId,
            year: opts.year,
            objectLabel: extracted.label || extracted.address.slice(0, 80),
            grossRent: annual,
            operatingCosts: 0,
            werbungskosten: 0,
            notes: `KI-Vorschlag aus Mietvertrag (${extracted.monthlyRent} €/Monat × 12) — bitte prüfen.`,
            documentIds: serializeDocumentIds([opts.documentId]),
            needsReview: true,
          },
        });
      } else {
        const r = rentals[0];
        const ids = parseDocumentIdList(r.documentIds);
        if (!ids.includes(opts.documentId)) ids.push(opts.documentId);
        await db.rentalYearEntry.update({
          where: { id: r.id },
          data: {
            grossRent: Math.max(r.grossRent, annual),
            documentIds: serializeDocumentIds(ids),
            needsReview: true,
          },
        });
      }
    }
  }

  return {
    applied: true,
    propertyId,
    roleHint: extracted.roleHint,
    messageDe: extracted.notesDe,
  };
}

export async function applyHausgeldToRental(opts: {
  userId: string;
  year: number;
  documentId: string;
  fileName: string;
  content?: string | null;
}): Promise<{
  applied: boolean;
  nebenkostenId?: string;
  rentalId?: string;
  messageDe: string;
}> {
  const extracted = extractHausgeld(
    opts.fileName,
    opts.content || undefined,
    opts.year
  );
  if (!extracted.detected || !extracted.shouldApplyToRental) {
    return { applied: false, messageDe: extracted.notesDe };
  }

  const year = extracted.year || opts.year;
  const umlage = extracted.umlagefaehigAmount ?? 0;
  const income = extracted.incomeAmount ?? 0;
  const settlement =
    extracted.settlementAmount ??
    (umlage > 0 ? umlage : income > 0 ? income : 0);

  const existingNk = await db.nebenkostenAbrechnung.findMany({
    where: { userId: opts.userId, year },
  });
  let nk = existingNk.find((n) =>
    parseDocumentIdList(n.documentIds).includes(opts.documentId)
  );

  const nkData = {
    year,
    settlementAmount: settlement || umlage || income || 0,
    isNachzahlung: extracted.isNachzahlung ?? true,
    objectLabel: extracted.objectLabel || 'Hausgeld / Nebenkosten',
    notes: extracted.notesDe,
    umlagefaehigAmount: extracted.umlagefaehigAmount ?? null,
    incomeAmount: extracted.incomeAmount ?? null,
    sourceKind: extracted.isHausgeld ? 'hausgeld' : 'nebenkosten',
    needsReview: true,
    documentIds: serializeDocumentIds(
      nk
        ? Array.from(
            new Set([...parseDocumentIdList(nk.documentIds), opts.documentId])
          )
        : [opts.documentId]
    ),
  };

  if (nk) {
    nk = await db.nebenkostenAbrechnung.update({
      where: { id: nk.id },
      data: nkData,
    });
  } else {
    nk = await db.nebenkostenAbrechnung.create({
      data: { userId: opts.userId, ...nkData },
    });
  }

  // Map to V&V rental: umlage → operatingCosts; income → grossRent add
  const rentals = await db.rentalYearEntry.findMany({
    where: { userId: opts.userId, year },
    orderBy: { updatedAt: 'desc' },
  });
  let rental = rentals[0];
  const opAdd = umlage > 0 ? umlage : extracted.isNachzahlung ? settlement : 0;
  const incomeAdd = income > 0 ? income : !extracted.isNachzahlung ? settlement : 0;

  if (!rental && (opAdd > 0 || incomeAdd > 0)) {
    rental = await db.rentalYearEntry.create({
      data: {
        userId: opts.userId,
        year,
        objectLabel: extracted.objectLabel || 'V&V aus Hausgeld',
        grossRent: incomeAdd,
        operatingCosts: opAdd,
        werbungskosten: 0,
        notes: extracted.notesDe,
        documentIds: serializeDocumentIds([opts.documentId]),
        needsReview: true,
      },
    });
  } else if (rental) {
    const ids = parseDocumentIdList(rental.documentIds);
    if (!ids.includes(opts.documentId)) ids.push(opts.documentId);
    rental = await db.rentalYearEntry.update({
      where: { id: rental.id },
      data: {
        operatingCosts: Math.max(rental.operatingCosts, opAdd),
        grossRent: Math.max(rental.grossRent, incomeAdd),
        documentIds: serializeDocumentIds(ids),
        needsReview: true,
        notes: extracted.notesDe,
      },
    });
  }

  await db.user.update({
    where: { id: opts.userId },
    data: { hasRentalIncome: true },
  });

  // Structured tax lines for review trail
  if (opAdd > 0) {
    await ensureCategoryTaxLine({
      userId: opts.userId,
      year,
      documentId: opts.documentId,
      kind: 'expense',
      category: 'werbungskosten',
      label: `Umlagefähige Kosten — ${opts.fileName}`.slice(0, 200),
      amount: opAdd,
    });
  }
  if (incomeAdd > 0) {
    await ensureCategoryTaxLine({
      userId: opts.userId,
      year,
      documentId: opts.documentId,
      kind: 'income',
      category: 'sonstige_einnahmen',
      label: `Einnahmen Hausgeld/NK — ${opts.fileName}`.slice(0, 200),
      amount: incomeAdd,
    });
  }

  return {
    applied: true,
    nebenkostenId: nk.id,
    rentalId: rental?.id,
    messageDe: extracted.notesDe,
  };
}

async function ensureCategoryTaxLine(opts: {
  userId: string;
  year: number;
  documentId: string;
  kind: 'income' | 'expense' | 'tax_payment';
  category: string;
  label: string;
  amount: number;
  relevanceUnclear?: boolean;
}) {
  const existing = await db.taxLineEntry.findMany({
    where: { userId: opts.userId, year: opts.year },
  });
  for (const line of existing) {
    if (
      parseDocumentIdList(line.documentIds).includes(opts.documentId) &&
      line.category === opts.category &&
      line.kind === opts.kind
    ) {
      // Refresh amount / review flag for same doc+category (full takeover of ungeprüft)
      if (line.needsReview !== false) {
        await db.taxLineEntry.update({
          where: { id: line.id },
          data: {
            amount: opts.amount,
            label: opts.label,
            needsReview: true,
            notes: opts.relevanceUnclear
              ? 'Unklar erkannt — trotzdem importiert (zur Prüfung). Hilfsmittel, keine Steuerberatung.'
              : 'Zur Prüfung — aus Bescheid/Beleg übernommen. Hilfsmittel, keine Auto-Abgabe.',
          },
        });
      }
      return;
    }
  }
  await db.taxLineEntry.create({
    data: {
      userId: opts.userId,
      year: opts.year,
      kind: opts.kind,
      category: opts.category,
      label: opts.label,
      amount: opts.amount,
      notes: opts.relevanceUnclear
        ? 'Unklar erkannt — trotzdem importiert (zur Prüfung). Hilfsmittel, keine Steuerberatung.'
        : 'Zur Prüfung — aus Bescheid/Beleg übernommen. Hilfsmittel, keine Auto-Abgabe.',
      documentIds: serializeDocumentIds([opts.documentId]),
      needsReview: true,
    },
  });
}

export async function applyCalculatorFromBelege(opts: {
  userId: string;
  year: number;
  employmentIncomeHint?: number | null;
  taxWithheldHint?: number | null;
  bescheidHints?: import('@/lib/tax/beleg-to-calculator').BescheidCalculatorHints | null;
  persist?: boolean;
}): Promise<CalculatorAutofillDraft> {
  const user = await db.user.findUnique({
    where: { id: opts.userId },
    select: {
      country: true,
      steuerklasse: true,
      deFilingMode: true,
      spouseIncome: true,
      numberOfChildren: true,
      hasRentalIncome: true,
      isCrossBorder: true,
      calculatorDraft: true,
    },
  });

  const [taxLines, rentals, gg] = await Promise.all([
    db.taxLineEntry.findMany({
      where: { userId: opts.userId, year: opts.year },
    }),
    db.rentalYearEntry.findMany({
      where: { userId: opts.userId, year: opts.year },
    }),
    db.grenzgaengerYearEntry.findUnique({
      where: { userId_year: { userId: opts.userId, year: opts.year } },
    }),
  ]);

  const draft = buildCalculatorDraftFromBelege({
    profile: {
      country: user?.country || 'DE',
      steuerklasse: user?.steuerklasse,
      deFilingMode: user?.deFilingMode,
      spouseIncome: user?.spouseIncome,
      numberOfChildren: user?.numberOfChildren,
      hasRentalIncome: user?.hasRentalIncome,
      isCrossBorder: user?.isCrossBorder || Boolean(gg?.enabled),
      workCountry: gg?.workCountry,
    },
    taxLines: taxLines.map((l) => ({
      kind: l.kind,
      category: l.category,
      amount: l.amount,
      needsReview: l.needsReview,
    })),
    rentals: rentals.map((r) => ({
      grossRent: r.grossRent,
      operatingCosts: r.operatingCosts,
      werbungskosten: r.werbungskosten,
    })),
    employmentIncomeHint: opts.employmentIncomeHint,
    taxWithheldHint: opts.taxWithheldHint,
    bescheidHints: opts.bescheidHints,
  });

  if (opts.persist !== false) {
    const persistBody = {
      income: draft.income,
      taxWithheld: draft.taxWithheld,
      steuerklasse: draft.steuerklasse,
      deFilingMode: draft.deFilingMode,
      spouseIncome: draft.spouseIncome,
      deductions: draft.deductions,
      rental: draft.rental,
      crossBorder: draft.crossBorder,
      vorauszahlungen: draft.vorauszahlungen,
      showVorauszahlungen: draft.showVorauszahlungen,
      autofillMeta: {
        year: opts.year,
        disclaimerDe: draft.disclaimerDe,
        sourceSummaryDe: draft.sourceSummaryDe,
        confidenceLabel: draft.confidenceLabel,
        needsReview: true,
        at: new Date().toISOString(),
      },
    };
    await db.user.update({
      where: { id: opts.userId },
      data: { calculatorDraft: JSON.stringify(persistBody) },
    });
  }

  return draft;
}
