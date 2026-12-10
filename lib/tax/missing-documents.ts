/**
 * Provisional missing-document checklist for a tax year (DE-first).
 * Hilfsmittel only — not a complete legal checklist, no ELSTER auto-submit.
 *
 * RUN 2.3: DE-only checklist. CH / unresolved / non-DE → empty report
 * (no silent German requirements). Intentional UI defaults elsewhere are
 * documented in INTENTIONAL_UI_COUNTRY_DEFAULTS_DOC — not used here.
 */

export type MissingDocSeverity = 'recommended' | 'often_needed' | 'optional';

export interface MissingDocRequirement {
  id: string;
  titleDe: string;
  whyDe: string;
  severity: MissingDocSeverity;
  /** Match against category name / taxCategory / filename keywords */
  match: {
    categoryIncludes?: string[];
    taxCategoryIncludes?: string[];
    nameIncludes?: string[];
  };
}

export interface MissingDocMatchInput {
  id: string;
  name: string;
  originalName?: string | null;
  year: number;
  categoryName?: string | null;
  taxCategory?: string | null;
  /** Only confirmed relevant docs count as present for checklist */
  taxRelevantStatus?: string | null;
  isTaxRelevant?: boolean | null;
}

export interface UserProfileForMissingDocs {
  country?: string | null;
  hasEmploymentIncome?: boolean;
  hasSelfEmployment?: boolean;
  hasCapitalIncome?: boolean;
  hasRentalIncome?: boolean;
  isCrossBorder?: boolean;
  numberOfChildren?: number;
  deFilingMode?: string | null;
  partnerHasEmployment?: boolean;
  partnerHasSelfEmployment?: boolean;
  partnerHasCapitalIncome?: boolean;
  partnerHasRentalIncome?: boolean;
  partnerIsCrossBorder?: boolean;
}

export interface MissingDocResultItem extends MissingDocRequirement {
  status: 'missing' | 'present';
  matchedDocumentIds: string[];
}

export interface MissingDocumentsReport {
  year: number;
  country: string;
  provisional: true;
  disclaimerDe: string;
  items: MissingDocResultItem[];
  missingCount: number;
  presentCount: number;
  /** True when Steuerprofil has no income flags set — checklist is soft */
  profileIncomplete?: boolean;
  /** Profile paths that drove relevance (e.g. anstellung, vermietung) */
  activePaths?: string[];
}

function req(
  partial: MissingDocRequirement
): MissingDocRequirement {
  return partial;
}

function profileHasAnyIncomeFlag(profile: UserProfileForMissingDocs): boolean {
  return (
    profile.hasEmploymentIncome === true ||
    profile.hasSelfEmployment === true ||
    profile.hasCapitalIncome === true ||
    profile.hasRentalIncome === true ||
    profile.isCrossBorder === true ||
    (profile.numberOfChildren || 0) > 0 ||
    profile.partnerHasEmployment === true ||
    profile.partnerHasSelfEmployment === true ||
    profile.partnerHasCapitalIncome === true ||
    profile.partnerHasRentalIncome === true ||
    profile.partnerIsCrossBorder === true
  );
}

export function activeProfilePaths(
  profile: UserProfileForMissingDocs
): string[] {
  const paths: string[] = [];
  if (profile.hasEmploymentIncome === true) paths.push('anstellung');
  if (profile.hasSelfEmployment === true) paths.push('selbststaendig');
  if (profile.hasCapitalIncome === true) paths.push('kapital');
  if (profile.hasRentalIncome === true) paths.push('vermietung');
  if (profile.isCrossBorder === true) paths.push('grenzgaenger');
  if ((profile.numberOfChildren || 0) > 0) paths.push('kinder');
  if (profile.deFilingMode === 'zusammen') paths.push('zusammenveranlagung');
  return paths;
}

/**
 * Build DE checklist from Steuerprofil flags.
 * Profile-based: only paths the user actually needs — not every doc mandatory.
 * If no flags set → soft employment hint + “Profil ergänzen”, not a full mandatory list.
 */
