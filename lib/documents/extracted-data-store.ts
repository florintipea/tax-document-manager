/**
 * RUN 2.1 P0-1 — Secure persistence of DocumentAnalysis / extractedData.
 *
 * Versioned split:
 * - v2 meta: technical / non-sensitive (status, page counts, methods, processing)
 * - v2 protected: encrypted sensitive payload (raw text, amounts, evidence quotes, pages)
 *
 * Legacy v1 plaintext JSON remains readable (backward compatible).
 * Authorized APIs decrypt via revealExtractedData().
 */

import { protectPiiField, revealPiiField } from '@/lib/security/field-crypto';
import type { PageExtractionStatus } from '@/lib/documents/page-extraction-status';

export const EXTRACTED_DATA_STORE_VERSION = 2 as const;

/** Keys treated as sensitive when present at the analysis root / nested bags. */
const SENSITIVE_ROOT_KEYS = [
  'extractedText',
  'pages',
  'extraction',
  'bescheidImportPreview',
  'bescheidAmounts',
  'plausibilityFlags',
  'taxAmount',
  'year',
  'category',
  'taxCategory',
  'suggestions',
  'tags',
] as const;

export type ExtractedDataMeta = {
  storeVersion: typeof EXTRACTED_DATA_STORE_VERSION;
  extractionStatus?: string | null;
  documentFullyProcessed?: boolean;
  pageCount?: number | null;
  pagesProcessed?: number | null;
  ocrPageLimit?: number | null;
  truncatedByPages?: boolean;
  extractionMethod?: string | null;
  sortMethod?: string | null;
  yearNeedsReview?: boolean;
  isTaxRelevant?: boolean;
  confidence?: number | null;
  fileEncryptedAtRest?: boolean;
  processing?: unknown;
  ocrPartial?: unknown;
  pageStatuses?: PageExtractionStatus[] | null;
  taxRelevance?: unknown;
  protectedPresent: boolean;
};

export type ProtectedExtractedPayload = Record<string, unknown>;

export type StoredExtractedDataV2 = {
  storeVersion: typeof EXTRACTED_DATA_STORE_VERSION;
  meta: ExtractedDataMeta;
  /** Encrypted JSON blob (pii:v1:… / enc:…) — never plaintext sensitive fields */
  protected: string | null;
};

