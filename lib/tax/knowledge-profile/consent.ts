/**
 * RUN 3A — Server-side personal_tax_profile consent gate for knowledge profile.
 * Document Intelligence / OCR remains independent.
 * Other TI purposes do NOT grant knowledge-profile access.
 */

import {
  hasPurposeConsent,
  parseIntelligenceConsent,
  type TaxIntelligenceConsent,
} from '@/lib/tax/intelligence-consent';

export const KNOWLEDGE_PROFILE_PURPOSE = 'personal_tax_profile' as const;

export type ConsentGateResult =
  | { allowed: true; consent: TaxIntelligenceConsent }
  | {
      allowed: false;
      reason: 'missing' | 'revoked';
      consent: TaxIntelligenceConsent;
    };

/**
 * Minimal consent check from profileFieldMeta only (no country/profile load).
 */
export function gateKnowledgeProfileConsent(
  profileFieldMeta: string | null | undefined
): ConsentGateResult {
  const consent = parseIntelligenceConsent(profileFieldMeta);
  const granted = hasPurposeConsent(consent, KNOWLEDGE_PROFILE_PURPOSE);
  if (!granted) {
    // Only this purpose's history — other TI purposes do not imply profiling grant/revoke
    const everTouched =
      consent.purposes.personal_tax_profile.updatedAt != null;
    return {
      allowed: false,
      reason: everTouched ? 'revoked' : 'missing',
      consent,
    };
  }
  return { allowed: true, consent };
}

export function assertKnowledgeProfileConsent(
  profileFieldMeta: string | null | undefined
): ConsentGateResult {
  return gateKnowledgeProfileConsent(profileFieldMeta);
}
