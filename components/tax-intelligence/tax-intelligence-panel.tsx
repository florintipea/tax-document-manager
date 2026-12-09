'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  Brain,
  CheckCircle2,
  FlaskConical,
  Lightbulb,
  Shield,
  UserRound,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Loading } from '@/components/ui/loading';
import type {
  TaxIntelligenceConsent,
  TaxIntelligencePurposeKey,
} from '@/lib/tax/intelligence-consent';
import { TAX_INTELLIGENCE_PURPOSE_KEYS } from '@/lib/tax/intelligence-consent';

type TabId = 'consent' | 'profile' | 'optimizer' | 'learn' | 'simulator';

type OptimizationHit = {
  id: string;
  titleDe: string;
  bodyDe: string;
  eligibilityDe: string;
  evidenceNeededDe: string;
  caveatDe: string;
  priority: string;
  href: string;
  source: string;
};

type LearningCard = {
  id: string;
  titleDe: string;
  summaryDe: string;
  bodyDe: string;
  relatedHref?: string;
};

type TiPayload = {
  taxIntelligenceEnabled: boolean;
  consent: TaxIntelligenceConsent;
  purposeLabelsDe: Record<string, string>;
  legal: {
    bannerDe: string;
    documentCoreDe: string;
    stbergDe: string;
    noGuaranteedSavingsDe: string;
    noAutoElsterDe: string;
    dsgvoProfilingDe: string;
    rightToCorrectWithdrawDe: string;
    consentNoticeDe: string;
  };
  features?: {
    optimizer: boolean;
    learning: boolean;
    simulator: boolean;
    personalizedHints: boolean;
  };
  profileSummary?: {
    name: string | null;
    steuerklasse: string | null;
    deFilingMode: string | null;
    numberOfChildren: number;
    pendingReviewCount: number;
  };
  provenance?: {
    flowDe: string;
    pendingReviewCount: number;
    fields: Record<
      string,
      {
        status: string;
        trust: string | null;
        year: number | null;
        labelDe: string;
        needsReview: boolean;
      }
    >;
  };
  optimization?: {
    disclaimerDe: string;
    hits: OptimizationHit[];
  } | null;
  learning?: {
    disclaimerDe: string;
    cards: LearningCard[];
  } | null;
  simulator?: {
    disclaimerDe: string;
    baselineIncome: number;
    baselineTaxWithheld: number;
    baselineWerbungskosten: number;
    baselineHomeoffice: number;
  } | null;
  messageDe?: string;
};

function formatEur(n: number) {
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(n);
}

const TABS: { id: TabId; label: string; icon: typeof Brain }[] = [
  { id: 'consent', label: 'Einwilligung', icon: Shield },
  { id: 'profile', label: 'Profil / Fakten', icon: UserRound },
  { id: 'optimizer', label: 'Optimierer', icon: Lightbulb },
  { id: 'learn', label: 'Lernzentrum', icon: BookOpen },
  { id: 'simulator', label: 'Simulator', icon: FlaskConical },
];

function tabFromSearch(): TabId {
  if (typeof window === 'undefined') return 'consent';
  const t = new URLSearchParams(window.location.search).get('tab');
  if (
    t === 'consent' ||
    t === 'profile' ||
    t === 'optimizer' ||
    t === 'learn' ||
    t === 'simulator'
  ) {
    return t;
  }
  return 'consent';
}

