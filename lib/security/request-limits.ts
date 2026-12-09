/**
 * Reject oversized requests before heavy JSON/FormData parsing.
 */

import { NextRequest, NextResponse } from 'next/server';

export const JSON_BODY_MAX_BYTES = Number(
  process.env.JSON_BODY_MAX_BYTES || 256 * 1024
); // 256 KB default
export const FORM_BODY_MAX_BYTES = Number(
  process.env.FORM_BODY_MAX_BYTES || 30 * 1024 * 1024
); // ~30 MB (aligned with multi-file upload caps)

export function getContentLength(request: NextRequest): number | null {
  const raw = request.headers.get('content-length');
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function rejectIfBodyTooLarge(
  request: NextRequest,
  maxBytes: number
): NextResponse | null {
  const len = getContentLength(request);
  if (len != null && len > maxBytes) {
    return NextResponse.json(
      {
        error: `Request body too large (max ${Math.round(maxBytes / 1024)} KB).`,
      },
      { status: 413 }
    );
  }
  return null;
}
