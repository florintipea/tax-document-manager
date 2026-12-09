import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createPasswordResetToken, getResetUrl } from '@/lib/auth/password-reset';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { getClientIp } from '@/lib/security/client-ip';
import { trySendMail } from '@/lib/auth/mailer';
import { isProductionRuntime } from '@/lib/auth/magic-link';

const forgotSchema = z.object({
  email: z.string().email('Invalid email address'),
});

const GENERIC_MESSAGE =
  'If an account exists for this email, password reset instructions have been sent.';

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rateLimitResult = await checkRateLimit(ip, {
      windowMs: 60 * 60 * 1000,
      maxRequests: 5,
      keyPrefix: 'ratelimit:password-reset',
    });

    if (!rateLimitResult.allowed) {
      return NextResponse.json(
        { error: 'Too many reset attempts. Please try again later.' },
        { status: 429 }
      );
    }

    const body = await request.json();
    const validated = forgotSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: validated.error.issues[0]?.message || 'Invalid email' },
        { status: 400 }
      );
    }

    const token = await createPasswordResetToken(validated.data.email);

    // Always generic — do not reveal whether the account exists.
    if (token) {
      const resetUrl = getResetUrl(token);
      const send = await trySendMail({
        to: validated.data.email.toLowerCase().trim(),
        logTag: 'forgot-password',
        subject: 'TaxDoc — Passwort zurücksetzen',
        text: `Hallo,\n\nmit diesem Link setzt du dein TaxDoc-Passwort zurück (60 Min gültig):\n\n${resetUrl}\n\nWenn du das nicht angefordert hast, ignoriere diese E-Mail.\n\nTaxDoc`,
        html: `<p>Hallo,</p><p>mit diesem Link setzt du dein TaxDoc-Passwort zurück (60&nbsp;Min gültig):</p><p><a href="${resetUrl}">Passwort zurücksetzen</a></p><p style="color:#666;font-size:12px">Wenn du das nicht angefordert hast, ignoriere diese E-Mail.</p>`,
      });

      if (!isProductionRuntime() && !send.sent) {
        // Dev-only: echo URL when SMTP is missing (never in production).
        console.info(
          `[dev] Password reset prepared for ${validated.data.email} (URL not logged in production)`
        );
        return NextResponse.json({
          message: GENERIC_MESSAGE,
          resetUrl,
        });
      }
    }

    return NextResponse.json({ message: GENERIC_MESSAGE });
  } catch (error) {
    console.error('Forgot password error:', error);
    // Still generic to the client
    return NextResponse.json({ message: GENERIC_MESSAGE });
  }
}
