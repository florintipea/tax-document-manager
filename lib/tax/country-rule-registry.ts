/**
 * RUN 2 — CountryRuleRegistry foundation only.
 *
 * - Separates documentCountry / residenceCountry / employmentCountry / taxJurisdiction
 * - NO automatic DE fallback for unresolved codes
 * - Countries are unverified unless explicitly verified
 * - Does NOT implement new DE/CH tax calculations
 * - Does NOT advertise countries as fully supported
 * - Preserves existing calculator/catalog callers (they keep their own paths)
 *
 * Later RUNs: 4/5 jurisdiction, 7 DE TI, 8 cross-border, 9 optimization engine.
 */

export const COUNTRY_DIMENSIONS = [
  'documentCountry',
  'residenceCountry',
  'employmentCountry',
  'taxJurisdiction',
] as const;

export type CountryDimension = (typeof COUNTRY_DIMENSIONS)[number];

/** Verification for rule packs — default unverified. */
export type CountryRuleVerification =
  | 'unverified'
  | 'verified'
  | 'coming_soon';

export type CountryRuleCapabilities = {
  /** Existing calculator path may already exist — not a marketing claim */
  hasLegacyCalculatorPath: boolean;
  /** Deductible catalog stub/partial/full exists in codebase */
  hasCatalogEntry: boolean;
  /** Optimization / TI rule pack — not delivered in RUN 2 */
  hasOptimizationRulePack: boolean;
};

export type CountryRuleEntry = {
  code: string;
  verification: CountryRuleVerification;
  /** Honest label for UI — never "fully supported" unless verification=verified AND product says so */
  supportLabelDe: string;
  capabilities: CountryRuleCapabilities;
  /** Dependency notes for later RUNs */
  deferredToRuns: string[];
};

export type CountryContext = Partial<
  Record<CountryDimension, string | null | undefined>
>;

/**
 * Registered codes. verification=unverified unless explicitly verified.
 * DE has legacy product paths; still not advertised as "fully supported TI".
 */
const REGISTRY: Record<string, CountryRuleEntry> = {
  DE: {
    code: 'DE',
    verification: 'unverified',
    supportLabelDe:
      'Deutschland — bestehende Rechner-/Katalog-Pfade; Tax-Intelligence-Regeln noch nicht freigegeben (RUN 7+)',
    capabilities: {
      hasLegacyCalculatorPath: true,
      hasCatalogEntry: true,
      hasOptimizationRulePack: false,
    },
    deferredToRuns: ['7', '9'],
  },
  CH: {
    code: 'CH',
    verification: 'unverified',
    supportLabelDe:
      'Schweiz — registriert, unverified; Cross-Border / Optimierung später (RUN 8/9)',
    capabilities: {
      hasLegacyCalculatorPath: true,
      hasCatalogEntry: true,
      hasOptimizationRulePack: false,
    },
    deferredToRuns: ['8', '9'],
  },
  AT: {
    code: 'AT',
    verification: 'coming_soon',
    supportLabelDe: 'Österreich — coming_soon / unverified',
    capabilities: {
      hasLegacyCalculatorPath: true,
      hasCatalogEntry: true,
      hasOptimizationRulePack: false,
    },
    deferredToRuns: ['4', '5', '9'],
  },
  ES: {
    code: 'ES',
    verification: 'coming_soon',
    supportLabelDe: 'Spanien — coming_soon / unverified',
    capabilities: {
      hasLegacyCalculatorPath: true,
      hasCatalogEntry: true,
      hasOptimizationRulePack: false,
    },
    deferredToRuns: ['4', '5', '9'],
  },
  RO: {
    code: 'RO',
    verification: 'coming_soon',
    supportLabelDe: 'Rumänien — coming_soon / unverified',
    capabilities: {
      hasLegacyCalculatorPath: true,
      hasCatalogEntry: true,
      hasOptimizationRulePack: false,
    },
    deferredToRuns: ['4', '5', '9'],
  },
  US: {
    code: 'US',
    verification: 'unverified',
    supportLabelDe: 'USA — unverified; Legacy-Rechnerpfad vorhanden',
    capabilities: {
      hasLegacyCalculatorPath: true,
      hasCatalogEntry: true,
      hasOptimizationRulePack: false,
    },
    deferredToRuns: ['4', '5', '9'],
  },
  CA: {
    code: 'CA',
    verification: 'unverified',
    supportLabelDe: 'Kanada — unverified; Legacy-Rechnerpfad vorhanden',
    capabilities: {
      hasLegacyCalculatorPath: true,
      hasCatalogEntry: true,
      hasOptimizationRulePack: false,
    },
    deferredToRuns: ['4', '5', '9'],
  },
  GR: {
    code: 'GR',
    verification: 'coming_soon',
    supportLabelDe: 'Griechenland — coming_soon / unverified',
    capabilities: {
      hasLegacyCalculatorPath: true,
      hasCatalogEntry: true,
      hasOptimizationRulePack: false,
    },
    deferredToRuns: ['4', '5', '9'],
  },
};

export function normalizeCountryCode(
  raw: string | null | undefined
): string | null {
  if (raw == null) return null;
  const c = String(raw).trim().toUpperCase();
  if (!c) return null;
  if (c === 'EL') return 'GR';
  if (/^[A-Z]{2}$/.test(c)) return c;
  return null;
}