export type RevealedExtractedData = Record<string, unknown> & {
  storeVersion?: number;
  meta?: ExtractedDataMeta;
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function stripSensitiveForMeta(root: Record<string, unknown>): ExtractedDataMeta {
  const extractedDataBag = isPlainObject(root.extractedData)
    ? root.extractedData
    : null;

  const processing =
    root.processing ?? extractedDataBag?.processing ?? undefined;
  // Never put ocrPartial page text into plaintext meta — only a cursor flag
  const hasOcrPartial =
    root.ocrPartial != null || extractedDataBag?.ocrPartial != null;
  const pageStatuses = (root.pageStatuses ??
    extractedDataBag?.pageStatuses) as PageExtractionStatus[] | null | undefined;

  return {
    storeVersion: EXTRACTED_DATA_STORE_VERSION,
    extractionStatus:
      (typeof root.extractionStatus === 'string'
        ? root.extractionStatus
        : null) ??
      (typeof extractedDataBag?.extractionStatus === 'string'
        ? extractedDataBag.extractionStatus
        : null),
    documentFullyProcessed:
      typeof root.documentFullyProcessed === 'boolean'
        ? root.documentFullyProcessed
        : typeof extractedDataBag?.documentFullyProcessed === 'boolean'
          ? extractedDataBag.documentFullyProcessed
          : undefined,
    pageCount:
      typeof root.pageCount === 'number'
        ? root.pageCount
        : typeof extractedDataBag?.pageCount === 'number'
          ? extractedDataBag.pageCount
          : null,
    pagesProcessed:
      typeof root.pagesProcessed === 'number'
        ? root.pagesProcessed
        : typeof extractedDataBag?.pagesProcessed === 'number'
          ? extractedDataBag.pagesProcessed
          : null,
    ocrPageLimit:
      typeof root.ocrPageLimit === 'number'
        ? root.ocrPageLimit
        : typeof extractedDataBag?.ocrPageLimit === 'number'
          ? extractedDataBag.ocrPageLimit
          : null,
    truncatedByPages:
      typeof root.truncatedByPages === 'boolean'
        ? root.truncatedByPages
        : typeof extractedDataBag?.truncatedByPages === 'boolean'
          ? extractedDataBag.truncatedByPages
          : undefined,
    extractionMethod:
      (typeof root.extractionMethod === 'string'
        ? root.extractionMethod
        : null) ??
      (typeof extractedDataBag?.extractionMethod === 'string'
        ? extractedDataBag.extractionMethod
        : null),
    sortMethod:
      (typeof root.sortMethod === 'string' ? root.sortMethod : null) ??
      (typeof extractedDataBag?.sortMethod === 'string'
        ? extractedDataBag.sortMethod
        : null),
    yearNeedsReview:
      root.yearNeedsReview === true ||
      extractedDataBag?.yearNeedsReview === true,
    isTaxRelevant:
      typeof root.isTaxRelevant === 'boolean'
        ? root.isTaxRelevant
        : typeof extractedDataBag?.isTaxRelevant === 'boolean'
          ? (extractedDataBag.isTaxRelevant as boolean)
          : undefined,
    confidence:
      typeof root.confidence === 'number'
        ? root.confidence
        : typeof root.aiConfidence === 'number'
          ? root.aiConfidence
          : null,
    fileEncryptedAtRest:
      root.fileEncryptedAtRest === true ||
      extractedDataBag?.fileEncryptedAtRest === true,
    processing,
    // Flag only — full ocrPartial lives in protected payload
    ocrPartial: hasOcrPartial ? { present: true } : undefined,
    pageStatuses: pageStatuses ?? null,
    taxRelevance: root.taxRelevance ?? extractedDataBag?.taxRelevance,
    protectedPresent: true,
  };
}

function collectProtectedPayload(
  root: Record<string, unknown>
): ProtectedExtractedPayload {
  const out: ProtectedExtractedPayload = {};

  for (const key of SENSITIVE_ROOT_KEYS) {
    if (key in root && root[key] !== undefined) {
      out[key] = root[key];
    }
  }
  // OCR resume cursor includes page text — always protected
  if (root.ocrPartial !== undefined) {
    out.ocrPartial = root.ocrPartial;
  }

  // Nested analysis bag often holds the sensitive bits
  if (isPlainObject(root.extractedData)) {
    const nested: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(root.extractedData)) {
      if (
        k === 'processing' ||
        k === 'ocrPartial' ||
        k === 'pageStatuses' ||
        k === 'fileEncryptedAtRest' ||
        k === 'taxRelevance' ||
        k === 'documentFullyProcessed' ||
        k === 'pageCount' ||
        k === 'pagesProcessed' ||
        k === 'ocrPageLimit' ||
        k === 'truncatedByPages' ||
        k === 'extractionMethod' ||
        k === 'extractionStatus' ||
        k === 'sortMethod' ||
        k === 'yearNeedsReview'
      ) {
        continue;
      }
      nested[k] = v;
    }
    if (Object.keys(nested).length) {
      out.extractedData = nested;
    }
  }

  // Top-level non-meta leftovers that look sensitive
  for (const [k, v] of Object.entries(root)) {
    if (k === 'meta' || k === 'protected' || k === 'storeVersion') continue;
    if (SENSITIVE_ROOT_KEYS.includes(k as (typeof SENSITIVE_ROOT_KEYS)[number])) {
      continue;
    }
    if (
      k === 'processing' ||
      k === 'ocrPartial' ||
      k === 'pageStatuses' ||
      k === 'extractionStatus' ||
      k === 'documentFullyProcessed' ||
      k === 'pageCount' ||
      k === 'pagesProcessed' ||
      k === 'ocrPageLimit' ||
      k === 'truncatedByPages' ||
      k === 'extractionMethod' ||
      k === 'sortMethod' ||
      k === 'yearNeedsReview' ||
      k === 'isTaxRelevant' ||
      k === 'confidence' ||
      k === 'aiConfidence' ||
      k === 'fileEncryptedAtRest' ||
      k === 'taxRelevance' ||
      k === 'extractedData'
    ) {
      continue;
    }
    // Unknown keys go into protected to avoid accidental plaintext PII
    out[k] = v;
  }

  return out;
}

/**
 * Serialize analysis for Document.extractedData column.
 * Sensitive content is encrypted; meta stays readable for queues / UI status.
 */
export function serializeExtractedDataForStore(
  analysis: Record<string, unknown>
): string {
  const meta = stripSensitiveForMeta(analysis);
  const protectedPayload = collectProtectedPayload(analysis);
  let protectedBlob: string | null = null;
  if (Object.keys(protectedPayload).length > 0) {
    protectedBlob = protectPiiField(JSON.stringify(protectedPayload));
  }
  const stored: StoredExtractedDataV2 = {
    storeVersion: EXTRACTED_DATA_STORE_VERSION,
    meta: {
      ...meta,
      protectedPresent: Boolean(protectedBlob),
    },
    protected: protectedBlob,
  };
  return JSON.stringify(stored);
}