export function buildDeMissingRequirements(
  profile: UserProfileForMissingDocs
): MissingDocRequirement[] {
  const items: MissingDocRequirement[] = [];
  const anyFlag = profileHasAnyIncomeFlag(profile);

  // Employment: only when explicitly true, OR soft default when profile empty
  const includeEmployment =
    profile.hasEmploymentIncome === true ||
    (!anyFlag && profile.hasEmploymentIncome !== false);

  if (includeEmployment) {
    items.push(
      req({
        id: 'lohnsteuerbescheinigung',
        titleDe: 'Lohnsteuerbescheinigung / Gehaltsabrechnung',
        whyDe: anyFlag
          ? 'Laut Profil: Einkünfte aus nichtselbstständiger Arbeit — oft Anlage N.'
          : 'Profil noch unvollständig — typischer Arbeitnehmer-Beleg (nur Hinweis, nicht Pflicht).',
        severity: anyFlag ? 'often_needed' : 'optional',
        match: {
          categoryIncludes: [
            'Gehaltsabrechnungen',
            'Lohnabrechnung',
            'Steuerdokumente',
            'Steuerdokument',
          ],
          nameIncludes: [
            'lohnsteuer',
            'gehaltsabrechnung',
            'lohnabrechnung',
            'payslip',
          ],
        },
      })
    );
  }

  if (profile.hasSelfEmployment) {
    items.push(
      req({
        id: 'selbststaendig_belege',
        titleDe: 'Einnahmen-/Ausgabenbelege (Selbständigkeit)',
        whyDe:
          'Laut Profil: selbständige Tätigkeit — Rechnungen/Belege sammeln (Anlage S/G prüfen).',
        severity: 'recommended',
        match: {
          categoryIncludes: ['Rechnungen', 'Belege', 'Rechnung'],
          nameIncludes: ['rechnung', 'einnahme', 'honorar'],
        },
      })
    );
  }

  if (profile.hasCapitalIncome) {
    items.push(
      req({
        id: 'kapital_steuerbescheinigung',
        titleDe: 'Steuerbescheinigung Kapitalerträge',
        whyDe:
          'Laut Profil: Kapitaleinkünfte — Jahressteuerbescheinigung der Bank oft hilfreich.',
        severity: 'often_needed',
        match: {
          // Avoid matching Lohnsteuerbescheinigung via bare „steuerbescheinigung“
          categoryIncludes: ['Kontoauszüge'],
          taxCategoryIncludes: ['kapital'],
          nameIncludes: [
            'kapitalertrag',
            'jahressteuerbescheinigung',
            'jahressteuer',
            'depot',
            'kapitalerträge',
            'kapitalertraege',
          ],
        },
      })
    );
  }

  if (profile.hasRentalIncome) {
    items.push(
      req({
        id: 'vermietung',
        titleDe: 'Mietvertrag / Nebenkosten / Hausgeld',
        whyDe:
          'Laut Profil: Vermietung — Mietvertrag und Abrechnungen oft relevant (Anlage V).',
        severity: 'often_needed',
        match: {
          categoryIncludes: [
            'Mietverträge',
            'Mietvertrag',
            'Nebenkostenabrechnung',
            'Hausgeldabrechnung',
            'Vermietung & Verpachtung',
          ],
          nameIncludes: ['mietvertrag', 'nebenkosten', 'hausgeld', 'miete'],
        },
      })
    );
    items.push(
      req({
        id: 'vermietung_einnahmen',
        titleDe: 'Mieteinnahmen / Kontoauszug Objekt',
        whyDe:
          'Vermieter-Pfad: Einnahmen je Objekt/Jahr clustern (Hilfsmittel, Anlage V).',
        severity: 'recommended',
        match: {
          categoryIncludes: ['Kontoauszüge', 'Vermietung & Verpachtung'],
          taxCategoryIncludes: ['rental', 'vermiet', 'anlage_v'],
          nameIncludes: [
            'mieteinnahm',
            'kaltmiete',
            'objekt',
            'vermietung',
            'anlage-v',
            'anlage_v',
          ],
        },
      })
    );
  }

  if (profile.isCrossBorder) {
    items.push(
      req({
        id: 'ausland',
        titleDe: 'Auslandsbeleg (Lohnausweis / A1 / Quellensteuer)',
        whyDe:
          'Laut Profil: Grenzgänger/Ausland — ausländische Nachweise prüfen (Hilfsmittel).',
        severity: 'often_needed',
        match: {
          categoryIncludes: [
            'Auslandsbelege',
            'Lohnausweis',
            'Quellensteuer-Bescheinigung',
            'A1-Bescheinigung',
            'Grenzgänger-Nachweis',
          ],
          nameIncludes: [
            'lohnausweis',
            'quellensteuer',
            'a1',
            'grenzgänger',
            'grenzgaenger',
            'ansässig',
          ],
        },
      })
    );
  }

  if ((profile.numberOfChildren || 0) > 0) {
    items.push(
      req({
        id: 'kinder',
        titleDe: 'Kindbezogene Nachweise',
        whyDe: `Laut Profil: ${profile.numberOfChildren} Kind(er) — Betreuungs-/Nachweise falls geltend gemacht.`,
        severity: 'optional',
        match: {
          nameIncludes: ['kind', 'kita', 'betreuung', 'kindergeld'],
          categoryIncludes: ['Belege', 'Rechnung', 'Rechnungen'],
        },
      })
    );
  }

  if (profile.deFilingMode === 'zusammen') {
    if (profile.partnerHasEmployment) {
      items.push(
        req({
          id: 'partner_lohn',
          titleDe: 'Partner: Lohnsteuerbescheinigung',
          whyDe: 'Zusammenveranlagung — Partner-Gehalt laut Profil.',
          severity: 'recommended',
          match: {
            categoryIncludes: ['Gehaltsabrechnungen', 'Lohnabrechnung'],
            nameIncludes: ['partner', 'ehepartner', 'lohnsteuer', 'gehalt'],
          },
        })
      );
    }
    if (profile.partnerHasCapitalIncome) {
      items.push(
        req({
          id: 'partner_kapital',
          titleDe: 'Partner: Kapital-Steuerbescheinigung',
          whyDe: 'Zusammenveranlagung — Partner-Kapitaleinkünfte laut Profil.',
          severity: 'optional',
          match: {
            nameIncludes: ['steuerbescheinigung', 'kapital', 'partner'],
          },
        })
      );
    }
    if (profile.partnerHasRentalIncome) {
      items.push(
        req({
          id: 'partner_vermietung',
          titleDe: 'Partner: Vermietungsunterlagen',
          whyDe: 'Zusammenveranlagung — Partner-Vermietung laut Profil.',
          severity: 'optional',
          match: {
            nameIncludes: ['miete', 'nebenkosten', 'partner'],
            categoryIncludes: ['Mietverträge', 'Mietvertrag'],
          },
        })
      );
    }
    if (profile.partnerIsCrossBorder || profile.partnerHasSelfEmployment) {
      items.push(
        req({
          id: 'partner_sonst',
          titleDe: 'Partner: weitere Belege (Ausland/Selbständigkeit)',
          whyDe: 'Zusammenveranlagung — weitere Partner-Einkünfte laut Profil.',
          severity: 'optional',
          match: {
            nameIncludes: ['partner', 'lohnausweis', 'rechnung'],
          },
        })
      );
    }
  }

  // Optional orientation — only when profile has some path (avoid noise on empty profile)
  if (anyFlag) {
    items.push(
      req({
        id: 'versicherung_vorsorge',
        titleDe: 'Versicherungs-/Vorsorgebescheinigungen',
        whyDe:
          'Optional — nur wenn Beiträge geltend gemacht werden (nicht für jeden Pflicht).',
        severity: 'optional',
        match: {
          categoryIncludes: ['Versicherungen', 'Versicherung'],
          nameIncludes: ['versicherung', 'vorsorge', 'beitrags'],
        },
      })
    );
  }

  return items;
}

