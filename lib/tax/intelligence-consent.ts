/**
 * Light consent flags for optional “Personal Tax Intelligence” (Hilfsmittel).
 * Not a Learning Center / Simulator — just opt-in stubs for future personalized hints.
 * Stored in profileFieldMeta under __consent (no schema migration).
 */

export const INTELLIGENCE_CONSENT_META_KEY = '__consent';

export type PersonalTaxIntelligenceConsent = {
  /** Personalized orientation hints from own documents (still Hilfsmittel) */
  personalizedHints: boolean;
  /** Allow anonymized product improvement signals (no Steuerberatung) */
  productImprovement: boolean;
  updatedAt?: string;
};

export const INTELLIGENCE_CONSENT_NOTICE_DE =
  'Optional: Personalisierte Orientierungshinweise aus deinen Belegen (Hilfsmittel, keine Steuerberatung). Jederzeit widerrufbar. Ungeprüfte Felder bleiben lokal.';

export function parseIntelligenceConsent(
  profileFieldMetaRaw: string | null | undefined
): PersonalTaxIntelligenceConsent {
  const empty: PersonalTaxIntelligenceConsent = {
    personalizedHints: false,
    productImprovement: false,
  };
  if (!profileFieldMetaRaw) return empty;
  try {
    const parsed = JSON.parse(profileFieldMetaRaw) as Record<string, unknown>;
    const c = parsed[INTELLIGENCE_CONSENT_META_KEY];
    if (!c || typeof c !== 'object' || Array.isArray(c)) return empty;
    const o = c as Record<string, unknown>;
    return {
      personalizedHints: o.personalizedHints === true,
      productImprovement: o.productImprovement === true,
      updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : undefined,
    };
  } catch {
    return empty;
  }
}

export function mergeIntelligenceConsentIntoMeta(
  profileFieldMetaRaw: string | null | undefined,
  next: Partial<PersonalTaxIntelligenceConsent>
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
  root[INTELLIGENCE_CONSENT_META_KEY] = {
    personalizedHints:
      next.personalizedHints ?? prev.personalizedHints ?? false,
    productImprovement:
      next.productImprovement ?? prev.productImprovement ?? false,
    updatedAt: new Date().toISOString(),
  };
  return JSON.stringify(root);
}