export function TaxIntelligencePanel() {
  const [tab, setTab] = useState<TabId>('consent');
  const [data, setData] = useState<TiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [purposeDraft, setPurposeDraft] = useState<
    Record<TaxIntelligencePurposeKey, boolean> | null
  >(null);

  const [simIncome, setSimIncome] = useState(0);
  const [simWk, setSimWk] = useState(0);
  const [simHo, setSimHo] = useState(0);
  const [simBusy, setSimBusy] = useState(false);
  const [simResult, setSimResult] = useState<{
    deltaTaxOwed: number;
    deltaRefundOrOwed: number;
    baseline: { taxOwed: number; refundOrOwed: number };
    scenario: { taxOwed: number; refundOrOwed: number };
    disclaimerDe: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/tax-intelligence');
      const json = (await res.json().catch(() => ({}))) as TiPayload & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || 'Laden fehlgeschlagen');
      }
      setData(json);
      const purposes = {} as Record<TaxIntelligencePurposeKey, boolean>;
      for (const key of TAX_INTELLIGENCE_PURPOSE_KEYS) {
        purposes[key] = Boolean(json.consent?.purposes?.[key]?.granted);
      }
      setPurposeDraft(purposes);
      if (json.simulator) {
        setSimIncome(json.simulator.baselineIncome || 0);
        setSimWk(json.simulator.baselineWerbungskosten || 0);
        setSimHo(json.simulator.baselineHomeoffice || 0);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fehler');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setTab(tabFromSearch());
    void load();
  }, [load]);

  const setTabAndUrl = (next: TabId) => {
    setTab(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', next);
      window.history.replaceState({}, '', url.toString());
    }
  };

  const saveConsent = async (withdraw = false) => {
    setSaving(true);
    setError(null);
    try {
      const body = withdraw
        ? { withdrawIntelligenceConsent: true }
        : {
            intelligenceConsent: {
              purposes: purposeDraft ?? undefined,
              personalizedHints: purposeDraft?.personalized_hints,
              productImprovement: purposeDraft?.product_improvement,
            },
          };
      const res = await fetch('/api/user/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof json.error === 'string' ? json.error : 'Speichern fehlgeschlagen'
        );
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fehler');
    } finally {
      setSaving(false);
    }
  };

  const runSim = async () => {
    setSimBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/tax-intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'simulate',
          income: simIncome,
          werbungskosten: simWk,
          homeoffice: simHo,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof json.error === 'string' ? json.error : 'Simulation fehlgeschlagen'
        );
      }
      setSimResult(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fehler');
    } finally {
      setSimBusy(false);
    }
  };

  const enabled = data?.taxIntelligenceEnabled === true;

  const gatedTabs = useMemo(() => {
    if (!enabled) return new Set<TabId>(['consent']);
    return new Set<TabId>([
      'consent',
      'profile',
      ...(data?.features?.optimizer ? (['optimizer'] as TabId[]) : []),
      ...(data?.features?.learning ? (['learn'] as TabId[]) : []),
      ...(data?.features?.simulator ? (['simulator'] as TabId[]) : []),
    ]);
  }, [enabled, data?.features]);

  if (loading && !data) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loading variant="spinner" size="lg" text="Tax Intelligence wird geladen…" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100">
        <p className="font-medium">{data?.legal.bannerDe}</p>
        <p className="mt-1 text-xs opacity-90">{data?.legal.documentCoreDe}</p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const locked = !gatedTabs.has(t.id);
          return (
            <button
              key={t.id}
              type="button"
              disabled={locked && t.id !== 'consent'}
              onClick={() => setTabAndUrl(t.id)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition ${
                tab === t.id
                  ? 'border-blue-500 bg-blue-50 text-blue-900 dark:border-blue-400 dark:bg-blue-950/50 dark:text-blue-100'
                  : locked
                    ? 'cursor-not-allowed border-gray-200 text-gray-400 dark:border-gray-700'
                    : 'border-gray-200 bg-white text-gray-800 hover:border-blue-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100'
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'consent' && data && purposeDraft && (
        <section className="space-y-4 rounded-lg border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
            <Shield className="h-5 w-5" />
            Einwilligung & Transparenz
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {data.legal.consentNoticeDe}
          </p>
          <ul className="space-y-1 text-xs text-gray-600 dark:text-gray-400">
            <li>{data.legal.stbergDe}</li>
            <li>{data.legal.noGuaranteedSavingsDe}</li>
            <li>{data.legal.noAutoElsterDe}</li>
            <li>{data.legal.dsgvoProfilingDe}</li>
            <li>{data.legal.rightToCorrectWithdrawDe}</li>
          </ul>
          <div className="space-y-3">
            {TAX_INTELLIGENCE_PURPOSE_KEYS.map((key) => (
              <label
                key={key}
                className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200"
              >
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={purposeDraft[key]}
                  onChange={(e) =>
                    setPurposeDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            [key]: e.target.checked,
                            ...(key === 'tax_intelligence' && e.target.checked
                              ? {
                                  personalized_hints: true,
                                  optimizer: true,
                                  learning_center: true,
                                  scenario_simulator: true,
                                  profiling: true,
                                }
                              : {}),
                          }
                        : prev
                    )
                  }
                />
                <span>
                  {data.purposeLabelsDe[key] || key}
                  {data.consent.purposes[key]?.updatedAt ? (
                    <span className="mt-0.5 block text-xs text-gray-500">
                      Zuletzt:{' '}
                      {new Date(
                        data.consent.purposes[key].updatedAt!
                      ).toLocaleString('de-DE')}
                    </span>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              isLoading={saving}
              disabled={saving}
              onClick={() => void saveConsent(false)}
            >
              Einwilligung speichern
            </Button>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => void saveConsent(true)}
            >
              Alle widerrufen
            </Button>
            <Link
              href="/documents"
              className="inline-flex items-center text-sm text-blue-700 underline dark:text-blue-300"
            >
              Zur Document Intelligence
            </Link>
          </div>
          {!enabled && data.messageDe && (
            <p className="text-sm text-amber-800 dark:text-amber-200">
              {data.messageDe}
            </p>
          )}
        </section>
      )}

      {tab === 'profile' && enabled && data?.provenance && (
        <section className="space-y-4 rounded-lg border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
            <UserRound className="h-5 w-5" />
            Profil & Fakten-Lage
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {data.provenance.flowDe}
          </p>
          {data.profileSummary && (
            <div className="grid gap-2 text-sm text-gray-800 dark:text-gray-200 sm:grid-cols-2">
              <p>
                Name: {data.profileSummary.name || '—'}
              </p>
              <p>Steuerklasse: {data.profileSummary.steuerklasse || '—'}</p>
              <p>Veranlagung: {data.profileSummary.deFilingMode || '—'}</p>
              <p>
                Zur Prüfung:{' '}
                {data.profileSummary.pendingReviewCount} Feld(er)
              </p>
            </div>
          )}
          <div className="max-h-72 overflow-auto rounded border border-gray-100 dark:border-gray-700">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 dark:bg-gray-900/50">
                <tr>
                  <th className="px-3 py-2">Feld</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Trust</th>
                  <th className="px-3 py-2">Jahr</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(data.provenance.fields).map(([key, f]) => (
                  <tr
                    key={key}
                    className="border-t border-gray-100 dark:border-gray-700"
                  >
                    <td className="px-3 py-1.5 font-mono">{key}</td>
                    <td className="px-3 py-1.5">{f.labelDe}</td>
                    <td className="px-3 py-1.5">{f.trust || '—'}</td>
                    <td className="px-3 py-1.5">{f.year ?? '—'}</td>
                  </tr>
                ))}
                {Object.keys(data.provenance.fields).length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-3 py-4 text-gray-500"
                    >
                      Noch keine Provenienz-Metadaten — Belege/Bescheid
                      importieren oder Profil in den Einstellungen pflegen.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/settings">
              <Button variant="outline" size="sm">
                Steuerprofil bearbeiten
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                setSaving(true);
                try {
                  await fetch('/api/user/settings', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ confirmAllProfileFields: true }),
                  });
                  await load();
                } finally {
                  setSaving(false);
                }
              }}
            >
              <CheckCircle2 className="mr-1 h-4 w-4" />
              Alle Felder bestätigen
            </Button>
          </div>
        </section>
      )}

      {tab === 'optimizer' && enabled && (
        <section className="space-y-4 rounded-lg border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
            <Lightbulb className="h-5 w-5" />
            Optimierer (regelbasiert)
          </h2>
          {!data?.features?.optimizer && (
            <p className="text-sm text-amber-800">
              Bitte Zweck „Optimierer“ in der Einwilligung aktivieren.
            </p>
          )}
          {data?.optimization && (
            <>
              <p className="text-xs text-gray-600 dark:text-gray-400">
                {data.optimization.disclaimerDe}
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                {data.optimization.hits.map((hit) => (
                  <article
                    key={hit.id}
                    className="rounded-lg border border-blue-100 p-4 dark:border-blue-900"
                  >
                    <p className="font-medium text-gray-900 dark:text-white">
                      {hit.titleDe}
                    </p>
                    <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
                      {hit.bodyDe}
                    </p>
                    <ul className="mt-2 space-y-1 text-xs text-gray-500 dark:text-gray-400">
                      <li>
                        <strong>Eignung:</strong> {hit.eligibilityDe}
                      </li>
                      <li>
                        <strong>Nachweise:</strong> {hit.evidenceNeededDe}
                      </li>
                      <li>
                        <strong>Hinweis:</strong> {hit.caveatDe}
                      </li>
                    </ul>
                    <Link
                      href={hit.href}
                      className="mt-2 inline-block text-sm text-blue-700 underline dark:text-blue-300"
                    >
                      Weiter
                    </Link>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'learn' && enabled && (
        <section className="space-y-4 rounded-lg border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
            <BookOpen className="h-5 w-5" />
            Lernzentrum
          </h2>
          {!data?.features?.learning && (
            <p className="text-sm text-amber-800">
              Bitte Zweck „Lernzentrum“ in der Einwilligung aktivieren.
            </p>
          )}
          {data?.learning && (
            <>
              <p className="text-xs text-gray-600 dark:text-gray-400">
                {data.learning.disclaimerDe}
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                {data.learning.cards.map((card) => (
                  <article
                    key={card.id}
                    className="rounded-lg border border-gray-100 p-4 dark:border-gray-700"
                  >
                    <p className="font-medium text-gray-900 dark:text-white">
                      {card.titleDe}
                    </p>
                    <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
                      {card.summaryDe}
                    </p>
                    <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                      {card.bodyDe}
                    </p>
                    {card.relatedHref && (
                      <Link
                        href={card.relatedHref}
                        className="mt-2 inline-block text-sm text-blue-700 underline dark:text-blue-300"
                      >
                        Mehr
                      </Link>
                    )}
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'simulator' && enabled && (
        <section className="space-y-4 rounded-lg border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
            <FlaskConical className="h-5 w-5" />
            Szenario-Simulator
          </h2>
          {!data?.features?.simulator && (
            <p className="text-sm text-amber-800">
              Bitte Zweck „Simulator“ in der Einwilligung aktivieren.
            </p>
          )}
          {data?.simulator && (
            <>
              <p className="text-xs text-gray-600 dark:text-gray-400">
                {data.simulator.disclaimerDe}
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-sm">
                  Einkommen (€)
                  <input
                    type="number"
                    min={0}
                    className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 dark:border-gray-600 dark:bg-gray-900"
                    value={simIncome}
                    onChange={(e) => setSimIncome(Number(e.target.value) || 0)}
                  />
                </label>
                <label className="text-sm">
                  Werbungskosten (€)
                  <input
                    type="number"
                    min={0}
                    className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 dark:border-gray-600 dark:bg-gray-900"
                    value={simWk}
                    onChange={(e) => setSimWk(Number(e.target.value) || 0)}
                  />
                </label>
                <label className="text-sm">
                  Homeoffice (€)
                  <input
                    type="number"
                    min={0}
                    className="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 dark:border-gray-600 dark:bg-gray-900"
                    value={simHo}
                    onChange={(e) => setSimHo(Number(e.target.value) || 0)}
                  />
                </label>
              </div>
              <Button
                variant="primary"
                isLoading={simBusy}
                disabled={simBusy}
                onClick={() => void runSim()}
              >
                Illustratives Delta berechnen
              </Button>
              {simResult && (
                <div className="rounded-lg border border-gray-100 bg-gray-50 p-4 text-sm dark:border-gray-700 dark:bg-gray-900/40">
                  <p className="text-xs text-gray-500">{simResult.disclaimerDe}</p>
                  <p className="mt-2">
                    Baseline Steuerlast: {formatEur(simResult.baseline.taxOwed)}
                  </p>
                  <p>
                    Szenario Steuerlast: {formatEur(simResult.scenario.taxOwed)}
                  </p>
                  <p className="mt-1 font-medium">
                    Δ Steuerlast (illustrativ):{' '}
                    {formatEur(simResult.deltaTaxOwed)}
                    {simResult.deltaTaxOwed > 0
                      ? ' (niedriger im Szenario — keine Garantie)'
                      : ''}
                  </p>
                  <p>
                    Δ Erstattung/Nachzahlung-Orientierung:{' '}
                    {formatEur(simResult.deltaRefundOrOwed)}
                  </p>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