function documentMatches(
  doc: MissingDocMatchInput,
  requirement: MissingDocRequirement
): boolean {
  const cat = (doc.categoryName || '').toLowerCase();
  const tax = (doc.taxCategory || '').toLowerCase();
  const name = `${doc.name} ${doc.originalName || ''}`.toLowerCase();

  const catHit = requirement.match.categoryIncludes?.some((c) =>
    cat.includes(c.toLowerCase())
  );
  const taxHit = requirement.match.taxCategoryIncludes?.some((t) =>
    tax.includes(t.toLowerCase())
  );
  const nameHit = requirement.match.nameIncludes?.some((n) =>
    name.includes(n.toLowerCase())
  );

  return Boolean(catHit || taxHit || nameHit);
}

export function evaluateMissingDocuments(input: {
  year: number;
  profile: UserProfileForMissingDocs;
  documents: MissingDocMatchInput[];
}): MissingDocumentsReport {
  const raw = (input.profile.country || '').trim().toUpperCase();
  const country = raw || 'UNRESOLVED';
  // DE-only: never invent German checklist items for CH / unresolved / other
  if (country !== 'DE') {
    return {
      year: input.year,
      country,
      provisional: true,
      disclaimerDe:
        'Fehlende-Belege-Checkliste ist DE-spezifisch — für CH/andere Jurisdiktionen keine stillen DE-Hinweise.',
      items: [],
      missingCount: 0,
      presentCount: 0,
      profileIncomplete: !profileHasAnyIncomeFlag(input.profile),
      activePaths: [],
    };
  }
  const incomplete = !profileHasAnyIncomeFlag(input.profile);
  const requirements = buildDeMissingRequirements(input.profile);

  const yearDocs = input.documents.filter((d) => {
    if (d.year !== input.year) return false;
    // Gate: only confirmed relevant docs satisfy checklist items
    if (d.taxRelevantStatus != null) {
      return d.taxRelevantStatus === 'relevant';
    }
    return d.isTaxRelevant === true;
  });

  const items: MissingDocResultItem[] = requirements.map((reqItem) => {
    const matched = yearDocs.filter((d) => documentMatches(d, reqItem));
    return {
      ...reqItem,
      status: matched.length > 0 ? 'present' : 'missing',
      matchedDocumentIds: matched.map((d) => d.id),
    };
  });

  // Count only non-optional for "offen" urgency — optional stays visible but soft
  const actionableMissing = items.filter(
    (i) => i.status === 'missing' && i.severity !== 'optional'
  ).length;

  return {
    year: input.year,
    country,
    provisional: true,
    disclaimerDe: incomplete
      ? 'Steuerprofil unvollständig — Checkliste ist ein weicher Hinweis. Pfade in Einstellungen setzen (Arbeitnehmer / Vermieter). Hilfsmittel, keine Auto-Abgabe.'
      : 'Vorläufige Checkliste (Hilfsmittel) anhand Steuerprofil + vorhandener Dokumente — nur relevante Pfade, keine Steuerberatung, keine Auto-Abgabe.',
    items,
    missingCount: actionableMissing,
    presentCount: items.filter((i) => i.status === 'present').length,
    profileIncomplete: incomplete,
    activePaths: activeProfilePaths(input.profile),
  };
}
