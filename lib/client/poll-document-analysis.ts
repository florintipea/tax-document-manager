/**
 * Client helper: wait for background OCR/analysis after quick upload ack.
 * Progress-aware: keeps polling while Seite X von Y advances (chunked OCR).
 */

export type AnalysisPollResult = {
  ready: boolean;
  timedOut?: boolean;
  canRetry?: boolean;
  extractionStatus?: string | null;
  processing?: {
    phase?: string;
    messageDe?: string;
    pagesDone?: number;
    pagesTotal?: number;
    errorDe?: string;
  } | null;
  extractionNoteDe?: string | null;
  bescheidImportPreview?: Record<string, unknown> | null;
  document?: Record<string, unknown>;
  messageDe?: string;
  error?: string;
};

export type PollDocumentAnalysisOptions = {
  /**
   * Max wait without page/heartbeat progress (ms).
   * Clock resets when pagesDone advances. Default 4 minutes idle.
   */
  timeoutMs?: number;
  /** Poll interval (ms). Default 2s. */
  intervalMs?: number;
  /** Called on each poll with latest status message. */
  onProgress?: (messageDe: string, data: AnalysisPollResult) => void;
  /**
   * If still processing with NO page progress after this long, POST re-run once.
   * Default 60s. Skipped while pagesDone is advancing.
   */
  retriggerAfterMs?: number;
  /** Absolute max wall clock even with progress (ms). Default 18 minutes. */
  absoluteTimeoutMs?: number;
  signal?: AbortSignal;
};

const DEFAULT_TIMEOUT_MS = 240_000;
const DEFAULT_INTERVAL_MS = 2_000;
const DEFAULT_RETRIGGER_MS = 60_000;
const DEFAULT_ABSOLUTE_MS = 1_080_000;

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs = 45_000, signal: outer, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (outer) {
    if (outer.aborted) controller.abort();
    else outer.addEventListener('abort', onAbort, { once: true });
  }
  try {
    return await fetch(input, { ...rest, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (outer) outer.removeEventListener('abort', onAbort);
  }
}

function pageProgressLabel(data: AnalysisPollResult): string | null {
  const d = data.processing?.pagesDone;
  const t = data.processing?.pagesTotal;
  if (d != null && t != null) return `Seite ${d} von ${t}`;
  return null;
}

export async function pollDocumentAnalysis(
  documentId: string,
  options: PollDocumentAnalysisOptions = {}
): Promise<AnalysisPollResult> {
  const idleTimeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const retriggerAfterMs = options.retriggerAfterMs ?? DEFAULT_RETRIGGER_MS;
  const absoluteTimeoutMs = options.absoluteTimeoutMs ?? DEFAULT_ABSOLUTE_MS;
  const started = Date.now();
  let lastProgressAt = Date.now();
  let lastPagesDone = -1;
  let retriggered = false;

  while (Date.now() - started < absoluteTimeoutMs) {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const res = await fetchWithTimeout(`/api/documents/${documentId}/analysis`, {
      method: 'GET',
      timeoutMs: 20_000,
      signal: options.signal,
    });
    const data = (await res.json().catch(() => ({}))) as AnalysisPollResult;
    if (!res.ok) {
      throw new Error(
        typeof data.error === 'string' ? data.error : 'Statusabfrage fehlgeschlagen'
      );
    }

    const pagesDone = data.processing?.pagesDone;
    if (typeof pagesDone === 'number' && pagesDone !== lastPagesDone) {
      lastPagesDone = pagesDone;
      lastProgressAt = Date.now();
      // Progressing — allow another retrigger later if it stalls again
      retriggered = false;
    } else if (data.processing?.phase === 'analyze' || data.processing?.phase === 'preview') {
      lastProgressAt = Date.now();
    }

    const pageLabel = pageProgressLabel(data);
    const message =
      data.processing?.messageDe ||
      data.messageDe ||
      (data.ready
        ? 'Fertig'
        : pageLabel
          ? `Analyse läuft… ${pageLabel}`
          : 'Analyse läuft…');
    options.onProgress?.(message, data);

    if (data.ready) {
      return data;
    }

    if (data.extractionStatus === 'failed' || data.processing?.phase === 'failed') {
      throw new Error(
        data.processing?.errorDe ||
          data.messageDe ||
          'Analyse fehlgeschlagen. Bitte „Erneut analysieren“ nutzen.'
      );
    }

    const idleMs = Date.now() - lastProgressAt;
    const wallMs = Date.now() - started;

    // Re-kick when stalled. Prefer session-auth process-pending (resumes cursor)
    // over analysis POST which only helps when the worker truly died.
    const shouldKick =
      (!retriggered &&
        idleMs >= retriggerAfterMs &&
        (pagesDone == null || pagesDone === 0)) ||
      (!retriggered &&
        idleMs >= retriggerAfterMs * 2 &&
        pagesDone != null &&
        pagesDone > 0);

    if (shouldKick) {
      retriggered = true;
      const kickMsg =
        pagesDone != null && pagesDone > 0
          ? pageLabel
            ? `OCR fortsetzen (${pageLabel})…`
            : 'OCR fortsetzen…'
          : 'Hintergrund-Analyse hängt? Starte erneut…';
      options.onProgress?.(kickMsg, data);
      void fetch('/api/documents/process-pending', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentIds: [documentId], limit: 1 }),
      })
        .then((r) => {
          if (r.ok) return;
          // Fallback: re-queue analysis (preserves ocrPartial when present)
          return fetch(`/api/documents/${documentId}/analysis`, {
            method: 'POST',
          });
        })
        .catch(() => undefined);
    }

    if (idleMs >= idleTimeoutMs) {
      throw new Error(
        'Zeitüberschreitung: OCR/Analyse dauert zu lange (mehrseitige Scans). Bitte in der Liste „Erneut analysieren“ tippen — der Upload ist gespeichert.'
      );
    }

    // Soft nudge in UI while still within absolute budget
    if (wallMs > idleTimeoutMs && pageLabel) {
      options.onProgress?.(
        `Noch aktiv: ${pageLabel} (seitenweise OCR)…`,
        data
      );
    }

    await new Promise((r) => setTimeout(r, intervalMs));
  }

  throw new Error(
    'Zeitüberschreitung: OCR/Analyse dauert zu lange (mehrseitige Scans). Bitte in der Liste „Erneut analysieren“ tippen — der Upload ist gespeichert.'
  );
}
