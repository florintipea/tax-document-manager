/**
 * RUN 2 — Granular reusable consent foundation for optional Personal Tax Intelligence.
 * Document Intelligence (OCR/extract) remains usable without these purposes.
 * Legacy consents must NOT auto-grant new purposes.
 * Consent infra only — Learning Center / Scenario Simulator product surfaces stay gated.
 */

export const INTELLIGENCE_CONSENT_META_KEY = '__consent';

/** RUN 2 purpose keys (granular, independently grantable). */
export const TAX_INTELLIGENCE_PURPOSE_KEYS = [
  'personal_tax_profile',
  'tax_optimization',
  'learning_center',
  'scenario_simulator',
  'profiling',
  'product_improvement',
] as const;

export type TaxIntelligencePurposeKey =
  (typeof TAX_INTELLIGENCE_PURPOSE_KEYS)[number];

/** Legacy purpose keys that may exist in stored meta — read/migrate carefully. */
const LEGACY_PURPOSE_KEY_MAP: Record<string, TaxIntelligencePurposeKey> = {
  // Explicit stored purpose renames only (same intent) — not soft-unlock
  optimizer: 'tax_optimization',
  personalized_hints: 'personal_tax_profile',
  tax_intelligence: 'personal_tax_profile',
};

export type PurposeConsentRecord = {
  granted: boolean;
  updatedAt: string | null;
};

export type TaxIntelligenceConsent = {
  purposes: Record<TaxIntelligencePurposeKey, PurposeConsentRecord>;
  /** Legacy mirrors for older UI / API clients — informational only */
  personalizedHints: boolean;
  productImprovement: boolean;
  updatedAt?: string;
};

/** @deprecated use TaxIntelligenceConsent */
export type PersonalTaxIntelligenceConsent = TaxIntelligenceConsent;

export const INTELLIGENCE_CONSENT_NOTICE_DE =
  'Optional: Personal Tax Intelligence (Profil, Optimierungshinweise, Lernen, Simulator). Hilfsmittel, keine Steuerberatung (StBerG), keine Garantie auf Ersparnis, kein Auto-ELSTER. Granulare Zwecke, jederzeit widerrufbar. Document Intelligence (Upload/OCR) funktioniert ohne diese Einwilligung.';

export const PURPOSE_LABELS_DE: Record<TaxIntelligencePurposeKey, string> = {
  personal_tax_profile:
    'Personal Tax Profile (Hinweise aus bestätigten Belegen/Profil)',
  tax_optimization:
    'Tax-Optimierungshinweise (regelbasiert, später freigeschaltet)',
  learning_center: 'Lernzentrum (kurze Erläuterungen)',
  scenario_simulator: 'Szenario-Simulator (illustrative What-if-Schätzungen)',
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
    personal_tax_profile: emptyPurpose(),
    tax_optimization: emptyPurpose(),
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

    const rawPurposes =
      o.purposes && typeof o.purposes === 'object' && !Array.isArray(o.purposes)
        ? (o.purposes as Record<string, unknown>)
        : null;

    if (rawPurposes) {
      // 1) Current keys
      for (const key of TAX_INTELLIGENCE_PURPOSE_KEYS) {
        if (key in rawPurposes) {
          purposes[key] = parsePurposeRecord(rawPurposes[key]);
        }
      }
      // 2) Explicit legacy purpose key renames only (already stored as purposes.*)
      for (const [legacyKey, nextKey] of Object.entries(LEGACY_PURPOSE_KEY_MAP)) {
        if (!(legacyKey in rawPurposes)) continue;
        // Do not override if new key already present
        if (rawPurposes[nextKey] !== undefined) continue;
        const rec = parsePurposeRecord(rawPurposes[legacyKey]);
        if (rec.granted) purposes[nextKey] = rec;
      }
    }

    // Legacy top-level booleans: ONLY map productImprovement → product_improvement
    // Do NOT auto-grant personal_tax_profile / tax_optimization / learning / simulator / profiling
    // from personalizedHints (RUN 2 rule: legacy must not auto-grant new purposes).
    if (o.productImprovement === true && !purposes.product_improvement.granted) {
      purposes.product_improvement = {
        granted: true,
        updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : null,
      };
    }

    const updatedAt =
      typeof o.updatedAt === 'string' ? o.updatedAt : undefined;

    return {
      purposes,
      personalizedHints: purposes.personal_tax_profile.granted,
      productImprovement: purposes.product_improvement.granted,
      updatedAt,
    };
  } catch {
    return empty;
  }
}

