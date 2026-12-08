/**
 * Document relationships + dedup link helpers (Phase 2).
 */

import type { PrismaClient } from '@prisma/client';

export type DocumentRelationType =
  | 'duplicate'
  | 'similar'
  | 'related'
  | 'same_year_category'
  | 'property_year';

/** Normalize a property / object hint for clustering (Anlage V etc.). */
export function extractPropertyClusterKey(
  fileName: string,
  text?: string | null,
  categoryName?: string | null
): string | null {
  const blob = `${fileName} ${text || ''} ${categoryName || ''}`.toLowerCase();

  // Explicit object markers
  const objectMatch = blob.match(
    /(?:objekt|immobilie|whg\.?|wohnung|haus)\s*[:#-]?\s*([a-z0-9äöüß\s.\-]{3,40})/i
  );
  if (objectMatch?.[1]) {
    return normalizeClusterToken(objectMatch[1]);
  }

  // German street + house number
  const streetMatch = blob.match(
    /\b([a-zäöüß][a-zäöüß\s.\-]{2,30}(?:straße|strasse|str\.|weg|allee|platz))\s*(\d+[a-z]?)\b/i
  );
  if (streetMatch) {
    return normalizeClusterToken(`${streetMatch[1]} ${streetMatch[2]}`);
  }

  // Filename tokens like mietvertrag-musterweg-12-2024
  const fileToken = fileName
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, '')
    .match(
      /(?:miete|mietvertrag|nebenkosten|hausgeld|vermiet)[-_]?([a-z0-9äöüß\-]{4,40})/i
    );
  if (fileToken?.[1] && !/^\d{4}$/.test(fileToken[1])) {
    return normalizeClusterToken(fileToken[1]);
  }

  return null;
}

function normalizeClusterToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9äöüß]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function isRentalish(categoryName?: string | null, taxCategory?: string | null) {
  const blob = `${categoryName || ''} ${taxCategory || ''}`.toLowerCase();
  return /miete|vermiet|nebenkosten|hausgeld|anlage\s*v|rental|property/.test(
    blob
  );
}

export function parseRelatedDocumentIds(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((x): x is string => typeof x === 'string');
  }
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

function parseIdList(raw: string | null | undefined): string[] {
  return parseRelatedDocumentIds(raw);
}

function serializeIdList(ids: string[]): string {
  return JSON.stringify([...new Set(ids.filter(Boolean))]);
}

/** Bidirectional relatedDocumentIds update (JSON on Document). */
export async function linkDocuments(
  db: PrismaClient,
  userId: string,
  documentIdA: string,
  documentIdB: string,
  opts?: { relationType?: DocumentRelationType; similarity?: number }
): Promise<void> {
  if (!documentIdA || !documentIdB || documentIdA === documentIdB) return;

  const [a, b] = await Promise.all([
    db.document.findFirst({
      where: { id: documentIdA, userId },
      select: { id: true, relatedDocumentIds: true },
    }),
    db.document.findFirst({
      where: { id: documentIdB, userId },
      select: { id: true, relatedDocumentIds: true },
    }),
  ]);
  if (!a || !b) return;

  const aIds = parseIdList(a.relatedDocumentIds);
  const bIds = parseIdList(b.relatedDocumentIds);
  if (!aIds.includes(documentIdB)) aIds.push(documentIdB);
  if (!bIds.includes(documentIdA)) bIds.push(documentIdA);

  await Promise.all([
    db.document.update({
      where: { id: a.id },
      data: { relatedDocumentIds: serializeIdList(aIds) },
    }),
    db.document.update({
      where: { id: b.id },
      data: { relatedDocumentIds: serializeIdList(bIds) },
    }),
  ]);

  // Optional structured row for analytics / future UI
  const type = opts?.relationType || 'related';
  const [low, high] =
    documentIdA < documentIdB
      ? [documentIdA, documentIdB]
      : [documentIdB, documentIdA];

  try {
    await db.documentRelation.upsert({
      where: {
        userId_documentIdA_documentIdB_relationType: {
          userId,
          documentIdA: low,
          documentIdB: high,
          relationType: type,
        },
      },
      create: {
        userId,
        documentIdA: low,
        documentIdB: high,
        relationType: type,
        similarity: opts?.similarity ?? null,
        source: 'auto',
      },
      update: {
        similarity: opts?.similarity ?? undefined,
      },
    });
  } catch (err) {
    // Relation table may be fresh; don't fail upload path
    console.warn('[relations] upsert skipped:', err);
  }
}

export async function findSameYearCategoryRelations(
  db: PrismaClient,
  userId: string,
  document: {
    id: string;
    year: number;
    categoryId: string | null;
  },
  limit = 5
): Promise<string[]> {
  if (!document.categoryId) return [];
  const peers = await db.document.findMany({
    where: {
      userId,
      id: { not: document.id },
      year: document.year,
      categoryId: document.categoryId,
    },
    select: { id: true },
    take: limit,
    orderBy: { createdAt: 'desc' },
  });
  return peers.map((p) => p.id);
}

/**
 * Strengthen clusters for property / tax year (Vermietung path).
 * Matches peers in the same year whose name/category share a property key.
 */
export async function findPropertyYearRelations(
  db: PrismaClient,
  userId: string,
  document: {
    id: string;
    year: number;
    name: string;
    originalName?: string | null;
    categoryName?: string | null;
    taxCategory?: string | null;
    extractedTextSnippet?: string | null;
  },
  limit = 8
): Promise<string[]> {
  const clusterKey = extractPropertyClusterKey(
    `${document.name} ${document.originalName || ''}`,
    document.extractedTextSnippet,
    document.categoryName
  );
  if (!clusterKey && !isRentalish(document.categoryName, document.taxCategory)) {
    return [];
  }

  const peers = await db.document.findMany({
    where: {
      userId,
      id: { not: document.id },
      year: document.year,
    },
    select: {
      id: true,
      name: true,
      originalName: true,
      taxCategory: true,
      category: { select: { name: true } },
    },
    take: 80,
    orderBy: { createdAt: 'desc' },
  });

  const matched: string[] = [];
  for (const peer of peers) {
    const peerKey = extractPropertyClusterKey(
      `${peer.name} ${peer.originalName || ''}`,
      null,
      peer.category?.name
    );
    const peerRental = isRentalish(peer.category?.name, peer.taxCategory);
    if (clusterKey && peerKey && clusterKey === peerKey) {
      matched.push(peer.id);
    } else if (
      clusterKey &&
      peerRental &&
      `${peer.name} ${peer.originalName || ''}`
        .toLowerCase()
        .includes(clusterKey.replace(/-/g, '').slice(0, 8))
    ) {
      matched.push(peer.id);
    } else if (
      !clusterKey &&
      isRentalish(document.categoryName, document.taxCategory) &&
      peerRental
    ) {
      // Soft year cluster for rental docs without address — still useful for browsing
      matched.push(peer.id);
    }
    if (matched.length >= limit) break;
  }
  return matched;
}

