'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n/provider';
import {
  readCookieConsent,
  writeCookieConsent,
  type CookieConsentLevel,
} from '@/lib/legal/cookie-consent';

/**
 * Cookie notice with optional analytics consent (Meta Pixel gate).
 * Technical consent flag only — does not finalize Impressum/DPA TODOs.
 */
export function CookieNotice() {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(readCookieConsent() === null);
  }, []);

  if (!visible) return null;

  const choose = (level: CookieConsentLevel) => {
    writeCookieConsent(level);
    setVisible(false);
    if (level === 'analytics') {
      window.dispatchEvent(new Event('taxdoc-cookie-consent-analytics'));
    }
  };

  return (
    <div
      role="dialog"
      aria-label={t('legal.cookieTitle')}
      className="fixed bottom-0 inset-x-0 z-50 border-t border-gray-200 bg-white/95 p-4 shadow-lg backdrop-blur dark:border-gray-700 dark:bg-gray-900/95"
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-gray-700 dark:text-gray-300">
          {t('legal.cookieBody')}{' '}
          <Link
            href="/legal/datenschutz"
            className="text-blue-600 underline dark:text-blue-400"
          >
            {t('legal.datenschutz')}
          </Link>
        </p>
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => choose('necessary')}
            className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
          >
            {t('legal.cookieNecessaryOnly')}
          </button>
          <button
            type="button"
            onClick={() => choose('analytics')}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            {t('legal.cookieAcceptAnalytics')}
          </button>
        </div>
      </div>
    </div>
  );
}
