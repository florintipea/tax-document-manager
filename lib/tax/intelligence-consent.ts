/**
 * Granular consent for optional Tax Intelligence (Hilfsmittel).
 * Document Intelligence remains the core product without these flags.
 * Stored in profileFieldMeta under __consent (no schema migration).
 */

export const INTELLIGENCE_CONSENT_META_KEY = '__consent';

/** Purpose keys with independent grant + timestamp */
export const TAX_INTELLIGENCE_PURPOSE_KEYS = [
  'tax_intelligence',
  'personalized_hints',
  'optimizer',
  'learning_center',
  'scenario_simulator',
  'product_improvement',
  'profiling',
] as const;

export type TaxIntelligencePurposeKey =
  (typeof TAX_INTELLIGENCE_PURPOSE_KEYS)[number];

export type PurposeConsentRecord = {
  granted: boolean;
  updatedAt: string | null;
};

export type TaxIntelligenceConsent = {
  purposes: Record<TaxIntelligencePurposeKey, PurposeConsentRecord>;
  /** Legacy mirrors for older UI / API clients */
  personalizedHints: boolean;
  productImprovement: boolean;
  updatedAt?: string;
};

/** @deprecated use TaxIntelligenceConsent */
export type PersonalTaxIntelligenceConsent = TaxIntelligenceConsent;

export const INTELLIGENCE_CONSENT_NOTICE_DE =
  'Optional: Tax Intelligence (Profil-Hinweise, Optimierer, Lernzentrum, Simulator). Hilfsmittel, keine Steuerberatung (StBerG), keine Garantie auf Ersparnis, kein Auto-ELSTER. Granulare Zwecke, jederzeit widerrufbar. Ungeprüfte Felder bleiben lokal.';

export const PURPOSE_LABELS_DE: Record<TaxIntelligencePurposeKey, string> = {
  tax_intelligence:
    'Tax Intelligence insgesamt freischalten (öffnet den Bereich „Meine Tax Intelligence“)',
  personalized_hints:
    'Personalisierte Orientierungshinweise aus meinen Belegen/Profil',
  optimizer: 'Regelbasierter Optimierer (Katalog + Cockpit-Tipps)',
  learning_center: 'Lernzentrum (kurze Erläuterungen zu WK, Belegen, Annahmen)',
  scenario_simulator:
    'Szenario-Simulator (illustrative What-if-Schätzungen)',
  product_improvement:
    'Anonymisierte Signale zur Produktverbesserung erlauben',
  profiling:
    'Profilbasierte Orientierung (Transparenz analog Art. 22 DSGVO — keine automatisierte Entscheidung mit Rechtswirkung)',
};

function emptyPurpose(): PurposeConsentRecord {
  return { granted: false, updatedAt: null };
}

function emptyPurposes(): Record<
  TaxIntelligencePurposeKey,
  PurposeConsentRecord
> {
  return {
    tax_intelligence: emptyPurpose(),
    personalized_hints: emptyPurpose(),
    optimizer: emptyPurpose(),
    learning_center: emptyPurpose(),
    scenario_simulator: emptyPurpose(),
    product_improvement: emptyPurpose(),
    profiling: emptyPurpose(),
  };
}

function parsePurposeRecord(raw: unknown): PurposeConsentRecord {
  if (raw === true) {
    return { granted: true, updatedAt: null };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return emptyPurpose();
  }
  const o = raw as Record<string, unknown>;
  return {
    granted: o.granted === true,
    updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : null,
  };
}

