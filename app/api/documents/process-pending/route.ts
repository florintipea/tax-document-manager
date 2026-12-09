import { NextRequest, NextResponse } from 'next/server';
import { requireSessionUserId } from '@/lib/auth/session';
import {
  drainPendingAnalysisJobs,
  failStaleProcessingDocuments,
} from '@/lib/documents/analysis-queue';

export const maxDuration = 300;

function cronAuthorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET || process.env.ADMIN_CRON_SECRET;
  if (!secret) return false;
  const auth = request.headers.get('authorization') || '';
  return auth === `Bearer ${secret}`;
}

/**
 * Drain stuck/queued OCR jobs.
 * Auth: Bearer CRON_SECRET (Render cron / self-call) OR logged-in session
 * (user can only process their own docs when session-scoped).
 */
export async function POST(request: NextRequest) {
  try {
    const isCron = cronAuthorized(request);
    const userId = isCron ? null : await requireSessionUserId();
    if (!isCron && !userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let body: { documentIds?: string[]; limit?: number } = {};
    try {
      body = (await request.json()) as typeof body;
    } catch {
      body = {};
    }

    const limit = Math.min(
      Math.max(1, Number(body.limit) || (isCron ? 5 : 3)),
      10
    );

    let documentIds = Array.isArray(body.documentIds)
      ? body.documentIds.filter((id): id is string => typeof id === 'string')
      : undefined;

    // Session users may only drain their own documents
    if (userId && documentIds?.length) {
      const { db } = await import('@/lib/db/client');
      const owned = await db.document.findMany({
        where: { id: { in: documentIds }, userId },
        select: { id: true },
      });
      documentIds = owned.map((d) => d.id);
      if (!documentIds.length) {
        return NextResponse.json({
          processed: [],
          failed: [],
          skipped: [],
          staleFailed: [],
          messageDe: 'Keine eigenen Dokumente zum Fortsetzen.',
        });
      }
    } else if (userId && !documentIds?.length) {
      const { db } = await import('@/lib/db/client');
      const pending = await db.document.findMany({
        where: { userId, extractionStatus: 'processing' },
        select: { id: true },
        take: limit,
        orderBy: { createdAt: 'asc' },
      });
      documentIds = pending.map((d) => d.id);
    }

    // Fail hard-timeout leftovers first (unblocks infinite „OCR läuft“)
    await failStaleProcessingDocuments({
      documentIds,
      limit: 25,
    });

    const result = await drainPendingAnalysisJobs({
      documentIds,
      limit,
    });

    return NextResponse.json({
      ...result,
      messageDe:
        result.processed.length > 0
          ? `Analyse fortgesetzt: ${result.processed.length} Dokument(e).`
          : result.staleFailed.length > 0
            ? `${result.staleFailed.length} hängende Analyse(n) abgebrochen — bitte „Erneut analysieren“.`
            : 'Keine ausstehenden OCR-Jobs.',
    });
  } catch (error) {
    console.error('process-pending error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  // Lightweight stale sweep for cron health pings
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const stale = await failStaleProcessingDocuments({ limit: 30 });
  return NextResponse.json({
    ok: true,
    staleFailed: stale.failedIds,
  });
}