/** Resolve registry entry — null if unknown. NEVER falls back to DE. */
export function getCountryRuleEntry(
  code: string | null | undefined
): CountryRuleEntry | null {
  const normalized = normalizeCountryCode(code);
  if (!normalized) return null;
  return REGISTRY[normalized] ?? null;
}

export function listRegisteredCountries(): CountryRuleEntry[] {
  return Object.values(REGISTRY);
}

export function isCountryVerified(
  code: string | null | undefined
): boolean {
  return getCountryRuleEntry(code)?.verification === 'verified';
}

/**
 * Build a multi-dimension country context without collapsing to DE.
 * Missing dimensions stay null.
 */
export function buildCountryContext(
  input: CountryContext
): Record<CountryDimension, string | null> {
  const out = {} as Record<CountryDimension, string | null>;
  for (const dim of COUNTRY_DIMENSIONS) {
    out[dim] = normalizeCountryCode(input[dim] ?? null);
  }
  return out;
}

/**
 * Pick taxJurisdiction explicitly — never invent from residence/employment.
 * Callers must pass taxJurisdiction when known; otherwise null.
 */
export function resolveTaxJurisdiction(
  ctx: CountryContext
): {
  taxJurisdiction: string | null;
  entry: CountryRuleEntry | null;
  unresolved: boolean;
} {
  const built = buildCountryContext(ctx);
  const taxJurisdiction = built.taxJurisdiction;
  const entry = getCountryRuleEntry(taxJurisdiction);
  return {
    taxJurisdiction,
    entry,
    unresolved: taxJurisdiction == null,
  };
}

/**
 * Guard for future optimization / TI rule packs.
 * RUN 2: always false (no pack shipped as verified).
 */
export function canApplyOptimizationRules(
  taxJurisdiction: string | null | undefined
): boolean {
  const entry = getCountryRuleEntry(taxJurisdiction);
  if (!entry) return false;
  if (entry.verification !== 'verified') return false;
  return entry.capabilities.hasOptimizationRulePack === true;
}

/**
 * Explicit anti-fallback helper for new RUN 2+ call sites.
 * Existing calculator code may still default to DE for legacy UX —
 * new intelligence paths must use this instead of silent DE.
 */
export function requireExplicitCountry(
  code: string | null | undefined
): { ok: true; code: string; entry: CountryRuleEntry | null } | { ok: false; code: null } {
  const normalized = normalizeCountryCode(code);
  if (!normalized) return { ok: false, code: null };
  return { ok: true, code: normalized, entry: getCountryRuleEntry(normalized) };
}

/**
 * RUN 2.1 — Resolve country for catalogs/resolvers without DE fallback.
 * Unknown / missing → unsupported (never silently DE).
 * CH/ES keep their own registry entries / stub catalogs.
 */
export type CountryResolveResult =
  | {
      status: 'resolved';
      code: string;
      entry: CountryRuleEntry | null;
      unsupported: false;
      unresolved: false;
    }
  | {
      status: 'unsupported';
      code: string;
      entry: null;
      unsupported: true;
      unresolved: false;
    }
  | {
      status: 'unresolved';
      code: null;
      entry: null;
      unsupported: false;
      unresolved: true;
    };

export function resolveCountryNoFallback(
  code: string | null | undefined
): CountryResolveResult {
  const normalized = normalizeCountryCode(code);
  if (!normalized) {
    return {
      status: 'unresolved',
      code: null,
      entry: null,
      unsupported: false,
      unresolved: true,
    };
  }
  const entry = getCountryRuleEntry(normalized);
  if (!entry) {
    return {
      status: 'unsupported',
      code: normalized,
      entry: null,
      unsupported: true,
      unresolved: false,
    };
  }
  return {
    status: 'resolved',
    code: normalized,
    entry,
    unsupported: false,
    unresolved: false,
  };
}

/**
 * Intentional DE defaults that remain outside CountryRuleRegistry
 * (legacy UX / product primary market — NOT silent tax-rule fallback):
 * - Settings form empty country → DE (UI default for DE-first product)
 * - OCR language hint when no language/country → deu (UI/OCR, not tax rules)
 * - Legacy calculator paths that already require an explicit DE profile
 * Document these; do not add new silent DE catalog/rule fallbacks.
 */
export const INTENTIONAL_DE_DEFAULTS_DOC = [
  'settings.country empty → DE (UI primary market)',
  'OCR lang prep without hints → deu (language ≠ tax jurisdiction)',
  'Legacy DE calculator when user.country is explicitly DE',
  'batch-autofill ELSTER path uses DE primary-market default for categories (calculator apply guarded DE-only)',
] as const;

/** Intentional non-tax UI defaults (not silent tax/AI jurisdiction fallbacks). */
export const INTENTIONAL_UI_COUNTRY_DEFAULTS_DOC = [
  ...INTENTIONAL_DE_DEFAULTS_DOC,
  'UI language fallback en when user.language unset (locale ≠ tax country)',
  'Explicit user.country US|DE|CA → matching category catalog (resolved only)',
  'scenario-simulator / missing-documents / beleg-to-calculator: DE-only tax logic — CH/unresolved unsupported (no silent DE)',
] as const;
