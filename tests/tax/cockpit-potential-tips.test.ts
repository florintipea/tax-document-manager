import { describe, expect, it } from 'vitest';
import { buildCockpitPotentialTips } from '@/lib/tax/cockpit-potential-tips';
import { buildLiveTaxCockpit } from '@/lib/tax/live-cockpit';

const emptyBuckets = {
  werbungskosten: 0,
  sonderausgaben: 0,
  aussergewoehnlicheBelastungen: 0,
  vorsorge: 0,
  haushaltsnahe: 0,
  handwerker: 0,
  kinderbetreuung: 0,
  vermietung: 0,
  spenden: 0,
  other: 0,
};

describe('cockpit potential tips', () => {
  it('suggests WK tip when below Pauschbetrag', () => {
    const tips = buildCockpitPotentialTips({
      profile: {
        country: 'DE',
        hasEmploymentIncome: true,
        steuerklasse: 'I',
        incomeMissing: false,
      },
      buckets: { ...emptyBuckets, werbungskosten: 400 },
      totalIncome: 48000,
      confirmedDocCount: 2,
      unclearDocCount: 0,
    });
    expect(tips.some((t) => t.id === 'wk-below-pausch')).toBe(true);
    expect(tips.every((t) => /unverbindlich|bitte prüfen|Hilfsmittel/i.test(t.bodyDe))).toBe(
      true
    );
  });

  it('suggests §35a and Spenden when buckets empty', () => {
    const tips = buildCockpitPotentialTips({
      profile: {
        country: 'DE',
        hasEmploymentIncome: true,
        steuerklasse: 'I',
        incomeMissing: false,
      },
      buckets: emptyBuckets,
      totalIncome: 50000,
      confirmedDocCount: 1,
      unclearDocCount: 0,
    });
    expect(tips.some((t) => t.id === 'section-35a')).toBe(true);
    expect(tips.some((t) => t.id === 'spenden-missing')).toBe(true);
  });

  it('suggests Kinderbetreuung when kids and no docs', () => {
    const tips = buildCockpitPotentialTips({
      profile: {
        country: 'DE',
        numberOfChildren: 2,
        steuerklasse: 'III',
        incomeMissing: false,
      },
      buckets: emptyBuckets,
      totalIncome: 60000,
      confirmedDocCount: 1,
      unclearDocCount: 0,
    });
    expect(tips.some((t) => t.id === 'kinderbetreuung')).toBe(true);
  });

  it('suggests V&V when rental profile without costs', () => {
    const tips = buildCockpitPotentialTips({
      profile: {
        country: 'DE',
        hasRentalIncome: true,
        steuerklasse: 'I',
        incomeMissing: false,
      },
      buckets: emptyBuckets,
      totalIncome: 70000,
      confirmedDocCount: 1,
      unclearDocCount: 0,
    });
    expect(tips.some((t) => t.id === 'vv-costs')).toBe(true);
  });

  it('never claims guaranteed savings', () => {
    const tips = buildCockpitPotentialTips({
      profile: {
        country: 'DE',
        hasEmploymentIncome: true,
        incomeMissing: true,
      },
      buckets: emptyBuckets,
      totalIncome: null,
      confirmedDocCount: 0,
      unclearDocCount: 3,
    });
    const blob = tips.map((t) => `${t.titleDe} ${t.bodyDe}`).join(' ');
    expect(blob).not.toMatch(/garantiert|Steuerberatung|garantierte Ersparnis/i);
  });
});

describe('live cockpit finance story', () => {
  it('computes income, tax due, payments and tips from profile draft', () => {
    const cockpit = buildLiveTaxCockpit({
      year: 2025,
      country: 'DE',
      steuerklasse: 'I',
      deFilingMode: 'einzel',
      numberOfChildren: 0,
      hasEmploymentIncome: true,
      religion: 'keine',
      calculatorDraft: JSON.stringify({
        income: 48000,
        taxWithheld: 6200,
        werbungskosten: 500,
      }),
      documents: [
        {
          id: 's1',
          year: 2025,
          name: 'Spende.pdf',
          taxAmount: 200,
          taxCategory: 'spenden',
          taxRelevantStatus: 'relevant',
          cockpitIncluded: true,
        },
      ],
    });

    expect(cockpit.financeStory.totalIncome).toBe(48000);
    expect(cockpit.financeStory.estimatedTaxDue).not.toBeNull();
    expect(cockpit.financeStory.taxAlreadyPaid).toBeGreaterThan(0);
    expect(cockpit.financeStory.estimatedBelegTaxSavings).not.toBeNull();
    expect(cockpit.potentialTips.length).toBeGreaterThan(0);
    expect(cockpit.disclaimerDe).toMatch(/unverbindlich/i);
    expect(cockpit.disclaimerDe).not.toMatch(/garantiert/i);
  });

  it('flags missing income and still returns potential tips', () => {
    const cockpit = buildLiveTaxCockpit({
      year: 2025,
      country: 'DE',
      documents: [],
    });
    expect(cockpit.financeStory.incomeSource).toBe('missing');
    expect(cockpit.financeStory.estimatedTaxDue).toBeNull();
    expect(cockpit.potentialTips.some((t) => t.id === 'profile-income')).toBe(
      true
    );
  });
});
