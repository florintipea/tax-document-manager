/**
 * RUN 3A — Personal Knowledge Profile foundation (synthetic only).
 * Covers the 16 required areas; no production data / no auto conflict resolution.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import {
  countryAxesAreSeparate,
  createInMemoryKnowledgeFactRepository,
  createKnowledgeFact,
  describeDuplicateFoundation,
  evidenceRefFromFieldLink,
  gateKnowledgeProfileConsent,
  getKnowledgeFactForUser,
  isKnowledgeValueEncrypted,
  listKnowledgeFacts,
  pageNumberIsExplicitlyUnknown,
  parseEvidenceRef,
  protectKnowledgeValue,
  revealKnowledgeValue,
  serializeEvidenceRef,
  supersedeKnowledgeFact,
  validateCreateKnowledgeFact,
  validatePossibleDuplicate,
  UNKNOWN_JURISDICTION,
} from '@/lib/tax/knowledge-profile';
import {
  mergeIntelligenceConsentIntoMeta,
  withdrawAllIntelligenceConsent,
} from '@/lib/tax/intelligence-consent';
import type { FieldEvidenceLink } from '@/lib/documents/field-evidence';
import { looksEncryptedField } from '@/lib/security/field-crypto';

beforeAll(() => {
  if (!process.env.NEXTAUTH_SECRET && !process.env.ENCRYPTION_KEY) {
    process.env.NEXTAUTH_SECRET = 'test-secret-for-knowledge-profile-32c!!';
  }
});

function manualInput(userId: string) {
  return {
    userId,
    domain: 'personal' as const,
    fieldKey: 'vorname',
    typedValue: { type: 'string' as const, value: 'Alex' },
    countries: { taxJurisdiction: UNKNOWN_JURISDICTION },
    sourceType: 'manual' as const,
    extractionMethod: 'manual' as const,
  };
}

function docInput(userId: string, documentId: string) {
  return {
    userId,
    domain: 'income' as const,
    fieldKey: 'employmentIncome',
    typedValue: { type: 'number' as const, value: 72000 },
    countries: {
      taxJurisdiction: 'CH',
      documentCountry: 'CH',
      documentLanguage: 'de',
      residenceCountry: 'DE',
      employmentCountry: 'CH',
    },
    taxYear: 2024,
    sourceType: 'document_derived' as const,
    sourceDocumentId: documentId,
    pageNumber: 2,
    extractionMethod: 'pdf_text' as const,
    confidence: 0.91,
    evidenceRef: {
      documentId,
      fieldName: 'employmentIncome',
      pageNumber: 2,
      extractionMethod: 'pdf_text' as const,
    },
  };
}

describe('RUN 3A knowledge profile foundation', () => {
  // 1 — fact creation
  it('1) creates a fact with stable id, domain, typed value, timestamps', async () => {
    const repo = createInMemoryKnowledgeFactRepository();
    const result = await createKnowledgeFact(repo, manualInput('user-a'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fact.id).toBeTruthy();
    expect(result.fact.domain).toBe('personal');
    expect(result.fact.fieldKey).toBe('vorname');
    expect(result.fact.value).toEqual({ type: 'string', value: 'Alex' });
    expect(result.fact.createdAt).toBeInstanceOf(Date);
    expect(result.fact.supersededById).toBeNull();
  });

  // 2 — manual vs document source
  it('2) distinguishes manual vs document_derived and rejects mixed shapes', async () => {
    const manualOk = validateCreateKnowledgeFact(manualInput('u1'));
    expect(manualOk.ok).toBe(true);

    const badManual = validateCreateKnowledgeFact({
      ...manualInput('u1'),
      sourceDocumentId: 'doc-1',
      pageNumber: 1,
    });
    expect(badManual.ok).toBe(false);

    const docOk = validateCreateKnowledgeFact(docInput('u1', 'doc-1'));
    expect(docOk.ok).toBe(true);

    const badDoc = validateCreateKnowledgeFact({
      ...docInput('u1', 'doc-1'),
      sourceDocumentId: null,
    });
    expect(badDoc.ok).toBe(false);
  });

  // 3 — evidence reuse (pointer only)
  it('3) builds evidence refs from FieldEvidenceLink without copying quotes', () => {
    const link: FieldEvidenceLink = {
      documentId: 'doc-9',
      pageNumber: 3,
      fieldName: 'taxAmount',
      extractionMethod: 'ocr',
      confidence: 0.8,
      userConfirmed: false,
      reviewStatus: 'ok',
      sourceText: 'SECRET QUOTE MUST NOT BE STORED',
      charStart: 10,
      charEnd: 40,
      bbox: null,
      canJumpToPage: true,
      href: '/documents/doc-9?page=3',
    };
    const ref = evidenceRefFromFieldLink(link);
    expect(ref).toEqual({
      documentId: 'doc-9',
      fieldName: 'taxAmount',
      pageNumber: 3,
      extractionMethod: 'ocr',
    });
    const serialized = serializeEvidenceRef(ref);
    expect(serialized).not.toContain('SECRET');
    expect(parseEvidenceRef(serialized)?.documentId).toBe('doc-9');
  });

  // 4 — pages / methods
  it('4) allows null pageNumber and rejects invented non-positive pages', () => {
    expect(pageNumberIsExplicitlyUnknown(null)).toBe(true);
    const unknownPage = validateCreateKnowledgeFact({
      ...docInput('u1', 'doc-1'),
      pageNumber: null,
      evidenceRef: {
        documentId: 'doc-1',
        fieldName: 'employmentIncome',
        pageNumber: null,
        extractionMethod: 'hybrid',
      },
      extractionMethod: 'hybrid',
    });
    expect(unknownPage.ok).toBe(true);

    const badPage = validateCreateKnowledgeFact({
      ...docInput('u1', 'doc-1'),
      pageNumber: 0,
    });
    expect(badPage.ok).toBe(false);

    const badMethod = validateCreateKnowledgeFact({
      ...docInput('u1', 'doc-1'),
      extractionMethod: 'manual',
    });
    expect(badMethod.ok).toBe(false);
  });

  // 5 — unknown jurisdiction
  it('5) accepts explicit UNKNOWN and never injects DE/CH/US default', () => {
    const result = validateCreateKnowledgeFact({
      ...manualInput('u1'),
      countries: { taxJurisdiction: null },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.countries.taxJurisdiction).toBeNull();

    const unknown = validateCreateKnowledgeFact({
      ...manualInput('u1'),
      countries: { taxJurisdiction: 'unknown' },
    });
    expect(unknown.ok).toBe(true);
    if (!unknown.ok) return;
    expect(unknown.value.countries.taxJurisdiction).toBe(UNKNOWN_JURISDICTION);
  });

  // 6 — country separation
  it('6) keeps documentCountry / language / residence / employment / jurisdiction separate', () => {
    const result = validateCreateKnowledgeFact(docInput('u1', 'doc-1'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const c = result.value.countries;
    expect(c.taxJurisdiction).toBe('CH');
    expect(c.documentCountry).toBe('CH');
    expect(c.residenceCountry).toBe('DE');
    expect(c.employmentCountry).toBe('CH');
    expect(c.documentLanguage).toBe('de');
    expect(
      countryAxesAreSeparate({
        taxJurisdiction: c.taxJurisdiction ?? null,
        documentCountry: c.documentCountry ?? null,
        residenceCountry: c.residenceCountry ?? null,
        employmentCountry: c.employmentCountry ?? null,
      })
    ).toBe(true);
  });

  // 7 — encrypt / decrypt
  it('7) encrypts sensitive values at rest and decrypts for authorized reveal', () => {
    const protectedPayload = protectKnowledgeValue({
      type: 'string',
      value: 'IdNr-secret',
    });
    expect(protectedPayload.isEncrypted).toBe(true);
    expect(isKnowledgeValueEncrypted(protectedPayload.encrypted)).toBe(true);
    expect(protectedPayload.encrypted).not.toContain('IdNr-secret');
    const revealed = revealKnowledgeValue(protectedPayload.encrypted);
    expect(revealed).toEqual({ type: 'string', value: 'IdNr-secret' });
  });

  // 8 — unauthorized decrypt / fail-safe
  it('8) fail-safe decrypt returns null without throwing; garbage is not plaintext', () => {
    expect(revealKnowledgeValue('kpf:v1:pii:v1:not-valid-cipher')).toBeNull();
    expect(revealKnowledgeValue('totally-broken')).toBeNull();
  });

  // 9–11 — consent missing / granted / revoked
  it('9-11) consent missing blocks; granted allows; revoked blocks; other purposes do not grant', () => {
    const missing = gateKnowledgeProfileConsent(null);
    expect(missing.allowed).toBe(false);
    expect(missing.reason).toBe('missing');

    const grantedMeta = mergeIntelligenceConsentIntoMeta(null, {
      purposes: { personal_tax_profile: true },
    });
    const granted = gateKnowledgeProfileConsent(grantedMeta);
    expect(granted.allowed).toBe(true);

    const otherOnly = mergeIntelligenceConsentIntoMeta(null, {
      purposes: { tax_optimization: true, learning_center: true },
    });
    expect(gateKnowledgeProfileConsent(otherOnly).allowed).toBe(false);

    const revokedMeta = withdrawAllIntelligenceConsent(grantedMeta);
    const revoked = gateKnowledgeProfileConsent(revokedMeta);
    expect(revoked.allowed).toBe(false);
    expect(revoked.reason).toBe('revoked');
  });

  // 12 — history / supersede
  it('12) supersedes without destroying prior fact (no auto conflict resolution)', async () => {
    const repo = createInMemoryKnowledgeFactRepository();
    const first = await createKnowledgeFact(repo, manualInput('user-h'));
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const second = await supersedeKnowledgeFact(repo, {
      userId: 'user-h',
      previousFactId: first.fact.id,
      next: {
        ...manualInput('user-h'),
        typedValue: { type: 'string', value: 'Alexandra' },
      },
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.previous.supersededById).toBe(second.next.id);
    expect(second.next.value).toEqual({ type: 'string', value: 'Alexandra' });

    const current = await listKnowledgeFacts(repo, 'user-h', {
      includeSuperseded: false,
    });
    expect(current).toHaveLength(1);

    const all = await listKnowledgeFacts(repo, 'user-h', {
      includeSuperseded: true,
    });
    expect(all).toHaveLength(2);

    const again = await supersedeKnowledgeFact(repo, {
      userId: 'user-h',
      previousFactId: first.fact.id,
      next: manualInput('user-h'),
    });
    expect(again.ok).toBe(false);
    if (again.ok) return;
    expect(again.error).toBe('already_superseded');
  });

  // 13 — backward compat (legacy plaintext readable)
  it('13) legacy plaintext typed JSON remains readable until migration', () => {
    const legacy = JSON.stringify({ type: 'number', value: 42 });
    expect(looksEncryptedField(legacy)).toBe(false);
    expect(revealKnowledgeValue(legacy)).toEqual({
      type: 'number',
      value: 42,
    });
  });

  // 14 — cross-user isolation
  it('14) repository helpers never return another user\'s fact', async () => {
    const repo = createInMemoryKnowledgeFactRepository();
    const a = await createKnowledgeFact(repo, manualInput('user-a'));
    expect(a.ok).toBe(true);
    if (!a.ok) return;

    const leaked = await getKnowledgeFactForUser(repo, a.fact.id, 'user-b');
    expect(leaked).toBeNull();

    const listB = await listKnowledgeFacts(repo, 'user-b');
    expect(listB).toHaveLength(0);

    const crossSupersede = await supersedeKnowledgeFact(repo, {
      userId: 'user-b',
      previousFactId: a.fact.id,
      next: manualInput('user-b'),
    });
    expect(crossSupersede.ok).toBe(false);
  });

  // 15 — upload compatibility (document-derived links without duplicating content)
  it('15) document-derived facts reference docs/evidence without embedding document content', async () => {
    const repo = createInMemoryKnowledgeFactRepository();
    const result = await createKnowledgeFact(
      repo,
      docInput('user-u', 'upload-doc-1')
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fact.sourceDocumentId).toBe('upload-doc-1');
    expect(result.fact.pageNumber).toBe(2);
    expect(result.fact.extractionMethod).toBe('pdf_text');
    expect(result.fact.evidenceRefJson).toBeTruthy();
    expect(result.fact.evidenceRefJson).not.toMatch(/extractedText|quote/i);
    expect(result.fact.value).toEqual({ type: 'number', value: 72000 });

    const stored = await listKnowledgeFacts(repo, 'user-u', {
      decrypt: false,
    });
    expect(stored).toHaveLength(1);
    const row = stored[0] as { valueEncrypted: string };
    expect(isKnowledgeValueEncrypted(row.valueEncrypted)).toBe(true);
    expect(row.valueEncrypted.includes('72000')).toBe(false);
  });

  // 16 — duplicate foundation (relationships only; no auto aggregation)
  it('16) duplicate foundation validates kinds/strategies and disables auto-resolve', () => {
    const foundation = describeDuplicateFoundation();
    expect(foundation.autoResolve).toBe(false);
    expect(foundation.entityKinds).toContain('document_identity');
    expect(foundation.entityKinds).toContain('extracted_fact');
    expect(foundation.entityKinds).toContain('economic_event');

    const ok = validatePossibleDuplicate({
      userId: 'u1',
      leftKind: 'document_identity',
      leftId: 'doc-a',
      rightKind: 'document_identity',
      rightId: 'doc-b',
      matchStrategy: 'file_hash',
      similarity: 1,
    });
    expect(ok.ok).toBe(true);

    const selfLink = validatePossibleDuplicate({
      userId: 'u1',
      leftKind: 'extracted_fact',
      leftId: 'f1',
      rightKind: 'extracted_fact',
      rightId: 'f1',
      matchStrategy: 'field_key_year',
    });
    expect(selfLink.ok).toBe(false);
  });
});
