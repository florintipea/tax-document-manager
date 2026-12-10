/**
 * RUN 2.3 P1 — Legacy plaintext DocumentFieldCorrection → versioned ciphertext.
 *
 * Idempotent, dry-run capable. Never double-encrypts already-protected values.
 * On encrypt failure: leave row untouched (no delete / no destroy).
 * Returns report counts only — does NOT run against production unless explicitly invoked.
 */

import {
  looksProtectedFieldCorrectionValue,
  protectFieldCorrectionValue,
  revealFieldCorrectionValue,
} from '@/lib/documents/field-correction-crypto';

export type MigrateFieldCorrectionsReport = {
  scanned: number;
  alreadyProtected: number;
  migrated: number;
  skippedEmpty: number;
  failed: number;
  dryRun: boolean;
  /** Sample failure ids (capped) — never payload content */
  failedIds: string[];
};

export type MigrateFieldCorrectionRow = {
  id: string;
  previousValue?: string | null;
  correctedValue?: string | null;
  note?: string | null;
};

export type MigratedFieldCorrectionValues = {
  previousValue: string | null;
  correctedValue: string;
  note: string | null;
};

function fieldNeedsProtect(value: string | null | undefined): boolean {
  if (value == null) return false;
  if (!value.trim()) return false;
  return !looksProtectedFieldCorrectionValue(value);
}

function rowNeedsMigration(row: MigrateFieldCorrectionRow): boolean {
  return (
    fieldNeedsProtect(row.previousValue) ||
    fieldNeedsProtect(row.correctedValue) ||
    fieldNeedsProtect(row.note)
  );
}

function rowAlreadyProtected(row: MigrateFieldCorrectionRow): boolean {
  const fields = [row.previousValue, row.correctedValue, row.note].filter(
    (v): v is string => Boolean(v && v.trim())
  );
  if (fields.length === 0) return false;
  return fields.every((v) => looksProtectedFieldCorrectionValue(v));
}

/**
 * Encrypt one correction row. Returns null when nothing to write / failure.
 * Never mutates input; never deletes.
 */
export function migrateOneFieldCorrection(
  row: MigrateFieldCorrectionRow
): {
  status: 'already_protected' | 'empty' | 'migrated' | 'failed';
  value?: MigratedFieldCorrectionValues;
} {
  const hasAny =
    Boolean(row.previousValue?.trim()) ||
    Boolean(row.correctedValue?.trim()) ||
    Boolean(row.note?.trim());
  if (!hasAny) {
    return { status: 'empty' };
  }
  if (!rowNeedsMigration(row)) {
    return { status: 'already_protected' };
  }

  try {
    const previousValue = protectFieldCorrectionValue(row.previousValue ?? null);
    const correctedSealed = protectFieldCorrectionValue(
      row.correctedValue ?? null
    );
    // correctedValue is required non-null in schema — keep prior if seal fails empty
    const correctedValue =
      correctedSealed ??
      (row.correctedValue && looksProtectedFieldCorrectionValue(row.correctedValue)
        ? row.correctedValue
        : null);
    if (!correctedValue) {
      return { status: 'failed' };
    }
    const note = protectFieldCorrectionValue(row.note ?? null);

    // Round-trip safety for fields we sealed from plaintext
    if (
      fieldNeedsProtect(row.previousValue) &&
      revealFieldCorrectionValue(previousValue) !==
        (row.previousValue ?? '').trim()
    ) {
      return { status: 'failed' };
    }
    if (
      fieldNeedsProtect(row.correctedValue) &&
      revealFieldCorrectionValue(correctedValue) !==
        (row.correctedValue ?? '').trim()
    ) {
      return { status: 'failed' };
    }
    if (
      fieldNeedsProtect(row.note) &&
      revealFieldCorrectionValue(note) !== (row.note ?? '').trim()
    ) {
      return { status: 'failed' };
    }

    return {
      status: 'migrated',
      value: {
        previousValue,
        correctedValue,
        note,
      },
    };
  } catch {
    return { status: 'failed' };
  }
}

/**
 * Plan migration for a batch of rows. dryRun=true (default) → counts only, no updates.
 */
export function planFieldCorrectionsMigration(
  rows: MigrateFieldCorrectionRow[],
  options?: { dryRun?: boolean }
): {
  report: MigrateFieldCorrectionsReport;
  updates: Array<{ id: string } & MigratedFieldCorrectionValues>;
} {
  const dryRun = options?.dryRun !== false;
  const report: MigrateFieldCorrectionsReport = {
    scanned: rows.length,
    alreadyProtected: 0,
    migrated: 0,
    skippedEmpty: 0,
    failed: 0,
    dryRun,
    failedIds: [],
  };
  const updates: Array<{ id: string } & MigratedFieldCorrectionValues> = [];

  for (const row of rows) {
    // Idempotency shortcut for fully protected rows
    if (rowAlreadyProtected(row) && !rowNeedsMigration(row)) {
      report.alreadyProtected += 1;
      continue;
    }
    const result = migrateOneFieldCorrection(row);
    if (result.status === 'already_protected') {
      report.alreadyProtected += 1;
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
      updates.push({ id: row.id, ...result.value });
    }
  }

  return { report, updates };
}
