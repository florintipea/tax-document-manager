import { describe, expect, it } from 'vitest';
import { extractPropertyClusterKey } from '@/lib/documents/relations';

describe('property cluster key', () => {
  it('extracts street + number', () => {
    const key = extractPropertyClusterKey(
      'nebenkosten.pdf',
      'Nebenkostenabrechnung Musterstraße 12, 80331 München'
    );
    expect(key).toBeTruthy();
    expect(key).toMatch(/muster/);
  });

  it('extracts from vermietung filename', () => {
    const key = extractPropertyClusterKey('mietvertrag-parkweg-4-2024.pdf');
    expect(key).toBeTruthy();
  });
});
