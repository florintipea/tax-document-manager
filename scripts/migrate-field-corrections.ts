/**
 * CLI: backfill DocumentFieldCorrection previousValue/correctedValue/note → fc:v1 ciphertext.
 *
 * Defaults to DRY-RUN (report counts only). Never targets production automatically.
 *
 * Usage:
 *   npx tsx scripts/migrate-field-corrections.ts
 *   npx tsx scripts/migrate-field-corrections.ts --dry-run
 *   npx tsx scripts/migrate-field-corrections.ts --apply --limit 100
 *
 * DO NOT run --apply against production data without explicit PO approval.
 */

import { db } from '@/lib/db/client';
import { planFieldCorrectionsMigration } from '@/lib/documents/migrate-field-corrections';

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const dryRun = !apply;
  const limitArg = args.find((a) => a.startsWith('--limit='));
  const limit = limitArg
    ? Math.max(1, parseInt(limitArg.split('=')[1] || '500', 10) || 500)
    : 500;

  if (apply) {
    console.warn(
      '[migrate-field-corrections] APPLY mode — writing ciphertext. Not for prod without PO.'
    );
  } else {
    console.log(
      '[migrate-field-corrections] DRY-RUN (default) — report counts only, no writes.'
    );
  }

  const rows = await db.documentFieldCorrection.findMany({
    select: {
      id: true,
      previousValue: true,
      correctedValue: true,
      note: true,
    },
    take: limit,
    orderBy: { createdAt: 'asc' },
  });

  const { report, updates } = planFieldCorrectionsMigration(rows, { dryRun });

  if (!dryRun && updates.length) {
    let written = 0;
    for (const u of updates) {
      try {
        await db.documentFieldCorrection.update({
          where: { id: u.id },
          data: {
            previousValue: u.previousValue,
            correctedValue: u.correctedValue,
            note: u.note,
          },
        });
        written += 1;
      } catch (err) {
        // Failure leaves row intact — never delete
        report.failed += 1;
        report.migrated = Math.max(0, report.migrated - 1);
        if (report.failedIds.length < 25) report.failedIds.push(u.id);
        console.error(
          '[migrate-field-corrections] write failed (row left intact):',
          u.id,
          err
        );
      }
    }
    console.log(`[migrate-field-corrections] wrote ${written} rows`);
  }

  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect().catch(() => undefined);
  });
