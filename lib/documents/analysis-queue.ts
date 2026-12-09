/**
 * Durable OCR/analysis queue helpers for Render.
 *
 * Upload returns immediately; work is scheduled via setImmediate AND a DB
 * `extractionStatus=processing` flag so a cron/self-call can drain jobs if the
 * in-process worker died (OOM, restart) or never started.
 */

import { db } from '@/lib/db/client';
import {
  processUploadedDocument,
  readProcessingState,
  type ProcessUploadedOptions,
  type UploadProcessingState,
} from '@/lib/documents/process-uploaded-document';
import {
  matchDeductibleBucket,
  type DeductibleBucketId,
} from '@/lib/tax/deductible-catalog';

/**
 * Absolute ceiling for a document that is NOT making page progress.
 * Progressing chunked OCR may exceed this — see failStaleProcessingDocuments.
 */
export const ANALYSIS_HARD_TIMEOUT_MS = Number(
  process.env.ANALYSIS_HARD_TIMEOUT_MS || 240_000
);

/**
 * Soft budget per chunk invocation (1 page preferred).
 * On timeout we do NOT fail — we keep processing + resume later.
 * Only absolute/stale guards mark failed.
 */
export const ANALYSIS_CHUNK_TIMEOUT_MS = Number(
  process.env.ANALYSIS_CHUNK_TIMEOUT_MS || 180_000
);

/** Absolute max wall time even with progress (runaway guard). Default 20 min. */
export const ANALYSIS_ABSOLUTE_MAX_MS = Number(
  process.env.ANALYSIS_ABSOLUTE_MAX_MS || 1_200_000
);

/** Consider a job stuck if no heartbeat for this long. */
export const ANALYSIS_STALE_MS = Number(
  process.env.ANALYSIS_STALE_MS || 90_000
);

const inFlight = new Set<string>();

export function isAnalysisInFlight(documentId: string): boolean {
  return inFlight.has(documentId);
}

export const ANALYSIS_TIMEOUT_ERROR_DE =
  'Zeitüberschreitung: Texterkennung/Analyse hat zu lange gedauert (mehrseitiger Scan). Bitte „Erneut analysieren“ tippen — die Datei ist gespeichert.';

