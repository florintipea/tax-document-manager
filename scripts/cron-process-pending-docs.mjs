#!/usr/bin/env node
/**
 * Drain stuck/queued document OCR jobs on the live web service.
 * Used by Render Cron every ~2 min: CRON_SECRET + APP_URL required.
 */
const base = (process.env.APP_URL || '').replace(/\/$/, '');
const secret = process.env.CRON_SECRET || process.env.ADMIN_CRON_SECRET;
if (!base || !secret) {
  console.error('APP_URL and CRON_SECRET required');
  process.exit(1);
}

const res = await fetch(`${base}/api/documents/process-pending`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${secret}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ limit: 5 }),
});
const text = await res.text();
console.log(res.status, text);
if (!res.ok) process.exit(1);
