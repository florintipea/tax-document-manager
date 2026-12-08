/**
 * Shared SMTP mailer (nodemailer). Used by magic-link + password-reset.
 * Never log full tokens/URLs in production callers.
 */

export type SendMailResult = { sent: boolean; reason: string };

export async function trySendMail(opts: {
  to: string;
  subject: string;
  text: string;
  html: string;
  logTag: string;
}): Promise<SendMailResult> {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASSWORD?.trim();
  const from = process.env.EMAIL_FROM?.trim() || user;

  if (!host || !user || !pass || !from) {
    console.info(`[${opts.logTag}] SMTP not configured for ${opts.to}`);
    return { sent: false, reason: 'no_smtp' };
  }

  try {
    type Mailer = {
      createTransport: (opts: Record<string, unknown>) => {
        sendMail: (opts: Record<string, unknown>) => Promise<unknown>;
      };
    };
    const loadMailer = new Function(
      'return import("nodemailer").then((m) => m.default || m)'
    ) as () => Promise<Mailer>;
    let mailer: Mailer | null = null;
    try {
      mailer = await loadMailer();
    } catch {
      mailer = null;
    }
    if (!mailer?.createTransport) {
      console.info(`[${opts.logTag}] nodemailer missing for ${opts.to}`);
      return { sent: false, reason: 'no_nodemailer' };
    }
    const transporter = mailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user, pass },
    });
    await transporter.sendMail({
      from,
      to: opts.to,
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
    });
    return { sent: true, reason: 'smtp' };
  } catch (err) {
    console.error(`[${opts.logTag}] send failed`, err);
    return { sent: false, reason: 'send_error' };
  }
}