function parseRoot(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function markAnalysisFailed(
  documentId: string,
  existingRaw: unknown,
  errorDe: string,
  startedAt?: string
): Promise<UploadProcessingState> {
  const root = parseRoot(existingRaw);
  const prev = readProcessingState(existingRaw);
  const processing: UploadProcessingState = {
    phase: 'failed',
    messageDe: 'Analyse abgebrochen',
    errorDe,
    startedAt: startedAt || prev?.startedAt || new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    pagesDone: prev?.pagesDone,
    pagesTotal: prev?.pagesTotal,
  };
  await db.document.update({
    where: { id: documentId },
    data: {
      extractionStatus: 'failed',
      extractedData: JSON.stringify({ ...root, processing }),
      tags: JSON.stringify([errorDe]),
    },
  });
  return processing;
}

/**
 * Mark processing docs as failed when startedAt / heartbeat is too old.
 * Prevents infinite „OCR läuft“ after worker death.
 */
export async function failStaleProcessingDocuments(options?: {
  olderThanMs?: number;
  limit?: number;
  documentIds?: string[];
}): Promise<{ failedIds: string[] }> {
  const olderThanMs = options?.olderThanMs ?? ANALYSIS_HARD_TIMEOUT_MS;
  const limit = options?.limit ?? 20;
  const where = {
    extractionStatus: 'processing' as const,
    ...(options?.documentIds?.length
      ? { id: { in: options.documentIds } }
      : {}),
  };

  const candidates = await db.document.findMany({
    where,
    select: {
      id: true,
      extractedData: true,
      updatedAt: true,
      createdAt: true,
    },
    take: limit,
    orderBy: { updatedAt: 'asc' },
  });

  const now = Date.now();
  const failedIds: string[] = [];

  for (const doc of candidates) {
    const proc = readProcessingState(doc.extractedData);
    const startedMs = proc?.startedAt
      ? Date.parse(proc.startedAt)
      : doc.createdAt.getTime();
    const started = Number.isFinite(startedMs) ? startedMs : doc.createdAt.getTime();
    const totalAge = now - started;
    const sinceUpdate = now - doc.updatedAt.getTime();
    const heartbeatMs = proc?.heartbeatAt
      ? Date.parse(proc.heartbeatAt)
      : NaN;
    const sinceHeartbeat = Number.isFinite(heartbeatMs)
      ? now - heartbeatMs
      : sinceUpdate;

    // Absolute runaway guard even with progress / in-flight lock
    const absoluteExpired = totalAge >= ANALYSIS_ABSOLUTE_MAX_MS;
    if (absoluteExpired) {
      inFlight.delete(doc.id);
      await markAnalysisFailed(
        doc.id,
        doc.extractedData,
        ANALYSIS_TIMEOUT_ERROR_DE,
        proc?.startedAt
      );
      failedIds.push(doc.id);
      continue;
    }

    // Live worker in this process — leave alone (unless absolute, handled above)
    if (inFlight.has(doc.id)) continue;

    // Chunked OCR: fresh heartbeat + page progress → keep going (past 4 min OK)
    const progressing =
      (proc?.phase === 'ocr' ||
        proc?.phase === 'analyze' ||
        proc?.phase === 'preview') &&
      sinceHeartbeat < ANALYSIS_STALE_MS * 2 &&
      (proc.pagesDone != null || Boolean(proc.heartbeatAt));

    // Hard wall only when NOT progressing
    const hardTimedOut = totalAge >= olderThanMs && !progressing;
    // Never started / stuck in queued without heartbeats
    const neverStarted =
      (proc?.phase === 'queued' || !proc) && sinceUpdate >= ANALYSIS_STALE_MS;
    // Worker died mid-OCR (no DB updates)
    const workerSilent =
      (proc?.phase === 'ocr' ||
        proc?.phase === 'analyze' ||
        proc?.phase === 'preview') &&
      sinceHeartbeat >= ANALYSIS_STALE_MS * 2;

    if (!hardTimedOut && !neverStarted && !workerSilent) {
      continue;
    }

    await markAnalysisFailed(
      doc.id,
      doc.extractedData,
      ANALYSIS_TIMEOUT_ERROR_DE,
      proc?.startedAt
    );
    failedIds.push(doc.id);
  }

  return { failedIds };
}

export async function buildProcessOptionsForUser(
  userId: string
): Promise<ProcessUploadedOptions> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      country: true,
      language: true,
      calculatorDraft: true,
      numberOfChildren: true,
      deFilingMode: true,
      spouseIncome: true,
    },
  });
  const country = user?.country || 'US';
  const language = user?.language || 'en';

  let profileIncome: number | null = null;
  if (user?.calculatorDraft) {
    try {
      const draft = JSON.parse(user.calculatorDraft) as Record<string, unknown>;
      const raw =
        draft.employmentIncome ?? draft.brutto ?? draft.income ?? null;
      const n = typeof raw === 'number' ? raw : parseFloat(String(raw ?? ''));
      if (Number.isFinite(n) && n > 0) profileIncome = n;
    } catch {
      /* ignore */
    }
  }
  if (
    profileIncome != null &&
    user?.deFilingMode === 'zusammen' &&
    typeof user.spouseIncome === 'number' &&
    user.spouseIncome > 0
  ) {
    profileIncome += user.spouseIncome;
  }

  const yearForBuckets = new Date().getFullYear();
  const existingBucketDocs = await db.document.findMany({
    where: {
      userId,
      year: yearForBuckets,
      taxRelevantStatus: 'relevant',
      cockpitIncluded: true,
    },
    select: {
      taxAmount: true,
      taxCategory: true,
      name: true,
      originalName: true,
      category: { select: { name: true } },
    },
    take: 300,
  });
  const priorBucketTotals: Partial<Record<DeductibleBucketId, number>> = {};
  for (const d of existingBucketDocs) {
    const m = matchDeductibleBucket({
      country,
      fileName: d.originalName || d.name,
      categoryName: d.category?.name,
      taxCategory: d.taxCategory,
    });
    if (d.taxAmount != null && Number.isFinite(d.taxAmount)) {
      priorBucketTotals[m.bucket] =
        (priorBucketTotals[m.bucket] || 0) + Math.abs(d.taxAmount);
    }
  }

  return {
    country,
    language,
    profileIncome,
    deFilingMode: user?.deFilingMode,
    numberOfChildren: user?.numberOfChildren,
    priorBucketTotals,
  };
}

