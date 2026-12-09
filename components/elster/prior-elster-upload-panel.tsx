'use client';

/**
 * Clear UI: upload a prior ELSTER / Steuerbescheid PDF → preview → confirm
 * then Steuerprofil + virtual baseline. Hilfsmittel only — no auto-submit.
 */

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { DragDrop } from '@/components/ui/drag-drop';
import { uploadLimits } from '@/lib/utils/upload-limits';
import type { BatchAutofillResult } from '@/lib/tax/batch-autofill';
import { BescheidImportPrompt } from '@/components/documents/bescheid-import-prompt';
import { MusterbescheidStructure } from '@/components/tax/musterbescheid-structure';
import {
  fetchWithTimeout,
  pollDocumentAnalysis,
} from '@/lib/client/poll-document-analysis';
import { AlertTriangle, FileText, Loader2, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';

type BescheidClientPreview = {
  detected: boolean;
  documentKind?: 'bescheid' | 'steuererklaerung' | 'other';
  documentKindLabelDe?: string;
  documentId?: string;
  sourceYear: number;
  targetYear: number;
  confidence: number;
  needsReview: true;
  promptDe: string;
  disclaimerDe: string;
  noticeDe: string;
  fields: Array<{
    key: string;
    labelDe: string;
    value: string;
    kind: 'stammdaten' | 'betrag' | 'flag';
  }>;
  lines: Array<{ key: string; labelDe: string; amount: number | null }>;
  extractionNoteDe?: string | null;
  pageCount?: number | null;
  pagesProcessed?: number | null;
  fieldsUpdated?: string[];
};

type Props = {
  /** Tax year for prior return tagging / batch ids context */
  year: number;
  /** Year whose newer Belege are re-applied after profile refresh (defaults to current calendar year) */
  belegeYear?: number;
  /** Called after profile fields may have changed (reload settings / preview). */
  onProfileUpdated?: () => void;
  compact?: boolean;
};

/** Replaces the old opaque toast: "Kein zuverlässiger Bescheid-Text erkannt (Scan ohne Textschicht?)…" */
const SCAN_FALLBACK_DE =
  'Kein verwertbarer Bescheid-Text. Unter Dokumente „Erneut analysieren“ tippen (OCR läuft seitenweise). Alternativ: kleineres Scan-PDF, Text-PDF oder scharfes Handy-Foto (JPG/PNG). Große Scans (~4 MB, viele Seiten) brauchen oft mehrere Minuten.';

export function PriorElsterUploadPanel({
  year,
  belegeYear,
  onProfileUpdated,
  compact = false,
}: Props) {
  const overlayYear = belegeYear ?? new Date().getFullYear();
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'upload' | 'extract' | 'done'>('idle');
  const [progressDe, setProgressDe] = useState<string | null>(null);
  const [bescheidPreview, setBescheidPreview] =
    useState<BescheidClientPreview | null>(null);
  const [readErrorDe, setReadErrorDe] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<BatchAutofillResult | null>(null);

  const runBatch = useCallback(
    async (body: Record<string, unknown>) => {
      const res = await fetch('/api/elster/batch-autofill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Verarbeitung fehlgeschlagen'
        );
      }
      return data as BatchAutofillResult;
    },
    []
  );

  const handleFiles = useCallback(
    async (files: File[]) => {
      if (!files.length || busy) return;
      setBusy(true);
      setBescheidPreview(null);
      setReadErrorDe(null);
      setLastResult(null);
      setProgressDe('Datei wird hochgeladen…');
      setPhase('upload');

      try {
        const formData = new FormData();
        files.slice(0, 5).forEach((f) => formData.append('files', f));
        const up = await fetchWithTimeout('/api/documents/upload', {
          method: 'POST',
          body: formData,
          timeoutMs: 60_000,
        });
        const upData = await up.json().catch(() => ({}));
        if (!up.ok) {
          throw new Error(
            typeof upData.error === 'string' ? upData.error : 'Upload fehlgeschlagen'
          );
        }
        const ids = ((upData.documents || []) as Array<{ id: string }>).map(
          (d) => d.id
        );
        if (!ids.length) {
          throw new Error('Keine Datei hochgeladen');
        }

        setPhase('extract');
        setProgressDe(
          typeof upData.extractionNoteDe === 'string'
            ? upData.extractionNoteDe
            : 'OCR/Analyse im Hintergrund…'
        );

        let preview: BescheidClientPreview | null = null;
        let uploadNote =
          (typeof upData.extractionNoteDe === 'string' && upData.extractionNoteDe) ||
          null;

        if (upData.bescheidImportPreview?.detected) {
          preview = upData.bescheidImportPreview as BescheidClientPreview;
        } else if (upData.analysisPending || ids[0]) {
          const polled = await pollDocumentAnalysis(ids[0], {
            timeoutMs: 300_000,
            absoluteTimeoutMs: 1_080_000,
            retriggerAfterMs: 45_000,
            onProgress: (msg) => setProgressDe(msg),
          });
          if (polled.bescheidImportPreview?.detected) {
            preview = polled.bescheidImportPreview as BescheidClientPreview;
          }
          if (typeof polled.extractionNoteDe === 'string') {
            uploadNote = polled.extractionNoteDe;
          }
        }

        if (preview?.detected) {
          setBescheidPreview(preview);
          toast.success('Bescheid erkannt — bitte Vorschau prüfen und übernehmen');
        } else if (ids[0]) {
          const prevRes = await fetchWithTimeout('/api/tax/bescheid-import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'preview', documentId: ids[0] }),
            timeoutMs: 60_000,
          });
          const prevData = await prevRes.json().catch(() => ({}));
          if (prevRes.ok && prevData.preview?.detected) {
            setBescheidPreview(prevData.preview);
            toast.success('Bescheid erkannt — bitte Vorschau prüfen und übernehmen');
          } else {
            const msg =
              uploadNote ||
              (typeof prevData.preview?.noticeDe === 'string' &&
                prevData.preview.noticeDe) ||
              (typeof prevData.error === 'string' && prevData.error) ||
              SCAN_FALLBACK_DE;
            setReadErrorDe(msg);
            toast.error(msg);
          }
        }
        setPhase('done');
        setProgressDe(null);
      } catch (err) {
        const aborted =
          err instanceof DOMException && err.name === 'AbortError';
        const raw =
          err instanceof Error ? err.message : 'Upload fehlgeschlagen';
        const msg = aborted
          ? 'Zeitüberschreitung. Große Scan-PDFs brauchen oft 5–15 Min. OCR (Seite für Seite). Datei ist gespeichert — unter Dokumente Fortschritt prüfen oder „Erneut analysieren“.'
          : /fehlgeschlagen|Zeitüberschreitung|OCR/i.test(raw)
            ? `${raw} — Datei ist gespeichert. Unter Dokumente „Erneut analysieren“ tippen.`
            : raw;
        setReadErrorDe(msg);
        toast.error(msg);
        setPhase('idle');
        setProgressDe(null);
      } finally {
        setBusy(false);
      }
    },
    [busy]
  );

  const rerunBelege = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setPhase('extract');
    try {
      const result = await runBatch({
        year: overlayYear,
        mode: 'year',
        reanalyze: true,
        applyProfileRefresh: false,
        applyTaxLines: true,
        applyCalculator: true,
        applyImmobilien: true,
        applyHausgeld: true,
      });
      setLastResult(result);
      toast.success(
        `Belege ${overlayYear} erneut angewendet: ${result.summary.ok} ok / ${result.summary.error} Fehler — bitte prüfen`
      );
      onProfileUpdated?.();
      setPhase('done');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Belege-Overlay fehlgeschlagen');
      setPhase('idle');
    } finally {
      setBusy(false);
    }
  }, [busy, onProfileUpdated, overlayYear, runBatch]);

  return (
    <div className="space-y-3 rounded-lg border border-teal-300 bg-teal-50/60 p-4 dark:border-teal-800 dark:bg-teal-950/25">
      <div className="flex items-start gap-2">
        <FileText className="mt-0.5 h-5 w-5 shrink-0 text-teal-700 dark:text-teal-300" />
        <div>
          <h3 className="text-base font-semibold text-gray-900 dark:text-white">
            Steuerprofil aus Vorjahr-Bescheid (bitte prüfen)
          </h3>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            PDF einer früheren ELSTER-Erklärung / Steuerbescheid hochladen. TaxDoc zeigt
            zuerst eine Vorschau — Übernahme nur nach Bestätigung. Hilfsmittel /
            unverbindliche Schätzung — keine Steuerberatung, kein offizieller Bescheid,
            kein ELSTER-Auto-Submit.
          </p>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            Formate: PDF (Text/Scan), JPG/PNG/WEBP, DOCX — altes .DOC bitte als DOCX/PDF.
            Scan-PDFs: OCR_ENABLED + PDF_SCAN_OCR_ENABLED auf Render. Kontextjahr: {year}.
          </p>
        </div>
      </div>

      {!compact && <MusterbescheidStructure compact />}

      {!compact && (
        <DragDrop
          onFilesSelected={handleFiles}
          accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.doc"
          maxSize={uploadLimits.maxFileSizeMB}
          inputId="prior-elster-upload"
          disabled={busy}
        />
      )}

      <div className="flex flex-wrap gap-2">
        {compact && (
          <>
            <input
              id="prior-elster-upload-compact"
              type="file"
              className="hidden"
              accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.doc"
              disabled={busy}
              onChange={(e) => {
                const list = e.target.files;
                if (!list?.length) return;
                void handleFiles(Array.from(list));
                e.target.value = '';
              }}
            />
            <Button
              type="button"
              size="sm"
              disabled={busy}
              leftIcon={
                busy && phase !== 'done' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileText className="h-4 w-4" />
                )
              }
              onClick={() =>
                document.getElementById('prior-elster-upload-compact')?.click()
              }
            >
              Frühere Erklärung hochladen
            </Button>
          </>
        )}
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          leftIcon={
            busy && phase === 'extract' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )
          }
          onClick={() => void rerunBelege()}
        >
          Neuere Belege {overlayYear} erneut anwenden
        </Button>
        <Link
          href={`/steuererklaerung?year=${overlayYear}&step=documents`}
          className="inline-flex items-center text-sm text-teal-800 underline dark:text-teal-200"
        >
          Zu Belegen / Batch
        </Link>
      </div>

      {busy && phase !== 'done' && (
        <p className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          {progressDe ||
            (phase === 'upload'
              ? 'Upload …'
              : 'Bescheid lesen (OCR im Hintergrund, alle Seiten) …')}
        </p>
      )}

      {readErrorDe && (
        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Daten konnten nicht aus dem Dokument gelesen werden</p>
            <p className="mt-1 text-xs opacity-95">{readErrorDe}</p>
          </div>
        </div>
      )}

      {bescheidPreview && (
        <BescheidImportPrompt
          preview={bescheidPreview}
          onDismiss={() => setBescheidPreview(null)}
          onApplied={() => {
            setReadErrorDe(null);
            onProfileUpdated?.();
          }}
        />
      )}

      {lastResult?.summary && (
        <p className="text-xs text-gray-600 dark:text-gray-400">
          Letzter Beleg-Lauf: {lastResult.summary.ok} ok / {lastResult.summary.error}{' '}
          Fehler — unverbindlich, bitte prüfen.
        </p>
      )}
    </div>
  );
}
