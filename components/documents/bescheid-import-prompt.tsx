'use client';

/**
 * After Bescheid upload: ask before writing Stammdaten / virtual baseline.
 * Hilfsmittel only — no ELSTER auto-submit.
 */

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { AlertTriangle, CheckCircle2, FileText, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import type { BescheidImportPreview } from '@/lib/tax/bescheid-import';

type ClientPreview = Omit<
  BescheidImportPreview,
  'baseline' | 'profileExtract' | 'documentKind' | 'documentKindLabelDe'
> & {
  fieldsUpdated?: string[];
  pageCount?: number | null;
  pagesProcessed?: number | null;
  documentKind?: BescheidImportPreview['documentKind'];
  documentKindLabelDe?: string;
};

type Props = {
  preview: ClientPreview;
  onApplied?: () => void;
  onDismiss?: () => void;
};

export function BescheidImportPrompt({ preview, onApplied, onDismiss }: Props) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!preview.detected || !preview.documentId) return null;

  const apply = async () => {
    if (busy || done) return;
    setBusy(true);
    try {
      const res = await fetch('/api/tax/bescheid-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'apply',
          documentId: preview.documentId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Übernahme fehlgeschlagen'
        );
      }
      setDone(true);
      toast.success(
        `Bescheid ${preview.sourceYear} übernommen → Orientierung ${preview.targetYear} (bitte prüfen)`
      );
      onApplied?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Übernahme fehlgeschlagen');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-6 rounded-xl border-2 border-teal-400 bg-teal-50/80 p-5 shadow-sm dark:border-teal-600 dark:bg-teal-950/30">
      <div className="flex items-start gap-3">
        <FileText className="mt-0.5 h-6 w-6 shrink-0 text-teal-700 dark:text-teal-300" />
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold text-gray-900 dark:text-white">
            {preview.promptDe}
          </h3>
          <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
            Erkannt:{' '}
            <strong>
              {preview.documentKindLabelDe || 'Bescheid / Erklärung'}{' '}
              {preview.sourceYear}
            </strong>{' '}
            → Orientierung für <strong>{preview.targetYear}</strong>. Mit „Ja“
            werden <strong>alle</strong> gelisteten Einzelfelder übernommen
            (Status: <em>zur Prüfung</em>) — jederzeit editierbar; Export/ELSTER
            erst nach Bestätigung.
            {preview.pagesProcessed != null && preview.pagesProcessed > 0 && (
              <>
                {' '}
                · Seiten: <strong>{preview.pagesProcessed}</strong>
                {preview.pageCount != null &&
                preview.pageCount !== preview.pagesProcessed
                  ? ` / ${preview.pageCount}`
                  : ''}
                {preview.confidence != null && (
                  <>
                    {' '}
                    · Konfidenz:{' '}
                    <strong>{Math.round(preview.confidence * 100)}%</strong>
                  </>
                )}
              </>
            )}
          </p>
          <div className="mt-2 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50/90 p-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{preview.disclaimerDe}</span>
          </div>

          {preview.extractionNoteDe && (
            <p className="mt-2 text-xs text-amber-800 dark:text-amber-200">
              {preview.extractionNoteDe}
            </p>
          )}

          {preview.fields.length > 0 ? (
            <>
              <p className="mt-2 text-xs text-teal-900 dark:text-teal-100">
                {preview.fields.length} Feld(er) erkannt — vollständige Übernahme,
                nichts wird gesperrt.
              </p>
              <div className="mt-2 max-h-72 overflow-auto rounded-md border border-teal-200 bg-white/80 dark:border-teal-800 dark:bg-gray-900/50">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-teal-100/90 text-xs uppercase tracking-wide text-teal-900 dark:bg-teal-900/60 dark:text-teal-100">
                    <tr>
                      <th className="px-3 py-2">Feld</th>
                      <th className="px-3 py-2">Wert (Vorschau)</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.fields.map((f) => (
                      <tr
                        key={f.key}
                        className="border-t border-teal-100 dark:border-teal-900/50"
                      >
                        <td className="px-3 py-1.5 text-gray-600 dark:text-gray-400">
                          {f.labelDe}
                        </td>
                        <td className="px-3 py-1.5 font-medium text-gray-900 dark:text-white">
                          {f.value}
                        </td>
                        <td className="px-3 py-1.5">
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-900 dark:bg-amber-900/50 dark:text-amber-100">
                            zur Prüfung
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="mt-3 text-sm text-amber-800 dark:text-amber-200">
              {preview.extractionNoteDe?.includes('rechtliche')
                ? preview.extractionNoteDe
                : 'Kaum Felder lesbar — oft nur Hinweis-Seiten ohne Beträge. Alle Seiten (Einkünfte/festgesetzte Steuer) müssen OCR-gelesen werden; sonst Textschicht/Scan prüfen.'}
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            {!done ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || preview.fields.length === 0}
                  onClick={() => void apply()}
                  leftIcon={
                    busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )
                  }
                >
                  Ja, Daten übernehmen
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => onDismiss?.()}
                >
                  Später / manuell
                </Button>
              </>
            ) : (
              <>
                <p className="mr-2 self-center text-sm font-medium text-teal-800 dark:text-teal-200">
                  Übernommen als <em>zur Prüfung</em> — immer editierbar.
                  Ungeprüft bleibt aus Export/ELSTER raus.
                </p>
                <Button type="button" size="sm" variant="secondary" asChild>
                  <Link href="/dashboard#steuer-cockpit">Zum Steuer-Cockpit</Link>
                </Button>
                <Button type="button" size="sm" variant="outline" asChild>
                  <Link href="/settings#steuerprofil">
                    Steuerprofil / Alle bestätigen
                  </Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
