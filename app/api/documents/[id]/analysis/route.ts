import { NextRequest, NextResponse } from 'next/server';
import { requireSessionUserId } from '@/lib/auth/session';
import { db } from '@/lib/db/client';
import { formatDocumentResponse } from '@/lib/utils/documents';
import { checkRateLimit } from '@/lib/security/rate-limit';
import {
  clientBescheidPreviewFromStored,
  readProcessingState,
} from '@/lib/documents/process-uploaded-document';
import {
  ANALYSIS_ABSOLUTE_MAX_MS,
  ANALYSIS_HARD_TIMEOUT_MS,
  ANALYSIS_STALE_MS,
  ANALYSIS_TIMEOUT_ERROR_DE,
  buildProcessOptionsForUser,
  isAnalysisInFlight,
  markAnalysisFailed,
  scheduleBackgroundAnalysis,
} from '@/lib/documents/analysis-queue';
import {
  ocrPartialMessageDe,
  readOcrPartial,
} from '@/lib/documents/ocr-partial';

export const maxDuration = 60;

/**
 * GET — poll upload analysis / OCR progress (Bescheid multi-page).
 * POST — re-queue analysis if stuck or failed (background; does not block proxy).
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const document = await db.document.findFirst({
      where: { id: params.id, userId },
      select: {
        id: true,
        userId: true,
        name: true,
        originalName: true,
        categoryId: true,
        fileUrl: true,
        fileSize: true,
        fileHash: true,
        contentHash: true,
        mimeType: true,
        thumbnailUrl: true,
        year: true,
        date: true,
        isTaxRelevant: true,
        taxRelevantStatus: true,
        taxRelevantConfidence: true,
        taxRelevantSource: true,
        cockpitIncluded: true,
        taxAmount: true,
        taxCategory: true,
        aiConfidence: true,
        extractionStatus: true,
        relatedDocumentIds: true,
        tags: true,
        notes: true,
        isOffline: true,
        lastSynced: true,
        createdAt: true,
        updatedAt: true,
        category: true,
        extractedData: true,
      },
    });

    if (!document) {
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    }

    let { extractedData, ...rest } = document;
    let processing = readProcessingState(extractedData);
    let status = document.extractionStatus || null;

    // Auto-fail only when silent / runaway — progressing chunked OCR may exceed 4 min.
    if (status === 'processing') {
      const startedMs = processing?.startedAt
        ? Date.parse(processing.startedAt)
        : document.createdAt.getTime();
      const age =
        Date.now() -
        (Number.isFinite(startedMs) ? startedMs : document.createdAt.getTime());
      const sinceUpdate = Date.now() - document.updatedAt.getTime();
      const heartbeatMs = processing?.heartbeatAt
        ? Date.parse(processing.heartbeatAt)
        : NaN;
      const sinceHeartbeat = Number.isFinite(heartbeatMs)
        ? Date.now() - heartbeatMs
        : sinceUpdate;
      const progressing =
        sinceHeartbeat < ANALYSIS_STALE_MS * 2 &&
        (processing?.pagesDone != null || Boolean(processing?.heartbeatAt));
      const hasPartialPages =
        typeof processing?.pagesDone === 'number' && processing.pagesDone > 0;
      // Soft: never fail while this process still holds the OCR lock.
      // Absolute max always wins; hard timeout only when silent + no partial.
      const shouldFail =
        age >= ANALYSIS_ABSOLUTE_MAX_MS ||
        (age >= ANALYSIS_HARD_TIMEOUT_MS &&
          !progressing &&
          !hasPartialPages &&
          !isAnalysisInFlight(document.id));

      if (shouldFail) {
        processing = await markAnalysisFailed(
          document.id,
          extractedData,
          ANALYSIS_TIMEOUT_ERROR_DE,
          processing?.startedAt
        );
        status = 'failed';
        extractedData = JSON.stringify({
          ...(typeof extractedData === 'string'
            ? (() => {
                try {
                  return JSON.parse(extractedData);
                } catch {
                  return {};
                }
              })()
            : extractedData && typeof extractedData === 'object'
              ? extractedData
              : {}),
          processing,
        });
        rest = { ...rest, extractionStatus: 'failed' };
      } else if (
        !isAnalysisInFlight(document.id) &&
        sinceUpdate >= ANALYSIS_STALE_MS &&
        age >= ANALYSIS_STALE_MS
      ) {
        // Silent worker: re-kick (resumes from ocrPartial if present)
        void buildProcessOptionsForUser(userId)
          .then((opts) => scheduleBackgroundAnalysis([document.id], opts))
          .catch((err) =>
            console.warn('Poll re-kick analysis failed:', document.id, err)
          );
      }
    }

    const bescheidImportPreview = clientBescheidPreviewFromStored(extractedData);
    const phase = processing?.phase;
    const inFlight =
      status === 'processing' ||
      phase === 'queued' ||
      phase === 'ocr' ||
      phase === 'analyze' ||
      phase === 'preview';
    const ready = !inFlight;
    const timedOut = status === 'failed' && Boolean(processing?.errorDe);

    let extractionNoteDe: string | null = null;
    try {
      const parsed =
        typeof extractedData === 'string'
          ? JSON.parse(extractedData || '{}')
          : extractedData;
      if (typeof parsed?.extractionNoteDe === 'string') {
        extractionNoteDe = parsed.extractionNoteDe;
      } else if (typeof parsed?.extractedData?.extractionNoteDe === 'string') {
        extractionNoteDe = parsed.extractedData.extractionNoteDe;
      } else if (
        typeof bescheidImportPreview === 'object' &&
        bescheidImportPreview &&
        'extractionNoteDe' in bescheidImportPreview &&
        typeof (bescheidImportPreview as { extractionNoteDe?: unknown })
          .extractionNoteDe === 'string'
      ) {
        extractionNoteDe = (
          bescheidImportPreview as { extractionNoteDe: string }
        ).extractionNoteDe;
      }
    } catch {
      /* ignore */
    }

    const pageMsg =
      processing?.pagesDone != null && processing?.pagesTotal != null
        ? `Seite ${processing.pagesDone} von ${processing.pagesTotal}`
        : null;

    return NextResponse.json({
      ready,
      timedOut,
      canRetry: status === 'failed' || timedOut,
      extractionStatus: status,
      processing,
      extractionNoteDe,
      bescheidImportPreview:
        bescheidImportPreview &&
        typeof bescheidImportPreview === 'object' &&
        (bescheidImportPreview as { detected?: boolean }).detected
          ? bescheidImportPreview
          : null,
      document: formatDocumentResponse(rest),
      messageDe:
        processing?.errorDe ||
        processing?.messageDe ||
        (inFlight
          ? pageMsg
            ? `Analyse läuft… ${pageMsg}`
            : 'Analyse läuft…'
          : status === 'failed'
            ? 'Analyse fehlgeschlagen'
            : 'Fertig'),
    });
  } catch (error) {
    console.error('Document analysis status error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rate = await checkRateLimit(userId, {
      windowMs: 60 * 1000,
      maxRequests: 8,
      keyPrefix: 'ratelimit:doc-analysis',
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Zu viele Analyse-Anfragen. Bitte kurz warten.' },
        { status: 429 }
      );
    }

    const document = await db.document.findFirst({
      where: { id: params.id, userId },
      select: { id: true, extractedData: true },
    });
    if (!document) {
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    }

    const startedAt = new Date().toISOString();
    let root: Record<string, unknown> = {};
    try {
      const parsed =
        typeof document.extractedData === 'string'
          ? JSON.parse(document.extractedData || '{}')
          : document.extractedData;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        root = parsed as Record<string, unknown>;
      }
    } catch {
      root = {};
    }

    // Resume from last OCR page when partial text exists (do not wipe progress)
    const existingPartial = readOcrPartial(root);
    const canResume =
      existingPartial &&
      existingPartial.stage !== 'done' &&
      (existingPartial.pages.length > 0 || existingPartial.nextPage > 1);

    const processing = {
      phase: 'queued' as const,
      messageDe: canResume
        ? `Analyse fortgesetzt ab Seite ${existingPartial!.nextPage} von ${existingPartial!.pageCount}…`
        : 'Erneute Analyse gestartet — OCR läuft seitenweise im Hintergrund…',
      startedAt,
      heartbeatAt: startedAt,
      pagesDone: canResume
        ? Math.max(0, existingPartial!.nextPage - 1)
        : undefined,
      pagesTotal: canResume ? existingPartial!.pageCount : undefined,
    };

    // Fresh start only when no useful partial — clear cursor
    if (!canResume && root.ocrPartial) {
      delete root.ocrPartial;
    }

    await db.document.update({
      where: { id: document.id },
      data: {
        extractionStatus: 'processing',
        extractedData: JSON.stringify({
          ...root,
          ...(canResume && existingPartial
            ? { ocrPartial: existingPartial }
            : {}),
          processing,
        }),
        tags: JSON.stringify([
          canResume && existingPartial
            ? ocrPartialMessageDe(existingPartial)
            : processing.messageDe,
        ]),
      },
    });

    const opts = await buildProcessOptionsForUser(userId);
    // Background — do NOT await (Render proxy would abort long OCR)
    scheduleBackgroundAnalysis([document.id], opts);

    return NextResponse.json({
      ready: false,
      analysisPending: true,
      extractionStatus: 'processing',
      processing,
      resumedFromPage: canResume ? existingPartial!.nextPage : null,
      messageDe: processing.messageDe,
    });
  } catch (error) {
    console.error('Document analysis rerun error:', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Analyse fehlgeschlagen',
      },
      { status: 500 }
    );
  }
}