/**
 * Process one document chunk with in-process lock + soft per-chunk budget.
 * Soft timeout never marks failed (that was killing page-1 OCR on Render).
 * inFlight stays until work settles so continue-jobs cannot overlap → OOM.
 */
export async function runDocumentAnalysisJob(
  documentId: string,
  opts?: ProcessUploadedOptions
): Promise<'done' | 'continue' | 'skipped' | 'failed'> {
  if (inFlight.has(documentId)) return 'skipped';
  inFlight.add(documentId);
  let timedOut = false;
  let releaseLockEarly = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const existing = await db.document.findUnique({
      where: { id: documentId },
      select: { extractionStatus: true },
    });
    // Continue-jobs must not re-OCR finished / failed docs
    if (!existing || existing.extractionStatus !== 'processing') {
      return 'skipped';
    }

    const options = opts || (await loadOptionsForDocument(documentId));
    if (!options) return 'failed';

    const timeoutMs = ANALYSIS_CHUNK_TIMEOUT_MS;
    type WorkOutcome = 'done' | 'continue' | 'failed';
    const work: Promise<WorkOutcome> = processUploadedDocument(
      documentId,
      options
    )
      .then((r) => (r.status === 'continue' ? 'continue' : 'done'))
      .catch((err) => {
        console.error('Analysis work error:', documentId, err);
        return 'failed' as const;
      });
    const timeout = new Promise<WorkOutcome>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        resolve('continue'); // soft — resume later, do not fail
      }, timeoutMs);
    });

    const result = await Promise.race([work, timeout]);
    if (timer) clearTimeout(timer);

    if (timedOut) {
      // Keep lock until the slow chunk finishes so cron/self-call cannot
      // start a second tesseract worker on the same 512MB box.
      releaseLockEarly = false;
      try {
        const doc = await db.document.findUnique({
          where: { id: documentId },
          select: { extractedData: true, extractionStatus: true },
        });
        if (doc?.extractionStatus === 'processing') {
          const proc = readProcessingState(doc.extractedData);
          const msg =
            proc?.pagesDone != null && proc?.pagesTotal != null
              ? `OCR dauert länger — Seite ${proc.pagesDone} von ${proc.pagesTotal} (wird fortgesetzt)…`
              : 'OCR dauert länger als erwartet — Job bleibt aktiv und wird fortgesetzt…';
          const root = parseRoot(doc.extractedData);
          await db.document.update({
            where: { id: documentId },
            data: {
              extractionStatus: 'processing',
              extractedData: JSON.stringify({
                ...root,
                processing: {
                  phase: proc?.phase || 'ocr',
                  messageDe: msg,
                  pagesDone: proc?.pagesDone,
                  pagesTotal: proc?.pagesTotal,
                  startedAt: proc?.startedAt || new Date().toISOString(),
                  heartbeatAt: new Date().toISOString(),
                } satisfies UploadProcessingState,
              }),
              tags: JSON.stringify([msg]),
            },
          });
        }
      } catch (err) {
        console.warn('Soft-timeout heartbeat failed:', documentId, err);
      }

      void work
        .then((outcome) => {
          if (outcome === 'continue') {
            scheduleChunkContinuation(documentId, options, 800);
          } else if (outcome === 'failed') {
            console.warn('OCR chunk failed after soft timeout:', documentId);
          }
        })
        .finally(() => {
          inFlight.delete(documentId);
        });
      // Durable backup if work hung without resolving (cron / self-call every ~2 min also helps)
      scheduleHttpDrainOnly(documentId, Math.max(30_000, Math.min(timeoutMs, 90_000)));
      return 'continue';
    }

    if (result === 'continue') {
      scheduleChunkContinuation(documentId, options, 400);
      return 'continue';
    }
    if (result === 'failed') return 'failed';
    return 'done';
  } catch (err) {
    console.error('Analysis job failed:', documentId, err);
    return 'failed';
  } finally {
    if (timer) clearTimeout(timer);
    if (releaseLockEarly) inFlight.delete(documentId);
  }
}

