/**
 * Evidence-linked extraction (RUN 2).
 * documentId + 1-based page + fieldName + method + sourceText/position.
 * Stable bbox placeholders for future UI highlight — never invent page refs.
 */

import {
  buildConfidenceFactors,
  deriveFieldReviewStatus,
  extractableFieldKeySchema,
  isUsableForTaxCalc,
  parseExtractionFieldsPayload,
  validateExtractedFieldType,
  type ExtractionMethod,
  type FieldConfidenceFactors,
  type FieldReviewStatus,
} from '@/lib/documents/extraction-schema';
import type { z } from 'zod';

export type ExtractionStatus =
  | 'ok'
  | 'no_text'
  | 'filename_only'
  | 'partial'
  | 'failed';

export type ExtractableFieldKey = z.infer<typeof extractableFieldKeySchema>;

export interface FieldEvidence {
  page: number | null;
  /** Alias for API / jump-to-page (1-based); same as page when known */
  pageNumber?: number | null;
  quote: string;
  sourceText?: string;
  charStart?: number | null;
  charEnd?: number | null;
  source: 'content' | 'filename' | 'inferred';
  extractionMethod?: ExtractionMethod;
  bbox?: {
    pageNumber: number;
    x: number | null;
    y: number | null;
    width: number | null;
    height: number | null;
    unit: 'pdf_point' | 'normalized' | 'unknown';
  } | null;
}

/** Stable evidence link for frontend jump-to-page / future highlight. */
export interface FieldEvidenceLink {
  documentId: string;
  pageNumber: number | null;
  fieldName: string;
  extractionMethod: ExtractionMethod;
  confidence: number;
  userConfirmed: boolean;
  reviewStatus: FieldReviewStatus;
  sourceText: string | null;
  charStart: number | null;
  charEnd: number | null;
  bbox: FieldEvidence['bbox'];
  /** Ready when pageNumber is known — never fake */
  canJumpToPage: boolean;
  href: string;
}

export interface ExtractedField {
  key: ExtractableFieldKey;
  fieldName?: ExtractableFieldKey;
  labelDe: string;
  value: string | number | boolean | null;
  confidence: number;
  reviewStatus: FieldReviewStatus;
  factors?: FieldConfidenceFactors;
  evidence: FieldEvidence | null;
  documentId?: string | null;
  userConfirmed?: boolean;
  correctedValue?: string | number | boolean | null;
  correctedAt?: string | null;
}

export interface ExtractionFieldsPayload {
  status: ExtractionStatus;
  overallConfidence: number;
  fields: ExtractedField[];
  disclaimerDe: string;
  customerGroupHints?: Array<
    | 'grenzgaenger_lohnausweis_quellensteuer'
    | 'immobilien'
    | 'investoren'
    | 'general'
  >;
  extensions?: Record<string, unknown>;
}

export type EvidencePage = {
  page: number;
  text: string;
  /** Real per-page method from extractor — wins over document-level fallback */
  method?: 'pdf_text' | 'ocr' | 'hybrid' | null;
};

const FIELD_LABELS_DE: Record<ExtractableFieldKey, string> = {
  year: 'Steuerjahr',
  taxAmount: 'Betrag (€)',
  category: 'Kategorie',
  taxCategory: 'Steuerart',
  isTaxRelevant: 'Steuerrelevant',
  employmentIncome: 'Bruttoarbeitslohn / Einkünfte',
  summeEinkuenfte: 'Summe der Einkünfte',
  taxWithheld: 'Lohnsteuer',
  kirchensteuer: 'Kirchensteuer',
  solidaritaetszuschlag: 'Solidaritätszuschlag',
  festgesetzteEinkommensteuer: 'Festgesetzte Einkommensteuer',
  vorauszahlungen: 'Vorauszahlungen',
  sonderausgaben: 'Sonderausgaben',
  werbungskosten: 'Werbungskosten',
  erstattungOderNachzahlung: 'Erstattung / Nachzahlung',
  zuVersteuerndesEinkommen: 'Zu versteuerndes Einkommen',
  verspaetungszuschlag: 'Verspätungszuschlag',
  nachzahlungszinsen: 'Nachzahlungszinsen',
  spouseIncome: 'Einkünfte Ehepartner',
  foreignWithholdingTax: 'Ausländische Abzugsteuer',
};

