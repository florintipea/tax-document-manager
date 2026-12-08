/**
 * Client cookie-consent helpers (localStorage).
 * Technical gate only — not a finalized legal Impressum/DPA package.
 */

export const COOKIE_NOTICE_ACK_KEY = 'taxdoc-cookie-notice-ack';
export const COOKIE_CONSENT_KEY = 'taxdoc-cookie-consent';

export type CookieConsentLevel = 'necessary' | 'analytics';

export function readCookieConsent(): CookieConsentLevel | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(COOKIE_CONSENT_KEY);
    if (raw === 'analytics' || raw === 'necessary') return raw;
    // Legacy acknowledge → necessary only (no marketing)
    if (localStorage.getItem(COOKIE_NOTICE_ACK_KEY) === '1') return 'necessary';
  } catch {
    /* ignore */
  }
  return null;
}

export function writeCookieConsent(level: CookieConsentLevel): void {
  try {
    localStorage.setItem(COOKIE_CONSENT_KEY, level);
    localStorage.setItem(COOKIE_NOTICE_ACK_KEY, '1');
  } catch {
    /* ignore */
  }
}

export function hasAnalyticsConsent(): boolean {
  return readCookieConsent() === 'analytics';
}
