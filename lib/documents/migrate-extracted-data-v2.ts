/**
 * RUN 2.2 P0-2 — Legacy v1 extractedData → v2 encrypted store.
 *
 * Idempotent, dry-run capable. Never double-encrypts v2.
 * On encrypt failure: leave row untouched (no destroy).
 * Returns report counts only — does NOT run against production unless explicitly invoked.
 */

import {
  EXTRACTED_DATA_STORE_VERSION,
  containsPlaintextSensitiveExtract,
  revealExtractedData,
  serializeExtractedDataForStore,
} from '@/lib/documents/extracted-data-store';

export type MigrateExtractedDataV2Report = {
  scanned: number;
  alreadyV2: number;
  migrated: number;
  skippedEmpty: number;
  skippedNoChange: number;
  failed: number;
  dryRun: boolean;
  /** Sample failure ids (capped) — never payload content */
  failedIds: string[];
};

export type MigrateExtractedDataV2Row = {
  id: string;
  extractedData: unknown;
};

function parseObject(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

export function isExtractedDataV2(raw: unknown): boolean {
  const obj = parseObject(raw);
  return Boolean(
    obj &&
      obj.storeVersion === EXTRACTED_DATA_STORE_VERSION &&
      obj.meta &&
      typeof obj.meta === 'object'
  );
}

/**
 * Convert one legacy (or empty) blob to v2 ciphertext string.
 * Returns null when nothing to write (already v2 / empty / failure).
 */
export function migrateOneExtractedDataToV2(
  raw: unknown
): { status: 'already_v2' | 'empty' | 'migrated' | 'failed'; value?: string } {
  if (raw == null || raw === '') {
    return { status: 'empty' };
  }
  if (isExtractedDataV2(raw)) {
    return { status: 'already_v2' };
  }

  try {
    const revealed = revealExtractedData(raw);
    // Drop legacy storeVersion marker before re-serialize
    const rest: Record<string, unknown> = { ...revealed };
    delete rest.storeVersion;
    delete rest.meta;
    delete rest.protected;
    const serialized = serializeExtractedDataForStore(rest);
    if (!isExtractedDataV2(serialized)) {
      return { status: 'failed' };
    }
    // Safety: never leave obvious plaintext sensitive content in the column JSON
    if (containsPlaintextSensitiveExtract(serialized)) {
      return { status: 'failed' };
    }
    // Idempotency: if somehow identical to input string, count as no-op
    if (typeof raw === 'string' && raw === serialized) {
      return { status: 'already_v2' };
    }
    return { status: 'migrated', value: serialized };
  } catch {
    return { status: 'failed' };
  }
}

/**
 * Plan migration for a batch of rows. When dryRun=true, never returns write payloads
 * that callers should persist — only counts. When dryRun=false, includes updates.
 */
export function planExtractedDataV2Migration(
  rows: MigrateExtractedDataV2Row[],
  options?: { dryRun?: boolean }
): {
  report: MigrateExtractedDataV2Report;
  updates: Array<{ id: string; extractedData: string }>;
} {
  const dryRun = options?.dryRun !== false;
  const report: MigrateExtractedDataV2Report = {
    scanned: rows.length,
    alreadyV2: 0,
    migrated: 0,
    skippedEmpty: 0,
    skippedNoChange: 0,
    failed: 0,
    dryRun,
    failedIds: [],
  };
  const updates: Array<{ id: string; extractedData: string }> = [];

  for (const row of rows) {
    const result = migrateOneExtractedDataToV2(row.extractedData);
    if (result.status === 'already_v2') {
      report.alreadyV2 += 1;
      continue;
    }
    if (result.status === 'empty') {
      report.skippedEmpty += 1;
      continue;
    }
    if (result.status === 'failed' || !result.value) {
      report.failed += 1;
      if (report.failedIds.length < 25) report.failedIds.push(row.id);
      continue;
    }
    report.migrated += 1;
    if (!dryRun) {
      updates.push({ id: row.id, extractedData: result.value });
    }
  }

  return { report, updates };
}
