import { describe, expect, it } from 'vitest';
import {
  FIELD_CORRECTION_STORE_VERSION,
  looksProtectedFieldCorrectionValue,
  protectFieldCorrectionRecord,
  protectFieldCorrectionValue,
  revealFieldCorrectionRecord,
  revealFieldCorrectionValue,
} from '@/lib/documents/field-correction-crypto';
import {
  migrateOneFieldCorrection,
  planFieldCorrectionsMigration,
} from '@/lib/documents/migrate-field-corrections';

describe('field-correction-crypto (RUN 2.2 P1-3 / RUN 2.3 backfill)', () => {
  it('protects previousValue/correctedValue/note with versioned ciphertext', () => {
    const sealed = protectFieldCorrectionRecord({
      previousValue: '2023',
      correctedValue: '2024',
      note: 'Jahr korrigiert nach Bescheid',
    });
    expect(looksProtectedFieldCorrectionValue(sealed.previousValue)).toBe(true);
    expect(looksProtectedFieldCorrectionValue(sealed.correctedValue)).toBe(true);
    expect(looksProtectedFieldCorrectionValue(sealed.note)).toBe(true);
    expect(sealed.previousValue).toContain(`fc:v${FIELD_CORRECTION_STORE_VERSION}:`);
    expect(sealed.correctedValue).not.toBe('2024');
    expect(sealed.note).not.toContain('Bescheid');

    const revealed = revealFieldCorrectionRecord(sealed);
    expect(revealed.previousValue).toBe('2023');
    expect(revealed.correctedValue).toBe('2024');
    expect(revealed.note).toBe('Jahr korrigiert nach Bescheid');
  });

  it('is idempotent (no double encrypt)', () => {
    const once = protectFieldCorrectionValue('48.000,00');
    const twice = protectFieldCorrectionValue(once);
    expect(twice).toBe(once);
    expect(revealFieldCorrectionValue(twice)).toBe('48.000,00');
  });

  it('reads legacy plaintext authorized', () => {
    expect(revealFieldCorrectionValue('legacy plain')).toBe('legacy plain');
  });

  it('dry-run backfill migrates legacy plaintext without writes / double-encrypt', () => {
    const legacy = {
      id: 'fc-legacy-1',
      previousValue: '2023',
      correctedValue: '2024',
      note: 'Jahr korrigiert',
    };
    const { report, updates } = planFieldCorrectionsMigration([legacy], {
      dryRun: true,
    });
    expect(report.dryRun).toBe(true);
    expect(report.scanned).toBe(1);
    expect(report.migrated).toBe(1);
    expect(report.failed).toBe(0);
    expect(updates).toHaveLength(0); // dry-run: no write payloads

    const one = migrateOneFieldCorrection(legacy);
    expect(one.status).toBe('migrated');
    if (one.status !== 'migrated' || !one.value) return;
    expect(looksProtectedFieldCorrectionValue(one.value.previousValue)).toBe(
      true
    );
    expect(looksProtectedFieldCorrectionValue(one.value.correctedValue)).toBe(
      true
    );
    expect(looksProtectedFieldCorrectionValue(one.value.note)).toBe(true);
    expect(revealFieldCorrectionValue(one.value.previousValue)).toBe('2023');
    expect(revealFieldCorrectionValue(one.value.correctedValue)).toBe('2024');

    // Idempotent: already-protected row is not migrated again
    const again = migrateOneFieldCorrection({
      id: 'fc-legacy-1',
      ...one.value,
    });
    expect(again.status).toBe('already_protected');

    const planAgain = planFieldCorrectionsMigration(
      [{ id: 'fc-legacy-1', ...one.value }],
      { dryRun: false }
    );
    expect(planAgain.report.alreadyProtected).toBe(1);
    expect(planAgain.report.migrated).toBe(0);
    expect(planAgain.updates).toHaveLength(0);
  });

  it('failure leaves conceptual row intact (no delete) — empty correctedValue fails', () => {
    const bad = migrateOneFieldCorrection({
      id: 'fc-bad',
      previousValue: 'x',
      correctedValue: '   ',
      note: null,
    });
    expect(bad.status).toBe('failed');
    expect(bad.value).toBeUndefined();
  });
});
