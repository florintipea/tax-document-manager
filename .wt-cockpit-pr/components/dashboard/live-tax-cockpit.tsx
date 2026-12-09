'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Loading } from '@/components/ui/loading';
import {
  AlertTriangle,
  Calculator,
  FileCheck,
  Lightbulb,
  RefreshCw,
  Undo2,
} from 'lucide-react';
import type { LiveTaxCockpit } from '@/lib/tax/live-cockpit';
import { useI18n } from '@/lib/i18n/provider';

function eur(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(n);
}

export function LiveTaxCockpitPanel() {
  const { t } = useI18n();
  /** Prefer translation; never show raw key if locale file lags behind. */
  const tr = (key: string, fallback: string) => {
    const value = t(key);
    return !value || value === key ? fallback : value;
  };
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

  const story = cockpit?.financeStory;
  const refund = story?.refundOrOwedOrientation;
  const refundLabel =
    refund == null
      ? tr('dashboard.cockpit.refundUnknown', 'Differenz')
      : refund >= 0
        ? tr('dashboard.cockpit.refundHint', 'Erstattung-Orientierung')
        : tr('dashboard.cockpit.nachzahlungHint', 'Nachzahlung-Orientierung');

  return (
    <section
      id="steuer-cockpit"
      className="mb-8 scroll-mt-24 rounded-xl border-2 border-amber-400 bg-gradient-to-br from-amber-50 via-white to-white p-6 shadow-md dark:border-amber-500/70 dark:from-amber-950/40 dark:via-gray-800 dark:to-gray-800"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-md bg-amber-500 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-white">
            Steuer-Cockpit
          </div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
            {tr('dashboard.cockpit.title', 'Steuer-Cockpit (unverbindlich)')}
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-gray-700 dark:text-gray-300">
            {tr(
              'dashboard.cockpit.subtitle',
              'Aus Steuerprofil, bestätigten Belegen und Rechner-Entwurf — Hilfsmittel / unverbindliche Schätzung. Keine Steuerberatung, kein offizieller Bescheid, kein ELSTER-Auto-Submit.'
            )}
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
          {tr('dashboard.cockpit.refresh', 'Aktualisieren')}
        </Button>
      </div>

      {loading && !cockpit ? (
        <Loading
          variant="spinner"
          size="sm"
          text={tr('dashboard.cockpit.loading', 'Lade Vorschau…')}
        />
      ) : error ? (
        <p className="text-sm text-red-600 dark:text-red-400">
          {tr('dashboard.cockpit.loadError', 'Cockpit konnte nicht geladen werden.')}
        </p>
      ) : cockpit ? (
        <>
          <div className="mb-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {cockpit.disclaimerDe ||
                'Hilfsmittel / unverbindliche Schätzung — keine Steuerberatung, kein offizieller Bescheid, kein ELSTER-Auto-Submit.'}
            </span>
          </div>

          {/* One composition: Einkommen → Steuerlast → gezahlt → Differenz → Beleg-Minderung */}
          <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {t('dashboard.cockpit.storyLabel', { year: String(cockpit.year) })}
          </div>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Metric
              label={t('dashboard.cockpit.totalIncome')}
              value={eur(story?.totalIncome)}
              hint={
                story?.incomeSource === 'missing'
                  ? t('dashboard.cockpit.incomeMissing')
                  : t('dashboard.cockpit.incomeFromProfile')
              }
            />
            <Metric
              label={t('dashboard.cockpit.taxDue')}
              value={eur(story?.estimatedTaxDue ?? cockpit.estimatedTaxLiability)}
              hint={
                cockpit.calculatorUsed
                  ? t('dashboard.cockpit.taxDueHintCalc')
                  : t('dashboard.cockpit.taxDueHintMissing')
              }
            />
            <Metric
              label={t('dashboard.cockpit.taxPaid')}
              value={eur(story?.taxAlreadyPaid ?? cockpit.estimatedPayments)}
              hint={t('dashboard.cockpit.taxPaidHint')}
            />
            <Metric
              label={refundLabel}
              value={eur(refund != null ? Math.abs(refund) : null)}
              hint={t('dashboard.cockpit.orientationOnly')}
              emphasize={refund != null && refund > 0}
            />
            <Metric
              label={t('dashboard.cockpit.belegSavings')}
              value={eur(story?.estimatedBelegTaxSavings)}
              hint={
                story?.marginalRatePercent != null
                  ? t('dashboard.cockpit.belegSavingsHint', {
                      rate: String(Math.round(story.marginalRatePercent)),
                    })
                  : t('dashboard.cockpit.belegSavingsHintNoRate')
              }
              emphasize
            />
          </div>

          <div className="mb-4 flex flex-wrap gap-3 text-xs text-gray-600 dark:text-gray-400">
            <span>
              {t('dashboard.cockpit.profileBits', {
                klasse: story?.steuerklasse || '—',
                filing:
                  story?.deFilingMode === 'zusammen'
                    ? t('dashboard.cockpit.filingJoint')
                    : t('dashboard.cockpit.filingSingle'),
                kids: String(story?.numberOfChildren ?? 0),
              })}
            </span>
            <span>
              {t('dashboard.cockpit.docCounts', {
                confirmed: String(cockpit.buckets.relevantConfirmed),
                unclear: String(cockpit.buckets.unclear),
              })}
            </span>
            <span>
              {t('dashboard.cockpit.deductionSum')}:{' '}
              <strong>{eur(cockpit.deductionTotals.total)}</strong>
            </span>
          </div>

          {cockpit.incompleteNoticeDe && (
            <p className="mb-3 text-xs text-amber-800 dark:text-amber-200">
              {cockpit.incompleteNoticeDe}
            </p>
          )}

          {/* Weiteres Potenzial */}
          {cockpit.potentialTips?.length > 0 && (
            <div className="mb-4 rounded-md border border-teal-100 bg-teal-50/40 p-4 dark:border-teal-900/40 dark:bg-teal-950/20">
              <div className="mb-2 flex items-center gap-2">
                <Lightbulb className="h-4 w-4 text-teal-700 dark:text-teal-300" />
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                  {t('dashboard.cockpit.potentialTitle')}
                </h3>
              </div>
              <p className="mb-3 text-xs text-gray-600 dark:text-gray-400">
                {t('dashboard.cockpit.potentialSubtitle')}
              </p>
              <ul className="space-y-2.5">
                {cockpit.potentialTips.map((tip) => (
                  <li
                    key={tip.id}
                    className="rounded border border-teal-100/80 bg-white/70 px-3 py-2 dark:border-teal-900/30 dark:bg-gray-900/40"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-gray-900 dark:text-white">
                          {tip.titleDe}
                          {tip.priority === 'high' && (
                            <span className="ml-2 text-[10px] font-normal uppercase tracking-wide text-teal-700 dark:text-teal-300">
                              {t('dashboard.cockpit.priorityHigh')}
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs leading-snug text-gray-600 dark:text-gray-400">
                          {tip.bodyDe}
                        </p>
                      </div>
                      <Link href={tip.href}>
                        <Button type="button" size="sm" variant="ghost">
                          {t('dashboard.cockpit.openTip')}
                        </Button>
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {cockpit.deductibleBuckets?.length > 0 && (
            <div className="mb-4 overflow-x-auto rounded border border-gray-100 dark:border-gray-700">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-gray-50 dark:bg-gray-900/40">
                  <tr>
                    <th className="px-3 py-2 font-medium">
                      {t('dashboard.cockpit.bucketCol')}
                    </th>
                    <th className="px-3 py-2 font-medium">
                      {t('dashboard.cockpit.sumCol')}
                    </th>
                    <th className="px-3 py-2 font-medium">
                      {t('dashboard.cockpit.hintCol')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {cockpit.deductibleBuckets.map((b) => (
                    <tr
                      key={b.bucket}
                      className="border-t border-gray-100 align-top dark:border-gray-700"
                    >
                      <td className="px-3 py-1.5">
                        {b.labelDe}
                        <span className="ml-1 text-gray-400">({b.docCount})</span>
                      </td>
                      <td className="px-3 py-1.5">{eur(b.amount)}</td>
                      <td className="max-w-md px-3 py-1.5 text-gray-500">
                        <p>
                          {b.caveatDe ||
                            t('dashboard.cockpit.typicallyDeductible')}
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
                    <th className="px-3 py-2 font-medium">
                      {t('dashboard.cockpit.baselineCol')}
                    </th>
                    <th className="px-3 py-2 font-medium">
                      {t('dashboard.cockpit.sumCol')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {cockpit.baseline.lines
                    .filter((l) => l.amount != null)
                    .map((l) => (
                      <tr
                        key={l.key}
                        className="border-t border-gray-100 dark:border-gray-700"
                      >
                        <td className="px-3 py-1.5">{l.labelDe}</td>
                        <td className="px-3 py-1.5">{eur(l.amount)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
              {t('dashboard.cockpit.noBaseline')}{' '}
              <Link href="/settings" className="underline">
                {t('dashboard.cockpit.settingsLink')}
              </Link>
              .
            </p>
          )}

          {cockpit.contributions.some((c) => c.included) && (
            <div className="mb-2">
              <h3 className="mb-2 text-sm font-medium text-gray-900 dark:text-white">
                {t('dashboard.cockpit.includedTitle')}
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
                {t('dashboard.cockpit.reviewDocs')}
              </Button>
            </Link>
            <Link href="/calculator">
              <Button type="button" size="sm" variant="outline">
                <Calculator className="mr-1.5 h-3.5 w-3.5" />
                {t('dashboard.cockpit.openCalculator')}
              </Button>
            </Link>
            <Link href="/settings">
              <Button type="button" size="sm" variant="outline">
                {t('dashboard.cockpit.openProfile')}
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
  emphasize,
}: {
  label: string;
  value: string;
  hint: string;
  emphasize?: boolean;
}) {
  return (
    <div
      className={`rounded-md border p-3 ${
        emphasize
          ? 'border-teal-200 bg-teal-50/60 dark:border-teal-800 dark:bg-teal-950/30'
          : 'border-gray-100 bg-gray-50/80 dark:border-gray-700 dark:bg-gray-900/30'
      }`}
    >
      <p className="text-[11px] uppercase tracking-wide text-gray-500 dark:text-gray-400">
        {label}
      </p>
      <p className="mt-1 text-xl font-semibold text-gray-900 dark:text-white">{value}</p>
      <p className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">{hint}</p>
    </div>
  );
}
