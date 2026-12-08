'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Loading } from '@/components/ui/loading';
import {
  AlertTriangle,
  Calculator,
  FileCheck,
  RefreshCw,
  Undo2,
} from 'lucide-react';
import type { LiveTaxCockpit } from '@/lib/tax/live-cockpit';

function eur(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(n);
}

export function LiveTaxCockpitPanel() {
  const year = new Date().getFullYear();
  const [cockpit, setCockpit] = useState<LiveTaxCockpit | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await fetch(`/api/dashboard/cockpit?year=${year}`);
      if (!res.ok) throw new Error('load failed');
      const data = await res.json();
      setCockpit(data.cockpit ?? null);
    } catch {
      setError(true);
      setCockpit(null);
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => {
    void load();
  }, [load]);

  const undoCockpit = async (documentId: string) => {
    setBusyId(documentId);
    try {
      const res = await fetch(`/api/documents/${documentId}/tax-relevance`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cockpitIncluded: false }),
      });
      if (res.ok) await load();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="mb-8 rounded-lg border border-amber-200/80 bg-white p-6 shadow dark:border-amber-900/40 dark:bg-gray-800">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            Virtuelle Vorschau (unverbindlich)
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-gray-600 dark:text-gray-400">
            Live-Cockpit aus bestätigten Belegen, Steuerprofil und Rechner-Entwurf —
            Hilfsmittel / unverbindliche Schätzung. Keine Steuerberatung, kein
            offizieller Bescheid, kein ELSTER-Auto-Submit.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Aktualisieren
        </Button>
      </div>

      {loading && !cockpit ? (
        <Loading variant="spinner" size="sm" text="Lade Vorschau…" />
      ) : error ? (
        <p className="text-sm text-red-600 dark:text-red-400">
          Cockpit konnte nicht geladen werden.
        </p>
      ) : cockpit ? (
        <>
          <div className="mb-4 flex items-start gap-2 rounded-md border border-amber-100 bg-amber-50/80 p-3 text-xs text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{cockpit.disclaimerDe}</span>
          </div>

          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Metric
              label="Geschätzte Steuerlast"
              value={eur(cockpit.estimatedTaxLiability)}
              hint={cockpit.calculatorUsed ? 'aus Rechner-Entwurf' : 'noch keine Basis'}
            />
            <Metric
              label="Zahlungen (Belege)"
              value={eur(cockpit.estimatedPayments)}
              hint="Lohnsteuer / Vorauszahlungen"
            />
            <Metric
              label="Abzüge / mögliche Minderung"
              value={eur(cockpit.deductionTotals.total)}
              hint="Summe typischerweise abziehbarer Positionen (unverbindlich)"
            />
            <Metric
              label="Pauschalen (Referenz)"
              value={eur(cockpit.pauschalenTotal)}
              hint="aus Vorjahr-Baseline"
            />
          </div>

          <div className="mb-4 flex flex-wrap gap-3 text-xs text-gray-600 dark:text-gray-400">
            <span>
              Land: <strong>{cockpit.country}</strong>
              {cockpit.catalogCompleteness !== 'full'
                ? ` · Katalog ${cockpit.catalogCompleteness}`
                : ''}
            </span>
            <span>
              Bestätigt relevant: <strong>{cockpit.buckets.relevantConfirmed}</strong>
            </span>
            <span>
              Unklar (Prüfliste): <strong>{cockpit.buckets.unclear}</strong>
            </span>
            <span>
              Nicht relevant: <strong>{cockpit.buckets.notRelevant}</strong>
            </span>
          </div>

          {cockpit.incompleteNoticeDe && (
            <p className="mb-3 text-xs text-amber-800 dark:text-amber-200">
              {cockpit.incompleteNoticeDe}
            </p>
          )}

          {cockpit.deductibleBuckets?.length > 0 && (
            <div className="mb-4 overflow-x-auto rounded border border-gray-100 dark:border-gray-700">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-gray-50 dark:bg-gray-900/40">
                  <tr>
                    <th className="px-3 py-2 font-medium">Abzugs-Bucket</th>
                    <th className="px-3 py-2 font-medium">Summe</th>
                    <th className="px-3 py-2 font-medium">Hinweis</th>
                  </tr>
                </thead>
                <tbody>
                  {cockpit.deductibleBuckets.map((b) => (
                    <tr
                      key={b.bucket}
                      className="border-t border-gray-100 dark:border-gray-700 align-top"
                    >
                      <td className="px-3 py-1.5">
                        {b.labelDe}
                        <span className="ml-1 text-gray-400">({b.docCount})</span>
                      </td>
                      <td className="px-3 py-1.5">{eur(b.amount)}</td>
                      <td className="max-w-md px-3 py-1.5 text-gray-500">
                        <p>
                          {b.caveatDe ||
                            'Typischerweise abziehbar — bitte prüfen / abhängig von Voraussetzungen'}
                        </p>
                        {b.limitHint && (
                          <div className="mt-2 rounded border border-amber-100 bg-amber-50/70 p-2 text-[11px] text-amber-950 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-50">
                            <p className="font-medium">{b.limitHint.titleDe}</p>
                            <p className="mt-1 leading-snug">{b.limitHint.ruleNoteDe}</p>
                            <p className="mt-1 leading-snug opacity-90">
                              {b.limitHint.estimateNoteDe}
                            </p>
                            {b.limitHint.missingDataNoteDe && (
                              <p className="mt-1 text-amber-800 dark:text-amber-200">
                                {b.limitHint.missingDataNoteDe}
                              </p>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {cockpit.baselineNoticeDe && (
            <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
              {cockpit.baselineNoticeDe}
            </p>
          )}

          {cockpit.baseline?.lines?.length ? (
            <div className="mb-4 overflow-x-auto rounded border border-gray-100 dark:border-gray-700">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-gray-50 dark:bg-gray-900/40">
                  <tr>
                    <th className="px-3 py-2 font-medium">Jahr-Baseline (Referenz)</th>
                    <th className="px-3 py-2 font-medium">Betrag</th>
                  </tr>
                </thead>
                <tbody>
                  {cockpit.baseline.lines
                    .filter((l) => l.amount != null)
                    .map((l) => (
                      <tr key={l.key} className="border-t border-gray-100 dark:border-gray-700">
                        <td className="px-3 py-1.5">{l.labelDe}</td>
                        <td className="px-3 py-1.5">{eur(l.amount)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
              Noch keine Vorjahr-Baseline — laden Sie den Steuerbescheid / die frühere
              ELSTER-PDF unter{' '}
              <Link href="/settings" className="underline">
                Einstellungen
              </Link>{' '}
              oder Dokumente hoch.
            </p>
          )}

          {cockpit.contributions.some((c) => c.included) && (
            <div className="mb-2">
              <h3 className="mb-2 text-sm font-medium text-gray-900 dark:text-white">
                Im Cockpit enthalten (einfach rückgängig)
              </h3>
              <ul className="space-y-1.5">
                {cockpit.contributions
                  .filter((c) => c.included)
                  .slice(0, 8)
                  .map((c) => (
                    <li
                      key={c.documentId}
                      className="flex items-center justify-between gap-2 rounded border border-gray-100 px-2 py-1.5 text-xs dark:border-gray-700"
                    >
                      <span className="truncate">
                        {c.name} · {eur(c.amount)}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busyId === c.documentId}
                        onClick={() => void undoCockpit(c.documentId)}
                      >
                        <Undo2 className="mr-1 h-3 w-3" />
                        Undo
                      </Button>
                    </li>
                  ))}
              </ul>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/documents">
              <Button type="button" size="sm" variant="outline">
                <FileCheck className="mr-1.5 h-3.5 w-3.5" />
                Belege prüfen
              </Button>
            </Link>
            <Link href="/calculator">
              <Button type="button" size="sm" variant="outline">
                <Calculator className="mr-1.5 h-3.5 w-3.5" />
                Rechner-Entwurf
              </Button>
            </Link>
          </div>
        </>
      ) : null}
    </section>
  );
}

function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="rounded-md border border-gray-100 bg-gray-50/80 p-3 dark:border-gray-700 dark:bg-gray-900/30">
      <p className="text-[11px] uppercase tracking-wide text-gray-500 dark:text-gray-400">
        {label}
      </p>
      <p className="mt-1 text-xl font-semibold text-gray-900 dark:text-white">{value}</p>
      <p className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">{hint}</p>
    </div>
  );
}
