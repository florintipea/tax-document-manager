import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getClientIp } from '@/lib/security/client-ip';
import {
  canExposeMagicDevLink,
  createRawMagicToken,
  isProductionRuntime,
  storeMagicLinkToken,
  trySendMagicLinkEmail,
} from '@/lib/auth/magic-link';
import {
  JSON_BODY_MAX_BYTES,
  rejectIfBodyTooLarge,
} from '@/lib/security/request-limits';

const schema = z.object({
  email: z.string().email().transform((v) => v.toLowerCase().trim()),
  from: z.string().max(64).optional(),
});

const NEUTRAL_SMTP_ERROR =
  'Anmeldung per E-Mail ist derzeit nicht verfügbar. Bitte später erneut versuchen oder die klassische Anmeldung nutzen.';

export async function POST(request: NextRequest) {
  try {
    const oversized = rejectIfBodyTooLarge(request, JSON_BODY_MAX_BYTES);
    if (oversized) return oversized;

    const ip = getClientIp(request);
    const { checkRateLimit } = await import('@/lib/security/rate-limit');
    const rate = await checkRateLimit(ip, {
      windowMs: 60 * 60 * 1000,
      maxRequests: 8,
      keyPrefix: 'ratelimit:magic-link',
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Zu viele Anfragen. Bitte später erneut versuchen.' },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Ungültige E-Mail' }, { status: 400 });
    }

    const { email } = parsed.data;
    const raw = createRawMagicToken();
    await storeMagicLinkToken(email, raw);

    const base =
      process.env.APP_URL ||
      process.env.NEXTAUTH_URL ||
      'https://taxdoc-beta.onrender.com';
    const link = `${base.replace(/\/$/, '')}/auth/magic?email=${encodeURIComponent(email)}&token=${encodeURIComponent(raw)}`;

    const send = await trySendMagicLinkEmail(email, link);

    // Production: never return the raw link/token; SMTP failure → neutral error.
    if (isProductionRuntime()) {
      if (!send.sent) {
        return NextResponse.json({ error: NEUTRAL_SMTP_ERROR }, { status: 503 });
      }
      return NextResponse.json({
        ok: true,
        message: 'Magic Link gesendet — bitte E-Mail prüfen.',
        sent: true,
      });
    }

    const showDev = canExposeMagicDevLink();
    return NextResponse.json({
      ok: true,
      message: send.sent
        ? 'Magic Link gesendet — bitte E-Mail prüfen.'
        : 'Magic Link erstellt. Wenn keine E-Mail ankommt (SMTP fehlt), nutze den angezeigten Link oder klassische Registrierung.',
      sent: send.sent,
      ...(showDev ? { devLink: link } : {}),
    });
  } catch (error) {
    console.error('[magic-link]', error);
    return NextResponse.json({ error: 'Magic Link fehlgeschlagen' }, { status: 500 });
  }
}
