/**
 * RUN 3A — Input validation for knowledge profile facts.
 * No silent country defaults. Distinguishes country axes.
 */

import {
  KNOWLEDGE_EXTRACTION_METHODS,
  KNOWLEDGE_PROFILE_DOMAINS,
  KNOWLEDGE_SOURCE_TYPES,
  KNOWLEDGE_VALUE_TYPES,
  KNOWLEDGE_VERIFICATION_STATUSES,
  UNKNOWN_JURISDICTION,
  type CreateKnowledgeFactInput,
  type KnowledgeEvidenceRef,
  type TypedKnowledgeValue,
} from './types';

export type ValidationIssue = { path: string; message: string };

export type ValidationResult =
  | { ok: true; value: CreateKnowledgeFactInput }
  | { ok: false; issues: ValidationIssue[] };

const ISO2 = /^[A-Z]{2}$/;
const LANG = /^[a-z]{2}(-[A-Za-z]{2,8})?$/;

function normalizeCountry(
  raw: string | null | undefined,
  path: string,
  issues: ValidationIssue[],
  allowUnknown: boolean
): string | null {
  if (raw == null || raw === '') return null;
  const trimmed = String(raw).trim();
  if (allowUnknown && trimmed.toUpperCase() === UNKNOWN_JURISDICTION) {
    return UNKNOWN_JURISDICTION;
  }
  const upper = trimmed.toUpperCase();
  if (!ISO2.test(upper)) {
    issues.push({
      path,
      message: 'Expected ISO-3166 alpha-2 or UNKNOWN',
    });
    return null;
  }
  return upper;
}

function parseDate(
  raw: Date | string | null | undefined,
  path: string,
  issues: ValidationIssue[]
): Date | null {
  if (raw == null || raw === '') return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      issues.push({ path, message: 'Invalid date' });
      return null;
    }
    return raw;
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    issues.push({ path, message: 'Invalid date string' });
    return null;
  }
  return d;
}

function validateTypedValue(
  typed: TypedKnowledgeValue | undefined,
  issues: ValidationIssue[]
): TypedKnowledgeValue | null {
  if (!typed || !KNOWLEDGE_VALUE_TYPES.includes(typed.type)) {
    issues.push({ path: 'typedValue.type', message: 'Invalid value type' });
    return null;
  }
  switch (typed.type) {
    case 'string':
      if (typeof typed.value !== 'string') {
        issues.push({ path: 'typedValue.value', message: 'Expected string' });
        return null;
      }
      break;
    case 'number':
      if (typeof typed.value !== 'number' || !Number.isFinite(typed.value)) {
        issues.push({ path: 'typedValue.value', message: 'Expected finite number' });
        return null;
      }
      break;
    case 'boolean':
      if (typeof typed.value !== 'boolean') {
        issues.push({ path: 'typedValue.value', message: 'Expected boolean' });
        return null;
      }
      break;
    case 'date':
      if (typeof typed.value !== 'string' || Number.isNaN(Date.parse(typed.value))) {
        issues.push({
          path: 'typedValue.value',
          message: 'Expected ISO date string',
        });
        return null;
      }
      break;
    case 'json':
      break;
  }
  return typed;
}

function validateEvidenceRef(
  ref: KnowledgeEvidenceRef | null | undefined,
  sourceType: string,
  sourceDocumentId: string | null,
  pageNumber: number | null,
  issues: ValidationIssue[]
): KnowledgeEvidenceRef | null {
  if (ref == null) return null;
  if (!ref.documentId || typeof ref.documentId !== 'string') {
    issues.push({ path: 'evidenceRef.documentId', message: 'Required' });
    return null;
  }
  if (sourceDocumentId && ref.documentId !== sourceDocumentId) {
    issues.push({
      path: 'evidenceRef.documentId',
      message: 'Must match sourceDocumentId',
    });
  }
  if (!ref.fieldName) {
    issues.push({ path: 'evidenceRef.fieldName', message: 'Required' });
  }
  if (
    ref.pageNumber != null &&
    (!Number.isInteger(ref.pageNumber) || ref.pageNumber < 1)
  ) {
    issues.push({
      path: 'evidenceRef.pageNumber',
      message: 'Must be positive integer or null',
    });
  }
  if (
    pageNumber != null &&
    ref.pageNumber != null &&
    pageNumber !== ref.pageNumber
  ) {
    issues.push({
      path: 'pageNumber',
      message: 'Must match evidenceRef.pageNumber when both set',
    });
  }
  if (!KNOWLEDGE_EXTRACTION_METHODS.includes(ref.extractionMethod)) {
    issues.push({
      path: 'evidenceRef.extractionMethod',
      message: 'Invalid method',
    });
  }
  if (sourceType === 'manual') {
    issues.push({
      path: 'evidenceRef',
      message: 'Manual facts must not attach document evidence',
    });
  }
  return ref;
}

/**
 * Validate create payload. Never injects DE/CH/US defaults.
 */
