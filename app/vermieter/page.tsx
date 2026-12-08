'use client';

import Link from 'next/link';
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  FileText,
  HandCoins,
  Users,
  X,
} from 'lucide-react';
import { PublicLandingShell } from '@/components/growth/public-landing-shell';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n/provider';

const PROBLEM_KEYS = [
  'vermieter.problems.belege',
  'vermieter.problems.mietvertrag',
  'vermieter.problems.hausgeld',
  'vermieter.problems.vv',
] as const;

const INCLUDED_KEYS = [
  'vermieter.included.account',
  'vermieter.included.sort',
  'vermieter.included.vvHints',
  'vermieter.included.onboarding',
  'vermieter.included.feedback',
] as const;

const NOT_INCLUDED_KEYS = [
  'vermieter.notIncluded.advice',
  'vermieter.notIncluded.submit',
  'vermieter.notIncluded.eric',
  'vermieter.notIncluded.guarantee',
] as const;

const PILOT_HREF =
  '/beta-anfrage?utm_source=vermieter&utm_medium=landing&utm_campaign=vermieter_pilot';

export default function VermieterPage() {
  const { t } = useI18n();

  return (
    <PublicLandingShell>
      <div className="mx-auto max-w-xl">
        <div className="mb-6 text-center">
          <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-900/40">
            <Building2 className="h-6 w-6 text-blue-700 dark:text-blue-300" />
          </div>
          <h1 className="mb-2 text-2xl font-bold text-gray-900 dark:text-white sm:text-3xl">
            {t('vermieter.title')}
          </h1>
          <p className="text-gray-600 dark:text-gray-400">{t('vermieter.subtitle')}</p>
          <p className="mt-2 text-sm text-gray-500">{t('vermieter.audience')}</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2 text-xs">
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
              {t('landing.trustNoAdvice')}
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {t('landing.trustNoAutoSubmit')}
            </span>
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">
              {t('vermieter.prepBadge')}
            </span>
          </div>
        </div>

        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          {t('vermieter.disclaimer')}
        </div>

        <section className="mb-6 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
            <ClipboardList className="h-5 w-5 text-blue-600" />
            {t('vermieter.problemTitle')}
          </h2>
          <ul className="space-y-2.5">
            {PROBLEM_KEYS.map((key) => (
              <li key={key} className="flex gap-2 text-sm text-gray-700 dark:text-gray-300">
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                {t(key)}
              </li>
            ))}
          </ul>
        </section>

        <section className="mb-6 rounded-2xl border border-blue-200 bg-blue-50/80 p-5 dark:border-blue-900 dark:bg-blue-950/30">
          <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
            <HandCoins className="h-5 w-5 text-blue-600" />
            {t('vermieter.offerTitle')}
          </h2>
          <p className="mb-1 text-3xl font-bold text-gray-900 dark:text-white">
            {t('vermieter.price')}
          </p>
          <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">{t('vermieter.priceHint')}</p>
          <p className="mb-4 text-sm text-gray-700 dark:text-gray-300">{t('vermieter.offerBody')}</p>
          <Button asChild variant="primary" className="w-full sm:w-auto">
            <Link href={PILOT_HREF}>{t('vermieter.cta')}</Link>
          </Button>
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{t('vermieter.ctaHint')}</p>
        </section>

        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-emerald-200 bg-white p-5 dark:border-emerald-900 dark:bg-gray-800">
            <h3 className="mb-3 flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="h-5 w-5" />
              {t('vermieter.includedTitle')}
            </h3>
            <ul className="space-y-2 text-sm text-gray-700 dark:text-gray-300">
              {INCLUDED_KEYS.map((key) => (
                <li key={key} className="flex gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{t(key)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border border-red-200 bg-white p-5 dark:border-red-900 dark:bg-gray-800">
            <h3 className="mb-3 flex items-center gap-2 font-semibold text-red-800 dark:text-red-200">
              <X className="h-5 w-5" />
              {t('vermieter.notIncludedTitle')}
            </h3>
            <ul className="space-y-2 text-sm text-gray-700 dark:text-gray-300">
              {NOT_INCLUDED_KEYS.map((key) => (
                <li key={key} className="flex gap-2">
                  <X className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                  <span>{t(key)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <section className="mb-6 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
          <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
            <Users className="h-5 w-5 text-blue-600" />
            {t('vermieter.associationTitle')}
          </h2>
          <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
            {t('vermieter.associationBody')}
          </p>
          <Button asChild variant="outline" className="w-full sm:w-auto">
            <Link href={PILOT_HREF}>{t('vermieter.associationCta')}</Link>
          </Button>
        </section>

        <div className="flex flex-col gap-3 sm:flex-row">
          <Button asChild variant="outline" className="flex-1">
            <Link href="/beleg-check">{t('growthNav.belegCheck')}</Link>
          </Button>
          <Button asChild variant="outline" className="flex-1">
            <Link href="/pricing">{t('pricing.nav')}</Link>
          </Button>
        </div>

        <p className="mt-6 text-center text-xs text-gray-500 dark:text-gray-400">
          {t('vermieter.footerNote')}
        </p>
      </div>
    </PublicLandingShell>
  );
}