function scheduleHttpDrainOnly(documentId: string, delayMs: number) {
  const base = (process.env.APP_URL || process.env.NEXTAUTH_URL || '').replace(
    /\/$/,
    ''
  );
  const secret = process.env.CRON_SECRET || process.env.ADMIN_CRON_SECRET;
  if (!base || !secret) return;
  setTimeout(() => {
    void fetch(`${base}/api/documents/process-pending`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ documentIds: [documentId], limit: 1 }),
    }).catch((err) =>
      console.warn('OCR drain self-call failed (non-fatal):', err)
    );
  }, delayMs);
}

function scheduleChunkContinuation(
  documentId: string,
  opts: ProcessUploadedOptions,
  delayMs: number
) {
  setTimeout(() => {
    void runDocumentAnalysisJob(documentId, opts).catch((err) =>
      console.error('OCR chunk continuation failed:', documentId, err)
    );
  }, delayMs);

  scheduleHttpDrainOnly(documentId, Math.max(delayMs + 2_000, 3_000));
}

async function loadOptionsForDocument(
  documentId: string
): Promise<ProcessUploadedOptions | null> {
  const doc = await db.document.findUnique({
    where: { id: documentId },
    select: { userId: true },
  });
  if (!doc) return null;
  return buildProcessOptionsForUser(doc.userId);
}

/**
 * Drain pending OCR jobs (cron / self-call / client kick).
 */
export async function drainPendingAnalysisJobs(options?: {
  limit?: number;
  documentIds?: string[];
}): Promise<{
  processed: string[];
  failed: string[];
  skipped: string[];
  staleFailed: string[];
}> {
  const stale = await failStaleProcessingDocuments({
    documentIds: options?.documentIds,
    limit: options?.limit ?? 25,
  });

  const limit = options?.limit ?? 5;
  const where = {
    extractionStatus: 'processing' as const,
    ...(options?.documentIds?.length
      ? { id: { in: options.documentIds } }
      : {}),
  };

  const pending = await db.document.findMany({
    where,
    select: { id: true, userId: true, extractedData: true, updatedAt: true },
    take: limit,
    orderBy: { createdAt: 'asc' },
  });

  const processed: string[] = [];
  const failed: string[] = [];
  const skipped: string[] = [];

  for (const doc of pending) {
    if (inFlight.has(doc.id)) {
      skipped.push(doc.id);
      continue;
    }
    const proc = readProcessingState(doc.extractedData);
    // Another worker recently heartbeating — leave it alone
    const age = Date.now() - doc.updatedAt.getTime();
    if (
      proc &&
      (proc.phase === 'ocr' || proc.phase === 'analyze' || proc.phase === 'preview') &&
      age < 25_000 &&
      !options?.documentIds?.includes(doc.id)
    ) {
      skipped.push(doc.id);
      continue;
    }

    const opts = await buildProcessOptionsForUser(doc.userId);
    const outcome = await runDocumentAnalysisJob(doc.id, opts);
    if (outcome === 'done') processed.push(doc.id);
    else if (outcome === 'continue') processed.push(doc.id);
    else if (outcome === 'skipped') skipped.push(doc.id);
    else failed.push(doc.id);
  }

  return {
    processed,
    failed,
    skipped,
    staleFailed: stale.failedIds,
  };
}

/**
 * Fire-and-forget schedule after upload ack.
 * Prefer in-process setImmediate; also kick HTTP drain when APP_URL+CRON_SECRET exist.
 */
export function scheduleBackgroundAnalysis(
  jobIds: string[],
  opts: ProcessUploadedOptions
) {
  if (!jobIds.length) return;

  setImmediate(() => {
    void (async () => {
      for (const id of jobIds) {
        try {
          await runDocumentAnalysisJob(id, opts);
        } catch (err) {
          console.error('Background upload analysis failed:', id, err);
        }
      }
    })();
  });

  // Durable kick: if in-process work dies, cron/self-call can pick up the DB flag.
  const base = (process.env.APP_URL || process.env.NEXTAUTH_URL || '').replace(
    /\/$/,
    ''
  );
  const secret = process.env.CRON_SECRET || process.env.ADMIN_CRON_SECRET;
  if (base && secret) {
    setTimeout(() => {
      void fetch(`${base}/api/documents/process-pending`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ documentIds: jobIds, limit: jobIds.length }),
      }).catch((err) =>
        console.warn('process-pending self-call failed (non-fatal):', err)
      );
    }, 8_000);
  }
}
