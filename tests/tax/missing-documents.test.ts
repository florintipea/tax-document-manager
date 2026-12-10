import { describe, expect, it } from 'vitest';
import {
  buildDeMissingRequirements,
  evaluateMissingDocuments,
} from '@/lib/tax/missing-documents';

describe('missing-documents (DE Hilfsmittel)', () => {
  it('requires Lohnsteuer for employment profile', () => {
    const reqs = buildDeMissingRequirements({
      hasEmploymentIncome: true,
      hasCapitalIncome: false,
      hasRentalIncome: false,
      isCrossBorder: false,
    });
    expect(reqs.some((r) => r.id === 'lohnsteuerbescheinigung')).toBe(true);
  });

  it('marks present when matching category exists for year', () => {
    const report = evaluateMissingDocuments({
      year: 2024,
      profile: {
        country: 'DE',
        hasEmploymentIncome: true,
        hasCapitalIncome: true,
        hasRentalIncome: false,
        isCrossBorder: false,
        numberOfChildren: 0,
      },
      documents: [
        {
          id: 'd1',
          name: 'Lohnsteuerbescheinigung_2024.pdf',
          year: 2024,
          categoryName: 'Gehaltsabrechnungen',
          taxRelevantStatus: 'relevant',
        },
      ],
    });
    expect(report.provisional).toBe(true);
    expect(report.disclaimerDe).toMatch(/Hilfsmittel/);
    const lohn = report.items.find((i) => i.id === 'lohnsteuerbescheinigung');
    expect(lohn?.status).toBe('present');
    const kapital = report.items.find((i) => i.id === 'kapital_steuerbescheinigung');
    expect(kapital?.status).toBe('missing');
  });

  it('includes Ausland when cross-border', () => {
    const report = evaluateMissingDocuments({
      year: 2024,
      profile: {
        country: 'DE',
        hasEmploymentIncome: true,
        isCrossBorder: true,
      },
      documents: [],
    });
    expect(report.items.some((i) => i.id === 'ausland' && i.status === 'missing')).toBe(
      true
    );
  });

  it('skips employment when explicitly false and only rental', () => {
    const report = evaluateMissingDocuments({
      year: 2024,
      profile: {
        country: 'DE',
        hasEmploymentIncome: false,
        hasRentalIncome: true,
      },
      documents: [],
    });
    expect(report.items.some((i) => i.id === 'lohnsteuerbescheinigung')).toBe(
      false
    );
    expect(report.items.some((i) => i.id === 'vermietung')).toBe(true);
    expect(report.activePaths).toContain('vermietung');
  });

  it('marks profile incomplete when no income flags', () => {
    const report = evaluateMissingDocuments({
      year: 2024,
      profile: { country: 'DE' },
      documents: [],
    });
    expect(report.profileIncomplete).toBe(true);
  });

  it('CH / UNKNOWN never get silent DE checklist items', () => {
    const ch = evaluateMissingDocuments({
      year: 2024,
      profile: {
        country: 'CH',
        hasEmploymentIncome: true,
        hasCapitalIncome: true,
      },
      documents: [],
    });
    expect(ch.country).toBe('CH');
    expect(ch.items).toHaveLength(0);
    expect(ch.missingCount).toBe(0);
    expect(ch.disclaimerDe).toMatch(/DE-spezifisch|keine stillen DE/i);

    const unknown = evaluateMissingDocuments({
      year: 2024,
      profile: {
        country: null,
        hasEmploymentIncome: true,
      },
      documents: [],
    });
    expect(unknown.country).toBe('UNRESOLVED');
    expect(unknown.items).toHaveLength(0);
  });
});
