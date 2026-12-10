/**
 * RUN 3A — Bridge to existing field-evidence (no second evidence system).
 * Stores pointers only; never duplicates document quotes/content into profile.
 */

import type { FieldEvidenceLink } from '@/lib/documents/field-evidence';
import type {
  KnowledgeEvidenceRef,
  KnowledgeExtractionMethod,
} from './types';
import { KNOWLEDGE_EXTRACTION_METHODS } from './types';

function toProfileMethod(
  method: string | null | undefined
): KnowledgeExtractionMethod | null {
  if (!method) return null;
  if (
    KNOWLEDGE_EXTRACTION_METHODS.includes(method as KnowledgeExtractionMethod)
  ) {
    return method as KnowledgeExtractionMethod;
  }
  // filename/inferred from field-evidence are not inventing pages — map carefully
  if (method === 'filename' || method === 'inferred') {
    return null;
  }
  return null;
}

/**
 * Build a profile evidence pointer from an existing FieldEvidenceLink.
 * Does not copy sourceText / quote / bbox into the profile store.
 */
export function evidenceRefFromFieldLink(
  link: FieldEvidenceLink
): KnowledgeEvidenceRef | null {
  if (!link.documentId || !link.fieldName) return null;
  const method = toProfileMethod(link.extractionMethod);
  if (!method) {
    // Document-derived profile facts need pdf_text|ocr|hybrid; skip unsafe map
    return null;
  }
  return {
    documentId: link.documentId,
    fieldName: link.fieldName,
    pageNumber: link.pageNumber ?? null,
    extractionMethod: method,
  };
}

export function serializeEvidenceRef(
  ref: KnowledgeEvidenceRef | null | undefined
): string | null {
  if (!ref) return null;
  return JSON.stringify({
    documentId: ref.documentId,
    fieldName: ref.fieldName,
    pageNumber: ref.pageNumber,
    extractionMethod: ref.extractionMethod,
  });
}

export function parseEvidenceRef(
  raw: string | null | undefined
): KnowledgeEvidenceRef | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (typeof o.documentId !== 'string' || typeof o.fieldName !== 'string') {
      return null;
    }
    const method = toProfileMethod(
      typeof o.extractionMethod === 'string' ? o.extractionMethod : null
    );
    if (!method) return null;
    const pageNumber =
      o.pageNumber == null
        ? null
        : typeof o.pageNumber === 'number' &&
            Number.isInteger(o.pageNumber) &&
            o.pageNumber >= 1
          ? o.pageNumber
          : null;
    return {
      documentId: o.documentId,
      fieldName: o.fieldName,
      pageNumber,
      extractionMethod: method,
    };
  } catch {
    return null;
  }
}

/** True when page is explicitly null (unknown) — never invent. */
export function pageNumberIsExplicitlyUnknown(
  pageNumber: number | null | undefined
): boolean {
  return pageNumber == null;
}
