'use client';

import Script from 'next/script';
import { useEffect, useState } from 'react';
import { hasAnalyticsConsent } from '@/lib/legal/cookie-consent';

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    _fbq?: (...args: unknown[]) => void;
  }
}

/** Pixel ID from env — empty = tracking off (no script, no cookies). */
export function getMetaPixelId(): string {
  return (process.env.NEXT_PUBLIC_META_PIXEL_ID || '').trim();
}

export function trackMetaLead(): void {
  const id = getMetaPixelId();
  if (!id || typeof window === 'undefined' || typeof window.fbq !== 'function') return;
  if (!hasAnalyticsConsent()) return;
  window.fbq('track', 'Lead');
}

/**
 * Optional Meta Pixel. Loads only when NEXT_PUBLIC_META_PIXEL_ID is set
 * AND the user accepted analytics cookies via the cookie notice.
 */
export function MetaPixel() {
  const pixelId = getMetaPixelId();
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    if (!pixelId) return;
    const sync = () => setAllowed(hasAnalyticsConsent());
    sync();
    window.addEventListener('taxdoc-cookie-consent-analytics', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('taxdoc-cookie-consent-analytics', sync);
      window.removeEventListener('storage', sync);
    };
  }, [pixelId]);

  useEffect(() => {
    if (!allowed || !pixelId || typeof window === 'undefined') return;
    if (typeof window.fbq === 'function') {
      window.fbq('track', 'PageView');
    }
  }, [allowed, pixelId]);

  if (!pixelId || !allowed) return null;

  return (
    <>
      <Script id="meta-pixel" strategy="afterInteractive">{`
        !function(f,b,e,v,n,t,s)
        {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
        n.callMethod.apply(n,arguments):n.queue.push(arguments)};
        if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
        n.queue=[];t=b.createElement(e);t.async=!0;
        t.src=v;s=b.getElementsByTagName(e)[0];
        s.parentNode.insertBefore(t,s)}(window,document,'script',
        'https://connect.facebook.net/en_US/fbevents.js');
        fbq('init', ${JSON.stringify(pixelId)});
        fbq('track', 'PageView');
      `}</Script>
      <noscript>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          height="1"
          width="1"
          style={{ display: 'none' }}
          src={`https://www.facebook.com/tr?id=${encodeURIComponent(pixelId)}&ev=PageView&noscript=1`}
          alt=""
        />
      </noscript>
    </>
  );
}