/** True if any Personal TI purpose is granted (Document Intelligence stays independent). */
export function hasTaxIntelligenceConsent(
  consent: TaxIntelligenceConsent
): boolean {
  return TAX_INTELLIGENCE_PURPOSE_KEYS.some(
    (k) => consent.purposes[k].granted === true
  );
}

export function hasPurposeConsent(
  consent: TaxIntelligenceConsent,
  purpose: TaxIntelligencePurposeKey
): boolean {
  return consent.purposes[purpose].granted === true;
}

/**
 * Compatibility helper for older callers that still pass 'optimizer' etc.
 * Maps legacy aliases then checks current purpose.
 */
export function hasPurposeConsentCompat(
  consent: TaxIntelligenceConsent,
  purpose: string
): boolean {
  if (
    (TAX_INTELLIGENCE_PURPOSE_KEYS as readonly string[]).includes(purpose)
  ) {
    return hasPurposeConsent(
      consent,
      purpose as TaxIntelligencePurposeKey
    );
  }
  const mapped = LEGACY_PURPOSE_KEY_MAP[purpose];
  if (mapped) return hasPurposeConsent(consent, mapped);
  return false;
}

export type ConsentPatch = {
  personalizedHints?: boolean;
  productImprovement?: boolean;
  purposes?: Partial<
    Record<TaxIntelligencePurposeKey | string, boolean>
  >;
};

function normalizePurposePatch(
  purposes: ConsentPatch['purposes']
): Partial<Record<TaxIntelligencePurposeKey, boolean>> {
  if (!purposes) return {};
  const out: Partial<Record<TaxIntelligencePurposeKey, boolean>> = {};
  for (const [rawKey, granted] of Object.entries(purposes)) {
    if (typeof granted !== 'boolean') continue;
    if (
      (TAX_INTELLIGENCE_PURPOSE_KEYS as readonly string[]).includes(rawKey)
    ) {
      out[rawKey as TaxIntelligencePurposeKey] = granted;
      continue;
    }
    const mapped = LEGACY_PURPOSE_KEY_MAP[rawKey];
    if (mapped && out[mapped] === undefined) {
      out[mapped] = granted;
    }
  }
  return out;
}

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

  const normalizedPurposes = normalizePurposePatch(next.purposes);
  for (const key of TAX_INTELLIGENCE_PURPOSE_KEYS) {
    if (typeof normalizedPurposes[key] === 'boolean') {
      apply(key, normalizedPurposes[key]!);
    }
  }

  // Legacy mirrors → ONLY the matching purpose (no cascade to other purposes)
  if (typeof next.personalizedHints === 'boolean') {
    apply('personal_tax_profile', next.personalizedHints);
  }
  if (typeof next.productImprovement === 'boolean') {
    apply('product_improvement', next.productImprovement);
  }

  root[INTELLIGENCE_CONSENT_META_KEY] = {
    purposes,
    personalizedHints: purposes.personal_tax_profile.granted,
    productImprovement: purposes.product_improvement.granted,
    updatedAt: now,
  };
  return JSON.stringify(root);
}

/** Withdraw all Personal TI purposes (right to withdraw) — stops TI processing gates. */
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

/** Document Intelligence does not require Personal TI consent. */
export function documentIntelligenceRequiresConsent(): false {
  return false;
}
