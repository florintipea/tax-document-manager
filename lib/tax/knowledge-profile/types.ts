/**
 * RUN 3A — Personal Knowledge Profile types.
 * Additive to flat Steuerprofil; no silent DE/CH/US jurisdiction defaults.
 */

export const KNOWLEDGE_PROFILE_DOMAINS = [
  'personal',
  'residence_history',
  'employment',
  'income',
  'insurance_pension',
  'real_estate',
  'capital_investments',
  'professional_expenses',
  'family_household',
  'cross_border',
] as const;

export type KnowledgeProfileDomain = (typeof KNOWLEDGE_PROFILE_DOMAINS)[number];

export const KNOWLEDGE_VALUE_TYPES = [
  'string',
  'number',
  'boolean',
  'date',
  'json',
] as const;

export type KnowledgeValueType = (typeof KNOWLEDGE_VALUE_TYPES)[number];

export const KNOWLEDGE_SOURCE_TYPES = ['manual', 'document_derived'] as const;
export type KnowledgeSourceType = (typeof KNOWLEDGE_SOURCE_TYPES)[number];

/** Profile-level extraction methods (manual for user entry). */
export const KNOWLEDGE_EXTRACTION_METHODS = [
  'pdf_text',
  'ocr',
  'hybrid',
  'manual',
] as const;

export type KnowledgeExtractionMethod =
  (typeof KNOWLEDGE_EXTRACTION_METHODS)[number];

export const KNOWLEDGE_VERIFICATION_STATUSES = [
  'unverified',
  'pending_review',
  'verified',
  'rejected',
] as const;

export type KnowledgeVerificationStatus =
  (typeof KNOWLEDGE_VERIFICATION_STATUSES)[number];

/** Explicit unknown jurisdiction sentinel — never invent DE/CH/US. */
export const UNKNOWN_JURISDICTION = 'UNKNOWN' as const;

export type TypedKnowledgeValue =
  | { type: 'string'; value: string }
  | { type: 'number'; value: number }
  | { type: 'boolean'; value: boolean }
  | { type: 'date'; value: string }
  | { type: 'json'; value: unknown };

/**
 * Evidence pointer only — reuses field-evidence identity without copying
 * document quotes/content into the profile store.
 */
export type KnowledgeEvidenceRef = {
  documentId: string;
  fieldName: string;
  pageNumber: number | null;
  extractionMethod: KnowledgeExtractionMethod;
};

export type CountryAxes = {
  /** Tax jurisdiction ISO or UNKNOWN — required when known; use UNKNOWN explicitly */
  taxJurisdiction: string | typeof UNKNOWN_JURISDICTION | null;
  documentCountry?: string | null;
  documentLanguage?: string | null;
  residenceCountry?: string | null;
  employmentCountry?: string | null;
};

export type CreateKnowledgeFactInput = {
  userId: string;
  domain: KnowledgeProfileDomain;
  fieldKey: string;
  typedValue: TypedKnowledgeValue;
  countries: CountryAxes;
  taxYear?: number | null;
  validFrom?: Date | string | null;
  validUntil?: Date | string | null;
  sourceType: KnowledgeSourceType;
  sourceDocumentId?: string | null;
  pageNumber?: number | null;
  extractionMethod?: KnowledgeExtractionMethod | null;
  confidence?: number | null;
  verificationStatus?: KnowledgeVerificationStatus;
  evidenceRef?: KnowledgeEvidenceRef | null;
  isSensitive?: boolean;
};

export type KnowledgeFactRecord = {
  id: string;
  userId: string;
  domain: KnowledgeProfileDomain;
  fieldKey: string;
  valueEncrypted: string;
  valueType: KnowledgeValueType;
  taxJurisdiction: string | null;
  documentCountry: string | null;
  documentLanguage: string | null;
  residenceCountry: string | null;
  employmentCountry: string | null;
  taxYear: number | null;
  validFrom: Date | null;
  validUntil: Date | null;
  sourceType: KnowledgeSourceType;
  sourceDocumentId: string | null;
  pageNumber: number | null;
  extractionMethod: KnowledgeExtractionMethod | null;
  confidence: number | null;
  verificationStatus: KnowledgeVerificationStatus;
  supersededById: string | null;
  evidenceRefJson: string | null;
  isSensitive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type RevealedKnowledgeFact = Omit<
  KnowledgeFactRecord,
  'valueEncrypted'
> & {
  value: TypedKnowledgeValue | null;
  decryptFailed?: boolean;
};

export const DUPLICATE_ENTITY_KINDS = [
  'document_identity',
  'extracted_fact',
  'economic_event',
] as const;

export type DuplicateEntityKind = (typeof DUPLICATE_ENTITY_KINDS)[number];

export const DUPLICATE_MATCH_STRATEGIES = [
  'file_hash',
  'content_hash',
  'field_key_year',
  'amount_year_jurisdiction',
  'manual',
] as const;

export type DuplicateMatchStrategy =
  (typeof DUPLICATE_MATCH_STRATEGIES)[number];

export const DUPLICATE_STATUSES = [
  'proposed',
  'dismissed',
  'confirmed_duplicate',
  'confirmed_distinct',
] as const;

export type DuplicateStatus = (typeof DUPLICATE_STATUSES)[number];
