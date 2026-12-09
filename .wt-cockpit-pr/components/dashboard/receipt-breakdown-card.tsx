'use client';

import { Info } from 'lucide-react';
import { useI18n } from '@/lib/i18n/provider';
import type { ReceiptBreakdown } from '@/lib/dashboard/finance-overview';

function formatEur(value: number, locale: string) {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 2,
  }).format(value);
}

const KIND_LABEL: Record<string, string> = {
  income: 'dashboard.receipts.kindIncome',
  expense: 'dashboard.receipts.kindExpense',
  tax_payment: 'dashboard.receipts.kindTaxPayment',
  unknown: 'dashboard.receipts.kindUnknown',
};

interface Props {
  receipts: ReceiptBreakdown | null | undefined;
  loading?: boolean;
}

export function ReceiptBreakdownCard({ receipts, loading }: Props) {
  const { t, locale } = useI18n();

  if (loading) {
    return (
      <div className="rounded-lg bg-white p-6 shadow dark:bg-gray-800 md:col-span-3">
        <p className="text-sm text-gray-500">{t('common.loading')}</p>
      </div>
    );
  }

  if (!receipts || receipts.documentCountWithAmount === 0) {
    return (
      <div className="rounded-lg bg-white p-6 shadow dark:bg-gray-800 md:col-span-3">
        <p className="mb-1 text-sm font-medium text-gray-900 dark:text-white">
          {t('dashboard.receipts.title')}
        </p>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {t('dashboard.receipts.empty')}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg bg-white p-6 shadow dark:bg-gray-800 md:col-span-3">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-gray-900 dark:text-white">
            {t('dashboard.receipts.title')}
          </p>
          <p
            className="mt-0.5 flex items-start gap-1 text-xs text-gray-500 dark:text-gray-400"
            title={t('dashboard.receipts.tooltip')}
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>{t('dashboard.receipts.subtitle')}</span>
          </p>
        </div>
        <p className="text-lg font-bold text-gray-900 dark:text-white">
          {formatEur(receipts.total, locale)}
        </p>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-md bg-blue-50 px-3 py-2 dark:bg-blue-950/40">
          <p className="text-[11px] text-blue-700/80 dark:text-blue-300/80">
            {t('dashboard.receipts.kindIncome')}
          </p>
          <p className="text-sm font-semibold text-blue-800 dark:text-blue-200">
            {formatEur(receipts.income, locale)}
          </p>
        </div>
        <div className="rounded-md bg-teal-50 px-3 py-2 dark:bg-teal-950/40">
          <p className="text-[11px] text-teal-700/80 dark:text-teal-300/80">
            {t('dashboard.receipts.kindExpense')}
          </p>
          <p className="text-sm font-semibold text-teal-800 dark:text-teal-200">
            {formatEur(receipts.expenses, locale)}
          </p>
        </div>
        <div className="rounded-md bg-amber-50 px-3 py-2 dark:bg-amber-950/40">
          <p className="text-[11px] text-amber-800/80 dark:text-amber-200/80">
            {t('dashboard.receipts.kindTaxPayment')}
          </p>
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-100">
            {formatEur(receipts.taxPayments, locale)}
          </p>
        </div>
        <div className="rounded-md bg-gray-50 px-3 py-2 dark:bg-gray-700/50">
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            {t('dashboard.receipts.kindUnknown')}
          </p>
          <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">
            {formatEur(receipts.unclassified, locale)}
          </p>
        </div>
      </div>

      {receipts.byYear.length > 0 && (
        <div className="mb-4">
          <p className="mb-1.5 text-xs font-medium text-gray-700 dark:text-gray-300">
            {t('dashboard.receipts.byYear')}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[320px] text-left text-xs">
              <thead>
                <tr className="border-b border-gray-100 text-gray-500 dark:border-gray-700">
                  <th className="py-1 pr-2 font-medium">{t('dashboard.receipts.year')}</th>
                  <th className="py-1 pr-2 font-medium">{t('dashboard.receipts.kindIncome')}</th>
                  <th className="py-1 pr-2 font-medium">{t('dashboard.receipts.kindExpense')}</th>
                  <th className="py-1 pr-2 font-medium">{t('dashboard.receipts.kindTaxPayment')}</th>
                  <th className="py-1 font-medium">{t('dashboard.receipts.total')}</th>
                </tr>
              </thead>
              <tbody>
                {receipts.byYear.map((row) => (
                  <tr
                    key={row.year}
                    className="border-b border-gray-50 dark:border-gray-700/60"
                  >
                    <td className="py-1.5 pr-2 font-medium text-gray-900 dark:text-white">
                      {row.year}
                    </td>
                    <td className="py-1.5 pr-2 text-gray-700 dark:text-gray-300">
                      {formatEur(row.income, locale)}
                    </td>
                    <td className="py-1.5 pr-2 text-gray-700 dark:text-gray-300">
                      {formatEur(row.expenses, locale)}
                    </td>
                    <td className="py-1.5 pr-2 text-gray-700 dark:text-gray-300">
                      {formatEur(row.taxPayments, locale)}
                    </td>
                    <td className="py-1.5 text-gray-900 dark:text-white">
                      {formatEur(row.total, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {receipts.byCategory.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-gray-700 dark:text-gray-300">
            {t('dashboard.receipts.byCategory')}
          </p>
          <ul className="grid gap-1 sm:grid-cols-2">
            {receipts.byCategory.slice(0, 8).map((row) => (
              <li
                key={`${row.category}-${row.kind}`}
                className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs hover:bg-gray-50 dark:hover:bg-gray-700/40"
              >
                <span className="truncate text-gray-700 dark:text-gray-300">
                  {row.category}
                  <span className="ml-1 text-[10px] uppercase text-gray-400">
                    ({t(KIND_LABEL[row.kind] || KIND_LABEL.unknown)})
                  </span>
                </span>
                <span className="shrink-0 font-medium text-gray-900 dark:text-white">
                  {formatEur(row.amount, locale)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
