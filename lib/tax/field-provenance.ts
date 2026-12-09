/**
 * Feld-Provenienz für Steuerprofil / Bescheid-Import.
 *
 * 3 Zustände:
 * 1. extracted      — im Dokument erkannt (nur Preview, noch nicht geschrieben)
 * 2. pending_review — übernommen, lokal nutzbar, „zur Prüfung“ (nicht exportfähig)
 * 3. user_confirmed — vom Nutzer bestätigt → darf in ELSTER-/Berater-Pakete
 *
 * Felder bleiben immer editierbar. Ungeprüfte Werte bleiben lokal.
 */

export const FIELD_PROVENANCE_STATUSES = [
  'extracted',
  'pending_review',
  'user_confirmed',
] as const;

export type FieldProvenanceStatus = (typeof FIELD_PROVENANCE_STATUSES)[number];

export type FieldProvenanceSource =
  | 'prior_bescheid'
  | 'document'
  | 'ai'
  | 'user';

export type FieldTrustLevel = 'low' | 'medium' | 'high';

export interface ProfileFieldProvenance {
  /** Canonical trust state */
  status: FieldProvenanceStatus;
  /** Legacy / UI: true unless user_confirmed */
  needsReview: boolean;
  confidence?: number;
  source?: FieldProvenanceSource;
  /** Tax year this fact refers to (when known) */
  year?: number;
  /** Soft trust band derived from confidence / confirmation */
  trust?: FieldTrustLevel;
  importedAt?: string;
  confirmedAt?: string;
  /** Soft: OCR/AI uncertain but still imported */
  relevanceUnclear?: boolean;
}

export type ProfileFieldMetaMap = Record<string, ProfileFieldProvenance>;

export const PENDING_REVIEW_NOTICE_DE =
  'Zur Prüfung — aus Dokument übernommen, noch nicht für ELSTER/Berater-Export bestätigt';

export const USER_CONFIRMED_NOTICE_DE =
  'Bestätigt — darf in ELSTER-Checkliste / Berater-Paket';

export const PROVENANCE_FLOW_DE =
  'Ablauf: erkannt → übernommen (zur Prüfung) → von dir bestätigt → erst dann Export/ELSTER-Paket. Ungeprüft bleibt nur lokal. Felder sind immer editierbar.';

/** Normalize legacy meta (source/needsReview only) into status-aware provenance. */
export function normalizeProvenanceEntry(
  raw: unknown
): ProfileFieldProvenance | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;

  let status: FieldProvenanceStatus | null = null;
  if (
    o.status === 'extracted' ||
    o.status === 'pending_review' ||
    o.status === 'user_confirmed'
  ) {
    status = o.status;
  } else if (o.source === 'user' && o.needsReview === false) {
    status = 'user_confirmed';
  } else if (o.source === 'user') {
    // Manual edit without explicit confirm still counts as confirmed (user owns the value)
    status = 'user_confirmed';
  } else if (
    o.source === 'prior_bescheid' ||
    o.source === 'ai' ||
    o.source === 'document' ||
    o.needsReview === true
  ) {
    status = 'pending_review';
  } else if (typeof o.confidence === 'number') {
    status = 'pending_review';
  }

  if (!status) return null;

  const source =
    o.source === 'prior_bescheid' ||
    o.source === 'document' ||
    o.source === 'ai' ||
    o.source === 'user'
      ? o.source
      : status === 'user_confirmed'
        ? 'user'
        : 'prior_bescheid';

  const confidence =
    typeof o.confidence === 'number' && Number.isFinite(o.confidence)
      ? o.confidence
      : undefined;
  const year =
    typeof o.year === 'number' && Number.isFinite(o.year)
      ? Math.trunc(o.year)
      : undefined;
  const trust =
    o.trust === 'low' || o.trust === 'medium' || o.trust === 'high'
      ? o.trust
      : deriveTrustLevel(status, confidence);

  return {
    status,
    needsReview: status !== 'user_confirmed',
    confidence,
    source,
    year,
    trust,
    importedAt: typeof o.importedAt === 'string' ? o.importedAt : undefined,
    confirmedAt: typeof o.confirmedAt === 'string' ? o.confirmedAt : undefined,
    relevanceUnclear: o.relevanceUnclear === true,
  };
}

export function deriveTrustLevel(
  status: FieldProvenanceStatus,
  confidence?: number
): FieldTrustLevel {
  if (status === 'user_confirmed') return 'high';
  if (status === 'extracted') return 'low';
  if (confidence != null && confidence >= 0.75) return 'medium';
  if (confidence != null && confidence < 0.45) return 'low';
  return 'medium';
}

/**
 * Facts layer guard: never blindly overwrite user-confirmed values.
 * pending_review / extracted / missing may be refreshed from imports.
 */
