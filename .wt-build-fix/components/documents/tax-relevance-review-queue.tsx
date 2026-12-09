'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Loading } from '@/components/ui/loading';
import { Check, HelpCircle, X } from 'lucide-react';
import toast from 'react-hot-toast';

type QueueDoc = {
  id: string;
  name: string;
  year: number;
  taxAmount?: number | null;
  taxRelevantStatus?: string;
  taxRelevantConfidence?: number | null;
  aiConfidence?: number | null;
  taxCategory?: string | null;
  category?: { name?: string } | null;
};

export function TaxRelevanceReviewQueue() {
  const [docs, setDocs] = useState<QueueDoc[]>([]);
  const [disclaimer, setDisclaimer] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/documents/review-queue');
      if (!res.ok) throw new Error('failed');
      const data = await res.json();
      setDocs(data.documents || []);
      setDisclaimer(data.disclaimerDe || '');
    } catch {
      setDocs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setStatus = async (
    id: string,
    status: 'relevant' | 'not_relevant' | 'unclear'
  ) => {
    setBusyId(id);
    try {
      const body: Record<string, unknown> = { status };
      if (status === 'relevant') body.cockpitIncluded = true;
      const res = await fetch(`/api/documents/${id}/tax-relevance`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error('patch failed');
      toast.success(
        status === 'relevant'
          ? 'Als steuerrelevant bestätigt (unverbindlich)'
          : status === 'not_relevant'
            ? 'Als nicht relevant markiert'
            : 'Bleibt unklar'
      );
      await load();
    } catch {
      toast.error('Aktualisierung fehlgeschlagen');
    } finally {
      setBusyId(null);
    }
  };

  if (loading && docs.length === 0) {
    return (
      <div className="mb-6 rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
        <Loading variant="spinner" size="sm" text="Prüfliste laden…" />
      </div>
    );
  }

  if (!docs.length) return null;

  return (
    <section className="mb-6 rounded-lg border border-amber-200 bg-white p-4 shadow-sm dark:border-amber-900/40 dark:bg-gray-800">
      <h2 className="text-base font-semibold text-gray-900 dark:text-white">
        Prüfliste Steuerrelevanz
      </h2>
      <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
        {disclaimer ||
          'Unklare oder unsichere Belege — bitte bestätigen. Hilfsmittel, keine Steuerberatung.'}
      </p>
      <ul className="mt-3 space-y-2">
        {docs.slice(0, 12).map((d) => (
          <li
            key={d.id}
            className="flex flex-col gap-2 rounded border border-gray-100 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-gray-700"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-gray-900 dark:text-white">
                {d.name}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {d.year}
                {d.taxCategory || d.category?.name
                  ? ` · ${d.taxCategory || d.category?.name}`
                  : ''}
                {' · '}
                Status: {d.taxRelevantStatus || 'unclear'}
                {d.taxRelevantConfidence != null
                  ? ` · Konfidenz ${(d.taxRelevantConfidence * 100).toFixed(0)}%`
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                disabled={busyId === d.id}
                onClick={() => void setStatus(d.id, 'relevant')}
              >
                <Check className="mr-1 h-3.5 w-3.5" />
                Relevant
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyId === d.id}
                onClick={() => void setStatus(d.id, 'not_relevant')}
              >
                <X className="mr-1 h-3.5 w-3.5" />
                Nicht relevant
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busyId === d.id}
                onClick={() => void setStatus(d.id, 'unclear')}
              >
                <HelpCircle className="mr-1 h-3.5 w-3.5" />
                Unklar
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {docs.length > 12 && (
        <p className="mt-2 text-xs text-gray-500">
          +{docs.length - 12} weitere in der Queue
        </p>
      )}
    </section>
  );
}
