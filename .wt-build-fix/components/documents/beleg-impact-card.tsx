'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Check, TrendingDown, X } from 'lucide-react';
import type { BelegImpactPreview } from '@/lib/tax/beleg-impact';
import toast from 'react-hot-toast';

type Props = {
  impacts: BelegImpactPreview[];
  onDismiss?: () => void;
  onConfirmed?: () => void;
};

function eur(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 2,
  }).format(n);
}

export function BelegImpactCard({ impacts, onDismiss, onConfirmed }: Props) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [items, setItems] = useState(impacts);

  if (!items.length) return null;

  const confirmRelevant = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/documents/${id}/tax-relevance`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'relevant', cockpitIncluded: true }),
      });
      if (!res.ok) throw new Error('failed');
      toast.success(
        'Als relevant bestätigt — fließt in die virtuelle Vorschau (unverbindlich)'
      );
      setItems((prev) =>
        prev.map((p) =>
          p.documentId === id
            ? {
                ...p,
                taxRelevantStatus: 'relevant',
                cockpitIncluded: true,
                needsReview: p.isHealthReceipt,
              }
            : p
        )
      );
      onConfirmed?.();
    } catch {
      toast.error('Bestätigung fehlgeschlagen');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="mb-6 rounded-lg border border-teal-200 bg-white p-4 shadow-sm dark:border-teal-900/50 dark:bg-gray-800">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">
            Sofort-Effekt (unverbindlich)
          </h2>
          <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
            Belegbetrag → Kategorie → geschätzte absetzbare Position / mögliche
            Steuerminderung. Keine offizielle Minderung Ihrer Steuer.
          </p>
        </div>
        {onDismiss && (
          <Button type="button" size="sm" variant="ghost" onClick={onDismiss}>
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      <ul className="space-y-3">
        {items.map((impact) => (
          <li
            key={impact.documentId}
            className="rounded-md border border-gray-100 p-3 dark:border-gray-700"
          >
            <p className="truncate text-sm font-medium text-gray-900 dark:text-white">
              {impact.fileName}
            </p>
            <div className="mt-2 grid gap-1 text-xs text-gray-600 dark:text-gray-400 sm:grid-cols-3">
              <span>
                Betrag:{' '}
                <strong className="text-gray-900 dark:text-white">
                  {eur(impact.amount)}
                </strong>
              </span>
              <span>
                Kategorie:{' '}
                <strong className="text-gray-900 dark:text-white">
                  {impact.categoryLabelDe}
                </strong>
              </span>
              <span>
                Status: {impact.taxRelevantStatus}
                {impact.cockpitIncluded ? ' · im Cockpit' : ''}
              </span>
            </div>

            {impact.amountMissing ? (
              <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Kein Betrag erkannt — bitte prüfen. Keine geschätzte Minderung ohne
                Betrag.
              </p>
            ) : (
              <div className="mt-2 flex items-start gap-2 rounded bg-teal-50/80 p-2 text-xs text-teal-950 dark:bg-teal-950/40 dark:text-teal-100">
                <TrendingDown className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">{impact.effectLabelDe}</p>
                  {impact.anlageHintDe && (
                    <p className="mt-0.5 opacity-90">
                      Zuordnung: {impact.anlageHintDe}
                    </p>
                  )}
                  {impact.roughTaxSavingNoteDe && (
                    <p className="mt-1 opacity-90">{impact.roughTaxSavingNoteDe}</p>
                  )}
                </div>
              </div>
            )}

            <p className="mt-2 text-[11px] leading-snug text-gray-600 dark:text-gray-300">
              {impact.typicallyDeductibleNoteDe}
            </p>
            {impact.caveatDe && (
              <p className="mt-1 text-[11px] leading-snug text-gray-500 dark:text-gray-400">
                {impact.caveatDe}
              </p>
            )}
            {impact.incompleteNoticeDe && (
              <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                {impact.incompleteNoticeDe}
              </p>
            )}
            <p className="mt-1 text-[11px] text-gray-400">{impact.disclaimerDe}</p>

            <div className="mt-3 flex flex-wrap gap-2">
              {impact.taxRelevantStatus !== 'relevant' && (
                <Button
                  type="button"
                  size="sm"
                  disabled={busyId === impact.documentId || impact.amountMissing}
                  onClick={() => void confirmRelevant(impact.documentId)}
                >
                  <Check className="mr-1 h-3.5 w-3.5" />
                  Relevant bestätigen
                </Button>
              )}
              <Link href="/dashboard">
                <Button type="button" size="sm" variant="outline">
                  Live-Cockpit öffnen
                </Button>
              </Link>
            </div>

            {(impact.limitHint || impact.zumutbareBelastung) && (
              <div className="mt-3 border-t border-amber-200/80 pt-3 dark:border-amber-900/50">
                <p className="text-[11px] font-medium uppercase tracking-wide text-amber-900 dark:text-amber-100">
                  {(impact.limitHint || impact.zumutbareBelastung)!.titleDe}
                </p>
                <p className="mt-1 text-xs leading-snug text-amber-950 dark:text-amber-50">
                  {(impact.limitHint || impact.zumutbareBelastung)!.ruleNoteDe}
                </p>
                <p className="mt-2 text-xs leading-snug text-amber-900/90 dark:text-amber-100/90">
                  {
                    (impact.limitHint || impact.zumutbareBelastung)!
                      .estimateNoteDe
                  }
                </p>
                {(impact.limitHint || impact.zumutbareBelastung)!
                  .missingDataNoteDe && (
                  <p className="mt-1.5 text-[11px] leading-snug text-amber-800 dark:text-amber-200">
                    {
                      (impact.limitHint || impact.zumutbareBelastung)!
                        .missingDataNoteDe
                    }
                  </p>
                )}
                <p className="mt-1.5 text-[10px] text-amber-700/80 dark:text-amber-300/80">
                  {(impact.limitHint || impact.zumutbareBelastung)!.disclaimerDe}
                </p>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
