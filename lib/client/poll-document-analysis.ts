/**
 * Client helper: wait for background OCR/analysis after quick upload ack.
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
  /** Max wait for background job (ms). Default 3 minutes. */
  timeoutMs?: number;
  /** Poll interval (ms). Default 2s. */
  intervalMs?: number;
  /** Called on each poll with latest status message. */
  onProgress?: (messageDe: string, data: AnalysisPollResult) => void;
  /** If still processing after this long, POST re-run once (ms). Default 45s. */
  retriggerAfterMs?: number;
  signal?: AbortSignal;
};

const DEFAULT_TIMEOUT_MS = 240_000;
const DEFAULT_INTERVAL_MS = 2_000;
const DEFAULT_RETRIGGER_MS = 40_000;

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

export async function pollDocumentAnalysis(
  documentId: string,
  options: PollDocumentAnalysisOptions = {}
): Promise<AnalysisPollResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const retriggerAfterMs = options.retriggerAfterMs ?? DEFAULT_RETRIGGER_MS;
  const started = Date.now();
  let retriggered = false;

  while (Date.now() - started < timeoutMs) {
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

    const message =
      data.processing?.messageDe ||
      data.messageDe ||
      (data.ready ? 'Fertig' : 'Analyse läuft…');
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

    const elapsed = Date.now() - started;
    if (!retriggered && elapsed >= retriggerAfterMs) {
      retriggered = true;
      options.onProgress?.(
        'Hintergrund-Analyse hängt? Starte erneut…',
        data
      );
      // Fire-and-forget re-queue (POST schedules background OCR; does not block)
      void fetch(`/api/documents/${documentId}/analysis`, {
        method: 'POST',
      }).catch(() => undefined);
    }

    await new Promise((r) => setTimeout(r, intervalMs));
  }

  throw new Error(
    'Zeitüberschreitung: OCR/Analyse dauert zu lange (mehrseitige Scans). Bitte in der Liste „Erneut analysieren“ tippen — der Upload ist gespeichert.'
  );
}