export function shouldOverwriteField(
  meta: ProfileFieldMetaMap,
  key: string
): boolean {
  return !isUserConfirmedField(meta, key);
}

export function parseProfileFieldMeta(
  raw: string | null | undefined
): ProfileFieldMetaMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const obj = parsed as Record<string, unknown>;
    const flat =
      obj.fieldMeta && typeof obj.fieldMeta === 'object' && !Array.isArray(obj.fieldMeta)
        ? (obj.fieldMeta as Record<string, unknown>)
        : obj;

    const out: ProfileFieldMetaMap = {};
    for (const [key, val] of Object.entries(flat)) {
      if (key === 'fields' || key === 'fieldMeta') continue;
      const n = normalizeProvenanceEntry(val);
      if (n) out[key] = n;
    }
    return out;
  } catch {
    return {};
  }
}

export function isUserConfirmedField(
  meta: ProfileFieldMetaMap,
  key: string
): boolean {
  const e = meta[key];
  if (!e) return false;
  return e.status === 'user_confirmed' || e.source === 'user';
}

export function isExportEligibleField(
  meta: ProfileFieldMetaMap,
  key: string
): boolean {
  return isUserConfirmedField(meta, key);
}

export function markPendingReview(
  opts: {
    confidence?: number;
    source?: FieldProvenanceSource;
    relevanceUnclear?: boolean;
    year?: number;
  } = {}
): ProfileFieldProvenance {
  const status = 'pending_review' as const;
  return {
    status,
    needsReview: true,
    confidence: opts.confidence,
    source: opts.source ?? 'prior_bescheid',
    year: opts.year,
    trust: deriveTrustLevel(status, opts.confidence),
    importedAt: new Date().toISOString(),
    relevanceUnclear: opts.relevanceUnclear === true,
  };
}

export function markUserConfirmed(
  prev?: ProfileFieldProvenance | null
): ProfileFieldProvenance {
  return {
    status: 'user_confirmed',
    needsReview: false,
    confidence: prev?.confidence ?? 1,
    source: 'user',
    year: prev?.year,
    trust: 'high',
    importedAt: prev?.importedAt,
    confirmedAt: new Date().toISOString(),
    relevanceUnclear: false,
  };
}

export function markExtracted(
  opts: {
    confidence?: number;
    relevanceUnclear?: boolean;
    year?: number;
  } = {}
): ProfileFieldProvenance {
  const status = 'extracted' as const;
  return {
    status,
    needsReview: true,
    confidence: opts.confidence,
    source: 'prior_bescheid',
    year: opts.year,
    trust: deriveTrustLevel(status, opts.confidence),
    relevanceUnclear: opts.relevanceUnclear === true,
  };
}

export function listPendingReviewKeys(meta: ProfileFieldMetaMap): string[] {
  return Object.entries(meta)
    .filter(([, v]) => v.status === 'pending_review' || v.needsReview)
    .map(([k]) => k);
}

export function confirmAllPending(
  meta: ProfileFieldMetaMap,
  keys?: string[]
): ProfileFieldMetaMap {
  const next = { ...meta };
  const target = keys?.length ? keys : Object.keys(meta);
  for (const key of target) {
    const cur = next[key];
    if (!cur) continue;
    if (cur.status === 'user_confirmed') continue;
    next[key] = markUserConfirmed(cur);
  }
  return next;
}

/**
 * For outbound packages: drop or redact profile values that are not user_confirmed.
 * Keys without meta are treated as unconfirmed (safe default for Bescheid imports).
 */
export function filterProfileForExport<T extends Record<string, unknown>>(
  profile: T,
  meta: ProfileFieldMetaMap,
  opts?: { keys?: string[]; treatMissingMetaAsConfirmed?: boolean }
): { profile: Partial<T>; excludedKeys: string[]; includedKeys: string[] } {
  const keys =
    opts?.keys ??
    (Object.keys(profile).filter((k) => profile[k] != null) as string[]);
  const out: Partial<T> = {};
  const excludedKeys: string[] = [];
  const includedKeys: string[] = [];

  for (const key of keys) {
    const hasMeta = Boolean(meta[key]);
    const ok = hasMeta
      ? isExportEligibleField(meta, key)
      : opts?.treatMissingMetaAsConfirmed === true;
    if (ok) {
      out[key as keyof T] = profile[key as keyof T];
      includedKeys.push(key);
    } else {
      excludedKeys.push(key);
    }
  }
  return { profile: out, excludedKeys, includedKeys };
}

export function provenanceLabelDe(entry: ProfileFieldProvenance): string {
  if (entry.status === 'user_confirmed') return 'Bestätigt';
  if (entry.status === 'extracted') return 'Erkannt';
  if (entry.relevanceUnclear) return 'Zur Prüfung (unklar)';
  return 'Zur Prüfung';
}
