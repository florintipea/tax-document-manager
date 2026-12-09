import { describe, expect, it } from 'vitest';
import { extractionNoteSuggestion } from '@/lib/utils/extract-document-text';
import { isPdfPasswordProtectedHint } from '@/lib/utils/pdf';
import { buildPasswordHintPdf } from '@/tests/utils/synthetic-pdf';

describe('PDF password handling security', () => {
  it('user-facing notes never echo a password value', () => {
    const secret = 'SuperSecret-NeverLog-99';
    const de = extractionNoteSuggestion('pdf_password_protected', 'de') || '';
    const en = extractionNoteSuggestion('pdf_password_protected', 'en') || '';
    expect(de).not.toContain(secret);
    expect(en).not.toContain(secret);
    expect(de.toLowerCase()).not.toMatch(/supersecret/);
    expect(de).toMatch(/nicht gespeichert|Passwort/i);
  });

  it('hint detection does not require or store credentials', () => {
    const pdf = buildPasswordHintPdf();
    expect(isPdfPasswordProtectedHint(pdf)).toBe(true);
    // Buffer must not contain an embedded plaintext password field from our builder
    expect(pdf.includes(Buffer.from('SuperSecret'))).toBe(false);
  });
});
