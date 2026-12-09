/**
 * Evidence-linked extraction fields (Phase 2).
 * Best-effort quote + original PDF page numbers — Hilfsmittel, no bbox OCR.
 * Unified with Zod schema in extraction-schema.ts (no invented tax data).
 */

import {
  extractableFieldKeySchema,
  parseExtractionFieldsPayload,
} from '@/lib/documents/extraction-schema';
import type { z } from 'zod';

export type ExtractionStatus =
  | 'ok'
  | 'no_text'
  | 'filename_only'
  | 'partial'
  | 'failed';

/** Keep in sync with extractableFieldKeySchema */
export type ExtractableFieldKey = z.infer<typeof extractableFieldKeySchema>;

export interface FieldEvidence {
  /** 1-based original PDF page when known */
  page: number | null;
  /** Short quote from the document (or filename) */
  quote: string;
  /** Character offset in the page/analyzed text (best-effort) */
  charStart?: number | null;
  charEnd?: number | null;
  source: 'content' | 'filename' | 'inferred';
}

export interface ExtractedField {
  key: ExtractableFieldKey;
  labelDe: string;
  value: string | number | boolean | null;
  confidence: number;
  evidence: FieldEvidence | null;
  /** User-corrected value if any (not auto ground truth) */
  correctedValue?: string | number | boolean | null;
  correctedAt?: string | null;
}

export interface ExtractionFieldsPayload {
  status: ExtractionStatus;
  overallConfidence: number;
  fields: ExtractedField[];
  /** Fair claim for UI */
  disclaimerDe: string;
}

export type EvidencePage = { page: number; text: string };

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

/** Split plain text into page chunks (form-feed or heuristic ~3500 chars). */
export function splitTextIntoPages(text: string): string[] {
  const trimmed = (text || '').trim();
  if (!trimmed) return [];

  if (trimmed.includes('\f')) {
    return trimmed
      .split(/\f+/)
      .map((p) => p.trim())
      .filter(Boolean);
  }

  // Heuristic: soft page breaks every ~3500 chars at newline boundaries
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
 */
export function findEvidenceInText(
  text: string,
  needle: string | number | boolean | null | undefined,
  fileName?: string,
  pages?: EvidencePage[] | null
): FieldEvidence | null {
  if (needle === null || needle === undefined || needle === '') {
    return null;
  }

  const search =
    typeof needle === 'boolean'
      ? null
      : String(needle).trim();

  if (!search || search.length < 2) {
    if (fileName) {
      return {
        page: null,
        quote: fileName.slice(0, 120),
        source: 'filename',
      };
    }
    return null;
  }

  const needleLower = search.toLowerCase();

  const searchPages: EvidencePage[] =
    pages && pages.length > 0
      ? pages.map((p) => ({ page: p.page, text: p.text || '' }))
      : splitTextIntoPages(text).map((t, i) => ({ page: i + 1, text: t }));

  for (const p of searchPages) {
    const pageText = p.text;
    const idx = pageText.toLowerCase().indexOf(needleLower);
    if (idx >= 0) {
      const start = Math.max(0, idx - 40);
      const end = Math.min(pageText.length, idx + search.length + 40);
      return {
        page: p.page,
        quote: pageText.slice(start, end).replace(/\s+/g, ' ').trim(),
        charStart: idx,
        charEnd: idx + search.length,
        source: 'content',
      };
    }
  }

  // Amount variants: German decimal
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
      const found = findEvidenceInText(text, v, fileName, pages);
      if (found?.source === 'content') return found;
    }
  }

  // Year in filename
  if (fileName && fileName.includes(search)) {
    return {
      page: null,
      quote: fileName.slice(0, 120),
      source: 'filename',
    };
  }

  if (fileName) {
    return {
      page: null,
      quote: fileName.slice(0, 120),
      source: 'inferred',
    };
  }

  return {
    page: null,
    quote: search.slice(0, 80),
    source: 'inferred',
  };
}

function clampConfidence(n: number): number {
  if (!Number.isFinite(n)) return 0.4;
  return Math.max(0, Math.min(1, Math.round(n * 100) / 100));
}

/**
 * Build per-field confidence + evidence from analysis + source text.
 * When no text was extracted, status is no_text / filename_only — never "ok".
 */
export function buildExtractionFields(input: {
  fileName: string;
  extractedText?: string | null;
  /** Original PDF pages — preferred for evidence page numbers */
  pages?: EvidencePage[] | null;
  year?: number | null;
  taxAmount?: number | null;
  category?: string | null;
  taxCategory?: string | null;
  isTaxRelevant?: boolean;
  overallConfidence?: number | null;
  sortMethod?: 'ai' | 'rules';
  /** Bescheid line amounts — show found values; null only when truly missing */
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

  let status: ExtractionStatus;
  if (!hasText) {
    status = 'filename_only';
  } else if (text.length < 40) {
    status = 'partial';
  } else {
    status = 'ok';
  }

  // Without content, overall confidence must not look like a successful content analysis
  const effectiveOverall =
    status === 'ok' ? overall : clampConfidence(Math.min(overall, 0.55));

  const fieldBase = (
    key: ExtractableFieldKey,
    value: ExtractedField['value'],
    confAdj: number,
    labelDe?: string
  ) => {
    const evidence = findEvidenceInText(
      text,
      value,
      input.fileName,
      input.pages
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
    return {
      key,
      labelDe: labelDe || FIELD_LABELS_DE[key] || key,
      value: value ?? null,
      confidence,
      evidence,
    } satisfies ExtractedField;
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
    fields: fields.slice(0, 30),
    disclaimerDe:
      'Hilfsmittel / KI-Vorschlag — bitte prüfen. Keine Steuerberatung, keine Auto-Abgabe an Mein ELSTER.',
  };

  // Enforce unified Zod schema — drop invalid shapes rather than invent data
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
      return {
        ...f,
        correctedValue: parsed,
        correctedAt: c.createdAt || null,
      };
    }),
  };
}

export function parseExtractionFromStored(
  extractedData: unknown
): ExtractionFieldsPayload | null {
  if (!extractedData) return null;
  let obj: Record<string, unknown>;
  if (typeof extractedData === 'string') {
    try {
      obj = JSON.parse(extractedData);
    } catch {
      return null;
    }
  } else if (typeof extractedData === 'object') {
    obj = extractedData as Record<string, unknown>;
  } else {
    return null;
  }

  const strict = parseExtractionFieldsPayload(obj.extraction);
  if (strict) return strict as ExtractionFieldsPayload;

  // Legacy loose payloads (pre-2.1)
  const extraction = obj.extraction as ExtractionFieldsPayload | undefined;
  if (extraction?.fields && Array.isArray(extraction.fields)) {
    return extraction;
  }
  return null;
}
