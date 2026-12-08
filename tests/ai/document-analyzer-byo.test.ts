import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@/lib/ai/providers', () => ({
  getUserOwnedAIServiceOrNull: vi.fn(async () => null),
}));

import { DocumentAnalyzer } from '@/lib/ai/document-analyzer';
import { getUserOwnedAIServiceOrNull } from '@/lib/ai/providers';

describe('DocumentAnalyzer BYO / rules path', () => {
  beforeEach(() => {
    vi.mocked(getUserOwnedAIServiceOrNull).mockReset();
    vi.mocked(getUserOwnedAIServiceOrNull).mockResolvedValue(null);
  });

  it('uses rules when no userId (guest path)', async () => {
    const result = await DocumentAnalyzer.analyzeDocument(
      'Lohnsteuerbescheinigung_2024.pdf',
      'Lohnsteuerbescheinigung Arbeitgeber',
      'application/pdf',
      { country: 'DE', language: 'de' }
    );
    expect(getUserOwnedAIServiceOrNull).not.toHaveBeenCalled();
    expect(result.sortMethod).toBe('rules');
    expect(result.category).toBeTruthy();
  });

  it('falls back to rules when user has no BYO key', async () => {
    vi.mocked(getUserOwnedAIServiceOrNull).mockResolvedValue(null);
    const result = await DocumentAnalyzer.analyzeDocument(
      'Rechnung_Handwerker.pdf',
      'Rechnung Handwerker Handwerkerleistungen',
      'application/pdf',
      { country: 'DE', language: 'de', userId: 'user-1' }
    );
    expect(getUserOwnedAIServiceOrNull).toHaveBeenCalledWith('user-1');
    expect(result.sortMethod).toBe('rules');
    expect(result.extractionStatus).toBe('ok');
    expect(result.extraction?.fields.length).toBeGreaterThan(0);
  });

  it('does not claim content analysis success when no text extracted', async () => {
    const result = await DocumentAnalyzer.analyzeDocument(
      'scan_photo.jpg',
      '',
      'image/jpeg',
      { country: 'DE', language: 'de' }
    );
    expect(result.extractionStatus).toBe('no_text');
    expect(result.confidence).toBeLessThanOrEqual(0.55);
    expect(result.suggestions?.[0]).toMatch(/Kein Text/);
    expect(result.extraction?.status).toBe('no_text');
  });
});