export function parseIntelligenceConsent(
  profileFieldMetaRaw: string | null | undefined
): TaxIntelligenceConsent {
  const purposes = emptyPurposes();
  const empty: TaxIntelligenceConsent = {
    purposes,
    personalizedHints: false,
    productImprovement: false,
  };
  if (!profileFieldMetaRaw) return empty;
  try {
    const parsed = JSON.parse(profileFieldMetaRaw) as Record<string, unknown>;
    const c = parsed[INTELLIGENCE_CONSENT_META_KEY];
    if (!c || typeof c !== 'object' || Array.isArray(c)) return empty;
    const o = c as Record<string, unknown>;

    // Legacy boolean flags
    const legacyHints = o.personalizedHints === true;
    const legacyProduct = o.productImprovement === true;

    const rawPurposes =
      o.purposes && typeof o.purposes === 'object' && !Array.isArray(o.purposes)
        ? (o.purposes as Record<string, unknown>)
        : null;

    for (const key of TAX_INTELLIGENCE_PURPOSE_KEYS) {
      if (rawPurposes && key in rawPurposes) {
        purposes[key] = parsePurposeRecord(rawPurposes[key]);
      } else if (key === 'personalized_hints' && legacyHints) {
        purposes[key] = {
          granted: true,
          updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : null,
        };
      } else if (key === 'product_improvement' && legacyProduct) {
        purposes[key] = {
          granted: true,
          updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : null,
        };
      } else if (
        (key === 'tax_intelligence' ||
          key === 'optimizer' ||
          key === 'learning_center' ||
          key === 'scenario_simulator' ||
          key === 'profiling') &&
        legacyHints
      ) {
        // Soft migrate: older personalizedHints opt-in unlocks core TI features
        purposes[key] = {
          granted: true,
          updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : null,
        };
      }
    }

    const updatedAt =
      typeof o.updatedAt === 'string' ? o.updatedAt : undefined;

    return {
      purposes,
      personalizedHints: purposes.personalized_hints.granted,
      productImprovement: purposes.product_improvement.granted,
      updatedAt,
    };
  } catch {
    return empty;
  }
}

export function hasTaxIntelligenceConsent(
  consent: TaxIntelligenceConsent
): boolean {
  return consent.purposes.tax_intelligence.granted === true;
}

export function hasPurposeConsent(
  consent: TaxIntelligenceConsent,
  purpose: TaxIntelligencePurposeKey
): boolean {
  if (purpose === 'tax_intelligence') {
    return consent.purposes.tax_intelligence.granted;
  }
  // Feature purposes require master gate
  return (
    consent.purposes.tax_intelligence.granted &&
    consent.purposes[purpose].granted
  );
}

export type ConsentPatch = {
  personalizedHints?: boolean;
  productImprovement?: boolean;
  purposes?: Partial<Record<TaxIntelligencePurposeKey, boolean>>;
};

export function mergeIntelligenceConsentIntoMeta(
  profileFieldMetaRaw: string | null | undefined,
  next: ConsentPatch
): string {
  let root: Record<string, unknown> = {};
  if (profileFieldMetaRaw) {
    try {
      const parsed = JSON.parse(profileFieldMetaRaw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        root = { ...(parsed as Record<string, unknown>) };
      }
    } catch {
      root = {};
    }
  }
  const prev = parseIntelligenceConsent(profileFieldMetaRaw);
  const now = new Date().toISOString();
  const purposes = { ...prev.purposes };

  const apply = (key: TaxIntelligencePurposeKey, granted: boolean) => {
    if (purposes[key].granted === granted) return;
    purposes[key] = { granted, updatedAt: now };
  };

  if (next.purposes) {
    for (const key of TAX_INTELLIGENCE_PURPOSE_KEYS) {
      if (typeof next.purposes[key] === 'boolean') {
        apply(key, next.purposes[key]!);
      }
    }
  }

  // Legacy mirrors → purpose keys
  if (typeof next.personalizedHints === 'boolean') {
    apply('personalized_hints', next.personalizedHints);
    // Turning on legacy hints without master: also enable master + common features
    if (next.personalizedHints) {
      apply('tax_intelligence', true);
      apply('optimizer', true);
      apply('learning_center', true);
      apply('scenario_simulator', true);
      apply('profiling', true);
    }
  }
  if (typeof next.productImprovement === 'boolean') {
    apply('product_improvement', next.productImprovement);
  }

  // If master turned off, leave other purpose flags as stored but gate via hasPurposeConsent
  root[INTELLIGENCE_CONSENT_META_KEY] = {
    purposes,
    personalizedHints: purposes.personalized_hints.granted,
    productImprovement: purposes.product_improvement.granted,
    updatedAt: now,
  };
  return JSON.stringify(root);
}

/** Withdraw all Tax Intelligence purposes (right to withdraw). */
export function withdrawAllIntelligenceConsent(
  profileFieldMetaRaw: string | null | undefined
): string {
  const patch: ConsentPatch = {
    purposes: Object.fromEntries(
      TAX_INTELLIGENCE_PURPOSE_KEYS.map((k) => [k, false])
    ) as Record<TaxIntelligencePurposeKey, boolean>,
    personalizedHints: false,
    productImprovement: false,
  };
  return mergeIntelligenceConsentIntoMeta(profileFieldMetaRaw, patch);
}