/**
 * Detect whether a JSON string/object still contains obvious plaintext
 * sensitive extraction content (for tests / log hygiene).
 */
export function containsPlaintextSensitiveExtract(raw: unknown): boolean {
  let text: string;
  if (typeof raw === 'string') {
    text = raw;
  } else if (raw == null) {
    return false;
  } else {
    try {
      text = JSON.stringify(raw);
    } catch {
      return false;
    }
  }
  // Heuristics: evidence quotes / page text / EUR amounts in clear JSON
  if (/"quote"\s*:\s*"[^"]{8,}"/.test(text)) return true;
  if (/"sourceText"\s*:\s*"[^"]{8,}"/.test(text)) return true;
  if (/"pages"\s*:\s*\[\s*\{\s*"page"/.test(text) && /"text"\s*:\s*"/.test(text)) {
    return true;
  }
  if (/"extractedText"\s*:\s*"[^"]{20,}"/.test(text)) return true;
  if (/"bescheidAmounts"\s*:\s*\[/.test(text)) return true;
  return false;
}

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Reveal stored extractedData for authorized server paths.
 * Legacy v1 plaintext returns as-is; v2 decrypts protected payload and merges.
 */
export function revealExtractedData(
  raw: unknown
): RevealedExtractedData {
  const obj = parseJsonObject(raw);
  if (!obj) return {};

  // v2 secure store
  if (
    obj.storeVersion === EXTRACTED_DATA_STORE_VERSION &&
    isPlainObject(obj.meta)
  ) {
    const meta = obj.meta as ExtractedDataMeta;
    let protectedObj: Record<string, unknown> = {};
    if (typeof obj.protected === 'string' && obj.protected.trim()) {
      const revealed = revealPiiField(obj.protected);
      if (revealed) {
        try {
          const parsed = JSON.parse(revealed);
          if (isPlainObject(parsed)) protectedObj = parsed;
        } catch {
          protectedObj = {};
        }
      }
    }

    const metaOcr = meta.ocrPartial;
    const metaOcrIsFlagOnly =
      metaOcr &&
      typeof metaOcr === 'object' &&
      !Array.isArray(metaOcr) &&
      (metaOcr as { present?: boolean }).present === true &&
      !('version' in (metaOcr as object));

    const merged: RevealedExtractedData = {
      ...protectedObj,
      storeVersion: EXTRACTED_DATA_STORE_VERSION,
      meta,
      processing: meta.processing ?? protectedObj.processing,
      ocrPartial: metaOcrIsFlagOnly
        ? protectedObj.ocrPartial
        : metaOcr !== undefined
          ? metaOcr
          : protectedObj.ocrPartial,
      pageStatuses: meta.pageStatuses ?? protectedObj.pageStatuses,
      extractionStatus:
        meta.extractionStatus ?? protectedObj.extractionStatus,
      documentFullyProcessed: meta.documentFullyProcessed,
      pageCount: meta.pageCount ?? protectedObj.pageCount,
      pagesProcessed: meta.pagesProcessed ?? protectedObj.pagesProcessed,
      ocrPageLimit: meta.ocrPageLimit ?? protectedObj.ocrPageLimit,
      truncatedByPages: meta.truncatedByPages,
      extractionMethod: meta.extractionMethod,
      sortMethod: meta.sortMethod,
      yearNeedsReview: meta.yearNeedsReview,
      isTaxRelevant: meta.isTaxRelevant,
      confidence: meta.confidence,
      fileEncryptedAtRest: meta.fileEncryptedAtRest,
      taxRelevance: meta.taxRelevance ?? protectedObj.taxRelevance,
    };

    // Ensure nested extractedData bag exists for legacy readers
    if (!isPlainObject(merged.extractedData)) {
      merged.extractedData = {};
    }
    const bag = merged.extractedData as Record<string, unknown>;
    if (meta.processing && bag.processing === undefined) {
      bag.processing = meta.processing;
    }
    if (meta.pageStatuses && bag.pageStatuses === undefined) {
      bag.pageStatuses = meta.pageStatuses;
    }
    if (
      meta.documentFullyProcessed !== undefined &&
      bag.documentFullyProcessed === undefined
    ) {
      bag.documentFullyProcessed = meta.documentFullyProcessed;
    }

    return merged;
  }

  // Legacy v1 — plaintext DocumentAnalysis JSON
  return { ...obj, storeVersion: 1 };
}

/** Meta-only read without decrypt (queues, heartbeats, OCR cursor). */
export function readExtractedDataMeta(
  raw: unknown
): ExtractedDataMeta | null {
  const obj = parseJsonObject(raw);
  if (!obj) return null;
  if (
    obj.storeVersion === EXTRACTED_DATA_STORE_VERSION &&
    isPlainObject(obj.meta)
  ) {
    return obj.meta as ExtractedDataMeta;
  }
  // Legacy: synthesize meta from plaintext
  return stripSensitiveForMeta(obj);
}

/**
 * Merge technical updates (processing / ocrPartial) into stored blob
 * without decrypting the protected payload when possible.
 * ocrPartial page text is encrypted into protected — never left plaintext in meta.
 */
export function patchExtractedDataMeta(
  existingRaw: unknown,
  patch: Partial<ExtractedDataMeta> & Record<string, unknown>
): string {
  const obj = parseJsonObject(existingRaw);
  const revealed = revealExtractedData(existingRaw);

  // If patch carries ocrPartial with page text, fold into protected payload
  if ('ocrPartial' in patch && patch.ocrPartial != null) {
    const merged: Record<string, unknown> = {
      ...revealed,
      ...patch,
      ocrPartial: patch.ocrPartial,
      processing: patch.processing ?? revealed.processing,
      pageStatuses: patch.pageStatuses ?? revealed.pageStatuses,
      documentFullyProcessed:
        patch.documentFullyProcessed ?? revealed.documentFullyProcessed,
    };
    return serializeExtractedDataForStore(merged);
  }

  if (
    obj &&
    obj.storeVersion === EXTRACTED_DATA_STORE_VERSION &&
    isPlainObject(obj.meta)
  ) {
    const meta: ExtractedDataMeta = {
      ...(obj.meta as ExtractedDataMeta),
      storeVersion: EXTRACTED_DATA_STORE_VERSION,
      protectedPresent: Boolean(obj.protected),
    };
    if ('processing' in patch) meta.processing = patch.processing;
    if ('pageStatuses' in patch) {
      meta.pageStatuses = patch.pageStatuses as PageExtractionStatus[] | null;
    }
    if ('documentFullyProcessed' in patch) {
      meta.documentFullyProcessed = patch.documentFullyProcessed;
    }
    if ('pageCount' in patch) meta.pageCount = patch.pageCount as number | null;
    if ('pagesProcessed' in patch) {
      meta.pagesProcessed = patch.pagesProcessed as number | null;
    }
    if ('extractionStatus' in patch) {
      meta.extractionStatus = patch.extractionStatus as string | null;
    }
    if ('extractionMethod' in patch) {
      meta.extractionMethod = patch.extractionMethod as string | null;
    }
    // Clear cursor without pages
    if ('ocrPartial' in patch && patch.ocrPartial === undefined) {
      meta.ocrPartial = undefined;
    }
    const stored: StoredExtractedDataV2 = {
      storeVersion: EXTRACTED_DATA_STORE_VERSION,
      meta,
      protected: typeof obj.protected === 'string' ? obj.protected : null,
    };
    return JSON.stringify(stored);
  }

  // Legacy or empty: merge plaintext then re-serialize securely when we have body
  const legacy = obj ? { ...obj, ...patch } : { ...patch };
  if (containsPlaintextSensitiveExtract(legacy) || legacy.ocrPartial) {
    return serializeExtractedDataForStore(legacy);
  }
  const meta = stripSensitiveForMeta(legacy);
  const stored: StoredExtractedDataV2 = {
    storeVersion: EXTRACTED_DATA_STORE_VERSION,
    meta: {
      ...meta,
      processing: patch.processing ?? meta.processing,
      pageStatuses:
        (patch.pageStatuses as PageExtractionStatus[] | null | undefined) ??
        meta.pageStatuses,
      protectedPresent: false,
    },
    protected: null,
  };
  return JSON.stringify(stored);
}

/** Safe for logs — never includes protected plaintext. */
export function summarizeExtractedDataForLog(raw: unknown): string {
  const meta = readExtractedDataMeta(raw);
  if (!meta) return '[extractedData:empty]';
  return JSON.stringify({
    storeVersion: meta.storeVersion,
    extractionStatus: meta.extractionStatus,
    documentFullyProcessed: meta.documentFullyProcessed,
    pageCount: meta.pageCount,
    pagesProcessed: meta.pagesProcessed,
    protectedPresent: meta.protectedPresent,
    processingPhase:
      isPlainObject(meta.processing) &&
      typeof meta.processing.phase === 'string'
        ? meta.processing.phase
        : null,
  });
}
