import { describe, expect, it } from 'vitest';
import { parseRelatedDocumentIds } from '@/lib/documents/relations';

describe('relatedDocumentIds parsing', () => {
  it('parses JSON array string', () => {
    expect(parseRelatedDocumentIds('["a","b"]')).toEqual(['a', 'b']);
  });

  it('accepts already-parsed arrays', () => {
    expect(parseRelatedDocumentIds(['x'])).toEqual(['x']);
  });

  it('returns empty for invalid', () => {
    expect(parseRelatedDocumentIds(null)).toEqual([]);
    expect(parseRelatedDocumentIds('not-json')).toEqual([]);
  });
});