export function isExtractableFieldKey(key: string): key is ExtractableFieldKey {
  return extractableFieldKeySchema.safeParse(key).success;
}

export function splitTextIntoPages(text: string): string[] {
  const trimmed = (text || '').trim();
  if (!trimmed) return [];

  if (trimmed.includes('\f')) {
    return trimmed
      .split(/\f+/)
      .map((p) => p.trim())
      .filter(Boolean);
  }

  const PAGE_SOFT = 3500;
  if (trimmed.length <= PAGE_SOFT) return [trimmed];

  const pages: string[] = [];
  let rest = trimmed;
  while (rest.length > 0) {
    if (rest.length <= PAGE_SOFT) {
      pages.push(rest);
      break;
    }
    let cut = rest.lastIndexOf('\n', PAGE_SOFT);
    if (cut < PAGE_SOFT * 0.5) cut = PAGE_SOFT;
    pages.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trimStart();
  }
  return pages.filter(Boolean);
}

/**
 * Find quote + page. Prefer `pages` with original PDF page numbers when provided.
 * Never invent a page number when the hit is only inferred/filename.
 */
export function findEvidenceInText(
  text: string,
  needle: string | number | boolean | null | undefined,
  fileName?: string,
  pages?: EvidencePage[] | null,
  extractionMethod: ExtractionMethod = 'pdf_text'
): FieldEvidence | null {
  if (needle === null || needle === undefined || needle === '') {
    return null;
  }

  const search =
    typeof needle === 'boolean' ? null : String(needle).trim();

  if (!search || search.length < 2) {
    if (fileName) {
      return {
        page: null,
        pageNumber: null,
        quote: fileName.slice(0, 120),
        sourceText: fileName.slice(0, 120),
        source: 'filename',
        extractionMethod: 'filename',
        bbox: null,
      };
    }
    return null;
  }

  const needleLower = search.toLowerCase();

  const hasAuthoritativePages = Boolean(pages && pages.length > 0);
  const hasFormFeed = text.includes('\f');
  // splitTextIntoPages is ONLY for search windows — never as PDF page numbers
  // unless form-feed or caller-supplied real PDF pages.
  const searchPages: EvidencePage[] = hasAuthoritativePages
    ? pages!.map((p) => ({
        page: p.page,
        text: p.text || '',
        method: p.method,
      }))
    : splitTextIntoPages(text).map((t, i) => ({ page: i + 1, text: t }));

  const pagesAreAuthoritative = hasAuthoritativePages || hasFormFeed;

  for (const p of searchPages) {
    const pageText = p.text;
    const idx = pageText.toLowerCase().indexOf(needleLower);
    if (idx >= 0) {
      const start = Math.max(0, idx - 40);
      const end = Math.min(pageText.length, idx + search.length + 40);
      const quote = pageText.slice(start, end).replace(/\s+/g, ' ').trim();
      // Unknown page → null (do not invent from soft text splits)
      const pageNum = pagesAreAuthoritative ? p.page : null;
      const pageMethod =
        p.method === 'pdf_text' || p.method === 'ocr' || p.method === 'hybrid'
          ? p.method
          : extractionMethod;
      return {
        page: pageNum,
        pageNumber: pageNum,
        quote,
        sourceText: quote,
        charStart: idx,
        charEnd: idx + search.length,
        source: 'content',
        extractionMethod: pageMethod,
        // Coordinates unknown until a layout-aware extractor exists
        bbox:
          pageNum != null
            ? {
                pageNumber: pageNum,
                x: null,
                y: null,
                width: null,
                height: null,
                unit: 'unknown' as const,
              }
            : null,
      };
    }
  }

  if (typeof needle === 'number') {
    const variants = [
      needle.toFixed(2).replace('.', ','),
      needle.toLocaleString('de-DE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
      String(Math.round(needle)),
    ];
    for (const v of variants) {
      const found = findEvidenceInText(
        text,
        v,
        fileName,
        pages,
        extractionMethod
      );
      if (found?.source === 'content') return found;
    }
  }

  if (fileName && fileName.includes(search)) {
    return {
      page: null,
      pageNumber: null,
      quote: fileName.slice(0, 120),
      sourceText: fileName.slice(0, 120),
      source: 'filename',
      extractionMethod: 'filename',
      bbox: null,
    };
  }

  if (fileName) {
    return {
      page: null,
      pageNumber: null,
      quote: fileName.slice(0, 120),
      sourceText: fileName.slice(0, 120),
      source: 'inferred',
      extractionMethod: 'inferred',
      bbox: null,
    };
  }

  return {
    page: null,
    pageNumber: null,
    quote: search.slice(0, 80),
    sourceText: search.slice(0, 80),
    source: 'inferred',
    extractionMethod: 'inferred',
    bbox: null,
  };
}

function clampConfidence(n: number): number {
  if (!Number.isFinite(n)) return 0.4;
  return Math.max(0, Math.min(1, Math.round(n * 100) / 100));
}

export function buildJumpToPageLink(input: {
  documentId: string;
  fieldName: string;
  confidence: number;
  userConfirmed?: boolean;
  reviewStatus: FieldReviewStatus;
  evidence: FieldEvidence | null;
  extractionMethod?: ExtractionMethod;
}): FieldEvidenceLink {
  const pageNumber =
    input.evidence?.pageNumber ?? input.evidence?.page ?? null;
  const method =
    input.evidence?.extractionMethod ||
    input.extractionMethod ||
    'pdf_text';
  const params = new URLSearchParams();
  params.set('field', input.fieldName);
  if (pageNumber != null) params.set('page', String(pageNumber));
  return {
    documentId: input.documentId,
    pageNumber,
    fieldName: input.fieldName,
    extractionMethod: method,
    confidence: input.confidence,
    userConfirmed: input.userConfirmed === true,
    reviewStatus: input.reviewStatus,
    sourceText: input.evidence?.sourceText || input.evidence?.quote || null,
    charStart: input.evidence?.charStart ?? null,
    charEnd: input.evidence?.charEnd ?? null,
    bbox: input.evidence?.bbox ?? null,
    canJumpToPage: pageNumber != null,
    href: `/documents/${input.documentId}?${params.toString()}`,
  };
}

export function buildEvidenceLinksForPayload(
  documentId: string,
  payload: ExtractionFieldsPayload
): FieldEvidenceLink[] {
  return payload.fields.map((f) =>
    buildJumpToPageLink({
      documentId,
      fieldName: f.fieldName || f.key,
      confidence: f.confidence,
      userConfirmed: f.userConfirmed,
      reviewStatus: f.reviewStatus,
      evidence: f.evidence,
    })
  );
}

/**
 * Build per-field confidence + evidence from analysis + source text.
 * When no text was extracted, status is no_text / filename_only — never "ok".
 */
export function buildExtractionFields(input: {
  fileName: string;
  extractedText?: string | null;
  /** Real PDF pages only — never soft-split indices as page numbers */
  pages?: EvidencePage[] | null;
  documentId?: string | null;
  year?: number | null;
  taxAmount?: number | null;
  category?: string | null;
  taxCategory?: string | null;
  isTaxRelevant?: boolean;
  overallConfidence?: number | null;
  sortMethod?: 'ai' | 'rules';
  /** pdf_text | ocr | hybrid — must match how text was obtained */
  extractionMethod?: ExtractionMethod;
  ocrQuality?: number | null;
  modelConfidence?: number | null;
  bescheidAmounts?: Array<{
    key: ExtractableFieldKey | string;
    labelDe?: string;
    value: number | null;
  }>;
}): ExtractionFieldsPayload {
  const text =
    (input.extractedText || '').trim() ||
    (input.pages || [])
      .map((p) => p.text)
      .filter(Boolean)
      .join('\n\n')
      .trim();
  const hasText = text.length > 0;
  const overall = clampConfidence(
    input.overallConfidence ?? (hasText ? 0.7 : 0.45)
  );
  // Document-level fallback only when page has no method; do not invent hybrid
  const method: ExtractionMethod = input.extractionMethod || 'pdf_text';

  let status: ExtractionStatus;
  if (!hasText) {
    status = 'filename_only';
  } else if (text.length < 40) {
    status = 'partial';
  } else {
    status = 'ok';
  }

  const effectiveOverall =
    status === 'ok' ? overall : clampConfidence(Math.min(overall, 0.55));

  const fieldBase = (
    key: ExtractableFieldKey,
    value: ExtractedField['value'],
    confAdj: number,
    labelDe?: string
  ): ExtractedField => {
    const evidence = findEvidenceInText(
      text,
      value,
      input.fileName,
      input.pages,
      method
    );
    let confidence = clampConfidence(effectiveOverall * confAdj);
    if (!hasText) {
      confidence = clampConfidence(Math.min(confidence, 0.5));
    } else if (evidence?.source === 'content') {
      confidence = clampConfidence(Math.min(1, confidence + 0.08));
    } else if (evidence?.source === 'filename') {
      confidence = clampConfidence(Math.min(confidence, 0.62));
    } else if (value == null) {
      confidence = clampConfidence(Math.min(confidence, 0.35));
    }

    const evidenceAvailability =
      evidence?.source === 'content'
        ? 'full'
        : evidence
          ? 'partial'
          : 'none';

    const extractionValidation = validateExtractedFieldType(key, value);

    const factors = buildConfidenceFactors({
      modelConfidence: input.modelConfidence ?? input.overallConfidence ?? null,
      ocrQuality: input.ocrQuality ?? null,
      extractionValidation,
      evidenceAvailability,
      userConfirmation: false,
    });

    const reviewStatus = deriveFieldReviewStatus({
      value,
      confidence,
      factors,
      fieldKey: key,
    });

    return {
      key,
      fieldName: key,
      labelDe: labelDe || FIELD_LABELS_DE[key] || key,
      value: value ?? null,
      confidence,
      reviewStatus,
      factors,
      evidence,
      documentId: input.documentId ?? null,
      userConfirmed: false,
    };
  };

  const fields: ExtractedField[] = [
    fieldBase('year', input.year ?? null, 1),
    fieldBase(
      'taxAmount',
      input.taxAmount ?? null,
      input.taxAmount != null ? 0.95 : 0.4
    ),
    fieldBase(
      'category',
      input.category ?? null,
      input.sortMethod === 'ai' ? 0.95 : 0.9
    ),
    fieldBase('taxCategory', input.taxCategory ?? null, 0.85),
    fieldBase('isTaxRelevant', input.isTaxRelevant ?? false, 0.9),
  ];

  if (input.bescheidAmounts?.length) {
    for (const row of input.bescheidAmounts) {
      if (!isExtractableFieldKey(row.key)) continue;
      fields.push(
        fieldBase(
          row.key,
          row.value,
          row.value != null ? 0.85 : 0.3,
          row.labelDe
        )
      );
    }
  }

  const payload: ExtractionFieldsPayload = {
    status: hasText ? status : 'no_text',
    overallConfidence: effectiveOverall,
    fields: fields.slice(0, 40),
    disclaimerDe:
      'Hilfsmittel / KI-Vorschlag — bitte prüfen. Keine Steuerberatung, keine Auto-Abgabe an Mein ELSTER. Modell-Konfidenz allein reicht nicht.',
    customerGroupHints: ['general'],
  };

  const validated = parseExtractionFieldsPayload(payload);
  return (validated as ExtractionFieldsPayload) || payload;
}

export function mergeFieldCorrections(
  payload: ExtractionFieldsPayload,
  corrections: Array<{
    fieldKey: string;
    correctedValue: string;
    createdAt?: string;
  }>
): ExtractionFieldsPayload {
  if (!corrections.length) return payload;
  const byKey = new Map(corrections.map((c) => [c.fieldKey, c]));
  return {
    ...payload,
    fields: payload.fields.map((f) => {
      const c = byKey.get(f.key);
      if (!c) return f;
      let parsed: string | number | boolean = c.correctedValue;
      if (
        f.key === 'year' ||
        f.key === 'taxAmount' ||
        f.key === 'employmentIncome' ||
        f.key === 'summeEinkuenfte' ||
        f.key === 'taxWithheld' ||
        f.key === 'kirchensteuer' ||
        f.key === 'solidaritaetszuschlag' ||
        f.key === 'festgesetzteEinkommensteuer' ||
        f.key === 'vorauszahlungen' ||
        f.key === 'sonderausgaben' ||
        f.key === 'werbungskosten' ||
        f.key === 'erstattungOderNachzahlung' ||
        f.key === 'zuVersteuerndesEinkommen' ||
        f.key === 'verspaetungszuschlag' ||
        f.key === 'nachzahlungszinsen' ||
        f.key === 'spouseIncome' ||
        f.key === 'foreignWithholdingTax'
      ) {
        const n = Number(String(c.correctedValue).replace(',', '.'));
        if (Number.isFinite(n)) parsed = n;
      } else if (f.key === 'isTaxRelevant') {
        parsed = /^(1|true|ja|yes)$/i.test(c.correctedValue);
      }
      const factors = buildConfidenceFactors({
        modelConfidence: f.factors?.modelConfidence ?? f.confidence,
        ocrQuality: f.factors?.ocrQuality ?? null,
        extractionValidation: 'pass',
        evidenceAvailability: f.factors?.evidenceAvailability ?? 'partial',
        userConfirmation: true,
      });
      return {
        ...f,
        correctedValue: parsed,
        correctedAt: c.createdAt || null,
        userConfirmed: true,
        reviewStatus: 'confirmed' as const,
        factors,
      };
    }),
  };
}

export function fieldsUsableForTaxCalc(
  payload: ExtractionFieldsPayload
): ExtractedField[] {
  return payload.fields.filter((f) =>
    isUsableForTaxCalc({
      value: f.correctedValue !== undefined ? f.correctedValue : f.value,
      confidence: f.confidence,
      reviewStatus: f.reviewStatus,
      factors: f.factors,
      userConfirmed: f.userConfirmed,
    })
  );
}

export function parseExtractionFromStored(
  extractedData: unknown
): ExtractionFieldsPayload | null {
  if (!extractedData) return null;
  // Lazy import avoids circular deps with extracted-data-store → field types
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { revealExtractedData } = require('@/lib/documents/extracted-data-store') as {
    revealExtractedData: (raw: unknown) => Record<string, unknown>;
  };
  const obj = revealExtractedData(extractedData);
  if (!obj || typeof obj !== 'object') return null;

  const nested = obj.extractedData as Record<string, unknown> | undefined;
  const candidate =
    obj.extraction ??
    nested?.extraction ??
    null;

  const strict = parseExtractionFieldsPayload(candidate);
  if (strict) return strict as ExtractionFieldsPayload;

  const extraction = candidate as ExtractionFieldsPayload | undefined;
  if (extraction?.fields && Array.isArray(extraction.fields)) {
    const repaired = parseExtractionFieldsPayload(extraction);
    return (repaired as ExtractionFieldsPayload) || extraction;
  }
  return null;
}