export function validateCreateKnowledgeFact(
  input: CreateKnowledgeFactInput
): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (!input.userId || typeof input.userId !== 'string') {
    issues.push({ path: 'userId', message: 'Required' });
  }
  if (!KNOWLEDGE_PROFILE_DOMAINS.includes(input.domain)) {
    issues.push({ path: 'domain', message: 'Unknown domain' });
  }
  if (!input.fieldKey || !/^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$/.test(input.fieldKey)) {
    issues.push({ path: 'fieldKey', message: 'Invalid field key' });
  }

  const typed = validateTypedValue(input.typedValue, issues);

  if (!KNOWLEDGE_SOURCE_TYPES.includes(input.sourceType)) {
    issues.push({ path: 'sourceType', message: 'Invalid source type' });
  }

  const countries = input.countries ?? {
    taxJurisdiction: null,
  };

  const taxJurisdiction = normalizeCountry(
    countries.taxJurisdiction,
    'countries.taxJurisdiction',
    issues,
    true
  );
  const documentCountry = normalizeCountry(
    countries.documentCountry,
    'countries.documentCountry',
    issues,
    false
  );
  const residenceCountry = normalizeCountry(
    countries.residenceCountry,
    'countries.residenceCountry',
    issues,
    false
  );
  const employmentCountry = normalizeCountry(
    countries.employmentCountry,
    'countries.employmentCountry',
    issues,
    false
  );

  let documentLanguage: string | null = null;
  if (countries.documentLanguage != null && countries.documentLanguage !== '') {
    const lang = String(countries.documentLanguage).trim();
    if (!LANG.test(lang)) {
      issues.push({
        path: 'countries.documentLanguage',
        message: 'Expected BCP-47-like language tag',
      });
    } else {
      documentLanguage = lang;
    }
  }

  let taxYear: number | null = input.taxYear ?? null;
  if (taxYear != null) {
    if (!Number.isInteger(taxYear) || taxYear < 1990 || taxYear > 2100) {
      issues.push({ path: 'taxYear', message: 'Out of range' });
      taxYear = null;
    }
  }

  const validFrom = parseDate(input.validFrom, 'validFrom', issues);
  const validUntil = parseDate(input.validUntil, 'validUntil', issues);
  if (validFrom && validUntil && validFrom.getTime() > validUntil.getTime()) {
    issues.push({
      path: 'validUntil',
      message: 'Must be >= validFrom',
    });
  }

  let sourceDocumentId: string | null = input.sourceDocumentId ?? null;
  let pageNumber: number | null =
    input.pageNumber === undefined ? null : input.pageNumber;
  let extractionMethod = input.extractionMethod ?? null;

  if (input.sourceType === 'manual') {
    if (sourceDocumentId) {
      issues.push({
        path: 'sourceDocumentId',
        message: 'Manual facts must not reference a document',
      });
    }
    if (pageNumber != null) {
      issues.push({
        path: 'pageNumber',
        message: 'Manual facts must not invent page numbers',
      });
    }
    extractionMethod = extractionMethod ?? 'manual';
    if (extractionMethod !== 'manual') {
      issues.push({
        path: 'extractionMethod',
        message: 'Manual facts require extractionMethod=manual',
      });
    }
    sourceDocumentId = null;
    pageNumber = null;
  } else if (input.sourceType === 'document_derived') {
    if (!sourceDocumentId) {
      issues.push({
        path: 'sourceDocumentId',
        message: 'document_derived requires sourceDocumentId',
      });
    }
    if (pageNumber != null && (!Number.isInteger(pageNumber) || pageNumber < 1)) {
      issues.push({
        path: 'pageNumber',
        message: 'Must be positive integer or null (never invent)',
      });
    }
    if (
      extractionMethod &&
      !['pdf_text', 'ocr', 'hybrid'].includes(extractionMethod)
    ) {
      issues.push({
        path: 'extractionMethod',
        message: 'document_derived method must be pdf_text|ocr|hybrid',
      });
    }
  }

  if (
    input.confidence != null &&
    (typeof input.confidence !== 'number' ||
      input.confidence < 0 ||
      input.confidence > 1)
  ) {
    issues.push({ path: 'confidence', message: 'Must be 0..1' });
  }

  const verificationStatus = input.verificationStatus ?? 'unverified';
  if (!KNOWLEDGE_VERIFICATION_STATUSES.includes(verificationStatus)) {
    issues.push({ path: 'verificationStatus', message: 'Invalid status' });
  }

  validateEvidenceRef(
    input.evidenceRef,
    input.sourceType,
    sourceDocumentId,
    pageNumber,
    issues
  );

  if (issues.length > 0 || !typed) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      userId: input.userId,
      domain: input.domain,
      fieldKey: input.fieldKey,
      typedValue: typed,
      countries: {
        taxJurisdiction,
        documentCountry,
        documentLanguage,
        residenceCountry,
        employmentCountry,
      },
      taxYear,
      validFrom,
      validUntil,
      sourceType: input.sourceType,
      sourceDocumentId,
      pageNumber,
      extractionMethod,
      confidence: input.confidence ?? null,
      verificationStatus,
      evidenceRef: input.evidenceRef ?? null,
      isSensitive: input.isSensitive !== false,
    },
  };
}

/** Assert country axes are independent (no conflation helper). */
export function countryAxesAreSeparate(axes: {
  taxJurisdiction: string | null;
  documentCountry: string | null;
  residenceCountry: string | null;
  employmentCountry: string | null;
}): boolean {
  // Structural check: fields exist independently; values may differ.
  return (
    'taxJurisdiction' in axes &&
    'documentCountry' in axes &&
    'residenceCountry' in axes &&
    'employmentCountry' in axes
  );
}
