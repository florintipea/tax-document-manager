'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronUp, Eye, Pencil, X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { ExtractionFieldsPayload, ExtractedField } from '@/lib/documents/field-evidence';

interface RelatedDoc {
  id: string;
  name: string;
  year: number;
  category?: { name: string } | null;
}

interface DocumentExtractionPanelProps {
  documentId: string;
  documentName: string;
  extractionStatus?: string | null;
  aiConfidence?: number | null;
  onClose: () => void;
  onUpdated?: () => void;
  relatedDocumentNames?: RelatedDoc[];
}

function statusLabelDe(status: string | null | undefined): string {
  switch (status) {
    case 'ok':
      return 'Text extrahiert';
    case 'no_text':
    case 'filename_only':
      return 'Kein Text — nur Dateiname';
    case 'partial':
      return 'Wenig Text extrahiert';
    case 'failed':
      return 'Extraktion fehlgeschlagen';
    default:
      return 'Status unbekannt';
  }
}

function confidencePct(n: number): string {
  return `${Math.round(n * 100)} %`;
}

export function DocumentExtractionPanel({
  documentId,
  documentName,
  extractionStatus: initialStatus,
  aiConfidence,
  onClose,
  onUpdated,
}: DocumentExtractionPanelProps) {
  const [loading, setLoading] = useState(true);
  const [extraction, setExtraction] = useState<ExtractionFieldsPayload | null>(
    null
  );
  const [status, setStatus] = useState<string | null | undefined>(initialStatus);
  const [related, setRelated] = useState<RelatedDoc[]>([]);
  const [plausibilityFlags, setPlausibilityFlags] = useState<
    Array<{
      code: string;
      severity: string;
      messageDe: string;
      needsUserConfirm?: boolean;
    }>
  >([]);
  const [evidenceField, setEvidenceField] = useState<ExtractedField | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/documents/${documentId}`);
        if (!res.ok) throw new Error('load failed');
        const data = await res.json();
        if (cancelled) return;
        setExtraction(data.document?.extraction || null);
        setStatus(
          data.document?.extractionStatus ||
            data.document?.extraction?.status ||
            initialStatus
        );
        setRelated(data.document?.relatedDocuments || []);
        setPlausibilityFlags(
          Array.isArray(data.document?.plausibilityFlags)
            ? data.document.plausibilityFlags
            : []
        );
      } catch {
        if (!cancelled) toast.error('Analyse-Details konnten nicht geladen werden');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [documentId, initialStatus]);

  const noText =
    status === 'no_text' ||
    status === 'filename_only' ||
    (!extraction?.fields?.length && (aiConfidence == null || aiConfidence < 0.55));

  const saveCorrection = async (field: ExtractedField) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/documents/${documentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fieldKey: field.key,
          correctedValue: editValue,
          previousValue:
            field.value === null || field.value === undefined
              ? ''
              : String(field.value),
          previousConfidence: field.confidence,
          useAsGroundTruth: false,
          applyToDocument: true,
        }),
      });
      if (!res.ok) throw new Error('save failed');
      toast.success('Korrektur gespeichert (Qualitätssignal, kein Ground Truth)');
      setEditingKey(null);
      // refresh
      const reload = await fetch(`/api/documents/${documentId}`);
      if (reload.ok) {
        const data = await reload.json();
        setExtraction(data.document?.extraction || null);
      }
      onUpdated?.();
    } catch {
      toast.error('Korrektur fehlgeschlagen');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-3 rounded-lg border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-900/40 p-4">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <h4 className="text-sm font-semibold text-gray-900 dark:text-white">
            Extraktion / Felder
          </h4>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            {documentName} · {statusLabelDe(status)}
            {extraction?.overallConfidence != null && status === 'ok'
              ? ` · gesamt ${confidencePct(extraction.overallConfidence)}`
              : ''}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Schließen">
          <X className="w-4 h-4" />
        </Button>
      </div>

      {noText && (
        <div className="mb-3 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-100">
          Kein Dokumenttext extrahiert (Scan/Foto/leer). Es wird <strong>keine</strong>{' '}
          erfolgreiche Inhaltsanalyse angezeigt — nur Dateiname/Regeln. Tipp: Foto mit
          dem Handy hochladen. Bitte manuell prüfen.
        </div>
      )}

      {plausibilityFlags.length > 0 && (
        <div className="mb-3 rounded-md border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/30 px-3 py-2 text-xs text-orange-950 dark:text-orange-100">
          <p className="font-medium mb-1">
            Plausibilität — bitte bestätigen (keine Auto-Korrektur)
          </p>
          <ul className="space-y-1 list-disc pl-4">
            {plausibilityFlags.map((f) => (
              <li key={f.code}>
                <span className="uppercase tracking-wide text-[10px] opacity-70">
                  {f.severity}
                </span>{' '}
                {f.messageDe}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
        {extraction?.disclaimerDe ||
          'Hilfsmittel / KI-Vorschlag — bitte prüfen. Keine Auto-Abgabe.'}
      </p>

      {loading ? (
        <p className="text-sm text-gray-500">Lade Felder…</p>
      ) : !extraction?.fields?.length ? (
        <p className="text-sm text-gray-500">
          Keine Feld-Extraktion gespeichert (älteres Dokument — neu analysieren).
        </p>
      ) : (
        <ul className="space-y-2">
          {extraction.fields.map((field) => {
            const display =
              field.correctedValue !== undefined && field.correctedValue !== null
                ? field.correctedValue
                : field.value;
            return (
              <li
                key={field.key}
                className="flex flex-wrap items-center gap-2 text-sm border-b border-gray-200/80 dark:border-gray-700 pb-2"
              >
                <span className="w-28 shrink-0 text-gray-600 dark:text-gray-300">
                  {field.labelDe}
                </span>
                {editingKey === field.key ? (
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <input
                      className="flex-1 min-w-[8rem] rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-sm"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                    />
                    <Button
                      size="sm"
                      disabled={saving}
                      onClick={() => saveCorrection(field)}
                    >
                      Speichern
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditingKey(null)}
                    >
                      Abbrechen
                    </Button>
                  </div>
                ) : (
                  <>
                    <span className="font-medium text-gray-900 dark:text-white">
                      {display === null || display === undefined
                        ? '—'
                        : String(display)}
                    </span>
                    {field.correctedValue != null && (
                      <span className="text-xs text-teal-700 dark:text-teal-300">
                        (korrigiert)
                      </span>
                    )}
                    <span className="text-xs px-1.5 py-0.5 rounded bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200">
                      {confidencePct(field.confidence)}
                    </span>
                    {field.evidence && (
                      <Button
                        variant="ghost"
                        size="sm"
                        title="Belegstelle anzeigen"
                        onClick={() =>
                          setEvidenceField(
                            evidenceField?.key === field.key ? null : field
                          )
                        }
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      title="Feld korrigieren"
                      onClick={() => {
                        setEditingKey(field.key);
                        setEditValue(
                          display === null || display === undefined
                            ? ''
                            : String(display)
                        );
                      }}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                  </>
                )}
                {evidenceField?.key === field.key && field.evidence && (
                  <div className="w-full mt-1 text-xs rounded bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 px-2 py-1.5 text-gray-700 dark:text-gray-200">
                    {field.evidence.page != null && (
                      <span className="mr-2">Seite {field.evidence.page}</span>
                    )}
                    <span className="text-gray-500">
                      ({field.evidence.source}){' '}
                    </span>
                    <q>{field.evidence.quote}</q>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {related.length > 0 && (
        <div className="mt-4">
          <h5 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">
            Verwandte Dokumente
          </h5>
          <ul className="flex flex-wrap gap-2">
            {related.map((r) => (
              <li
                key={r.id}
                className="text-xs px-2 py-1 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200"
              >
                {r.name}
                {r.category?.name ? ` · ${r.category.name}` : ''} · {r.year}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Compact toggle used in the document list row */
export function ExtractionToggleButton({
  open,
  onToggle,
  label,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <Button variant="ghost" size="sm" onClick={onToggle} title={label}>
      {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
    </Button>
  );
}
