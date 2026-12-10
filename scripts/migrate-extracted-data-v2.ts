/**
 * CLI: backfill Document.extractedData legacy v1 → encrypted v2.
 *
 * Defaults to DRY-RUN (report counts only). Never targets production automatically.
 *
 * Usage:
 *   npx tsx scripts/migrate-extracted-data-v2.ts
 *   npx tsx scripts/migrate-extracted-data-v2.ts --dry-run
 *   npx tsx scripts/migrate-extracted-data-v2.ts --apply --limit 100
 *
 * DO NOT run --apply against production data without explicit PO approval.
 */

import { db } from '@/lib/db/client';
import { planExtractedDataV2Migration } from '@/lib/documents/migrate-extracted-data-v2';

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
      '[migrate-extracted-data-v2] APPLY mode — writing v2 encrypted blobs. Not for prod without PO.'
    );
  } else {
    console.log(
      '[migrate-extracted-data-v2] DRY-RUN (default) — report counts only, no writes.'
    );
  }

  const rows = await db.document.findMany({
    where: { extractedData: { not: null } },
    select: { id: true, extractedData: true },
    take: limit,
    orderBy: { updatedAt: 'asc' },
  });

  const { report, updates } = planExtractedDataV2Migration(rows, { dryRun });

  if (!dryRun && updates.length) {
    let written = 0;
    for (const u of updates) {
      try {
        await db.document.update({
          where: { id: u.id },
          data: { extractedData: u.extractedData },
        });
        written += 1;
      } catch (err) {
        report.failed += 1;
        report.migrated = Math.max(0, report.migrated - 1);
        if (report.failedIds.length < 25) report.failedIds.push(u.id);
        console.error('[migrate-extracted-data-v2] write failed (row left intact):', u.id, err);
      }
    }
    console.log(`[migrate-extracted-data-v2] wrote ${written} rows`);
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
