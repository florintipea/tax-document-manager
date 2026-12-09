import { db } from '@/lib/db/client';
import {
  buildElsterPreview,
  parseDocumentIdList,
  type ElsterPreviewField,
  type ElsterPreviewResult,
} from '@/lib/tax/elster-preview';
import { decryptSensitiveUserFields } from '@/lib/security/field-crypto';
import {
  filterProfileForExport,
  isExportEligibleField,
  parseProfileFieldMeta,
  PROVENANCE_FLOW_DE,
  type ProfileFieldMetaMap,
} from '@/lib/tax/field-provenance';

/** Map ELSTER preview fieldKey → Steuerprofil meta key */
const ELSTER_FIELD_TO_PROFILE: Record<string, string> = {
  'est.veranlagungsart': 'deFilingMode',
  'est.steuerklasse': 'steuerklasse',
  'est.kinder': 'numberOfChildren',
  'n.spouse': 'spouseIncome',
};

export async function loadElsterPreviewForUser(
  userId: string,
  year: number,
  opts?: { exportConfirmedOnly?: boolean }
): Promise<
  | (ElsterPreviewResult & {
      provenance?: {
        pendingExcludedCount: number;
        pendingExcludedKeys: string[];
        flowDe: string;
        exportConfirmedOnly: boolean;
      };
    })
  | null
> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      name: true,
      email: true,
      country: true,
      steuerklasse: true,
      bundesland: true,
      deFilingMode: true,
      numberOfChildren: true,
      spouseIncome: true,
      hasRentalIncome: true,
      isCrossBorder: true,
      vorname: true,
      nachname: true,
      steuernummer: true,
      idNr: true,
      profileFieldMeta: true,
    },
  });

  if (!user) return null;

  const meta = parseProfileFieldMeta(
    (user as { profileFieldMeta?: string | null }).profileFieldMeta
  );
  const fullProfile = decryptSensitiveUserFields({ ...user });

  // For outbound packages: only confirmed profile values (ungeprüft stays local)
  let profile = fullProfile as Record<string, unknown>;
  let excludedKeys: string[] = [];
  if (opts?.exportConfirmedOnly) {
    const filtered = filterProfileForExport(fullProfile as Record<string, unknown>, meta, {
      keys: [
        'steuerklasse',
        'deFilingMode',
        'numberOfChildren',
        'spouseIncome',
        'isCrossBorder',
        'hasRentalIncome',
        'vorname',
        'nachname',
        'steuernummer',
        'idNr',
        'name',
      ],
      treatMissingMetaAsConfirmed: false,
    });
    profile = {
      ...fullProfile,
      ...filtered.profile,
      // Clear unconfirmed sensitive-ish profile hints for export
      spouseIncome: filtered.includedKeys.includes('spouseIncome')
        ? fullProfile.spouseIncome
        : 0,
      numberOfChildren: filtered.includedKeys.includes('numberOfChildren')
        ? fullProfile.numberOfChildren
        : 0,
      steuerklasse: filtered.includedKeys.includes('steuerklasse')
        ? fullProfile.steuerklasse
        : undefined,
      deFilingMode: filtered.includedKeys.includes('deFilingMode')
        ? fullProfile.deFilingMode
        : 'einzel',
      isCrossBorder: filtered.includedKeys.includes('isCrossBorder')
        ? fullProfile.isCrossBorder
        : false,
    };
    excludedKeys = filtered.excludedKeys;
  }

  const [documents, properties, nebenkosten, rentals, taxLines, grenzgaenger] =
    await Promise.all([
      db.document.findMany({
        where: { userId, year },
        // Omit extractedText/extractedData — preview only needs metadata.
        select: {
          id: true,
          name: true,
          year: true,
          taxAmount: true,
          aiConfidence: true,
          isTaxRelevant: true,
          taxCategory: true,
          notes: true,
          category: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      db.property.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' } }),
      db.nebenkostenAbrechnung.findMany({
        where: { userId, year },
        orderBy: { updatedAt: 'desc' },
      }),
      db.rentalYearEntry.findMany({
        where: { userId, year },
        orderBy: { updatedAt: 'desc' },
      }),
      db.taxLineEntry.findMany({
        where: { userId, year },
        orderBy: { updatedAt: 'desc' },
      }),
      db.grenzgaengerYearEntry.findUnique({
        where: { userId_year: { userId, year } },
      }),
    ]);

  // Unconfirmed tax lines (e.g. Bescheid WK) stay local — exclude from export packages
  const taxLinesForPreview = opts?.exportConfirmedOnly
    ? taxLines.filter((t) => t.needsReview !== true)
    : taxLines;

  const ggForPreview =
    opts?.exportConfirmedOnly &&
    grenzgaenger &&
    (grenzgaenger.needsReview || !isExportEligibleField(meta, 'isCrossBorder'))
      ? null
      : grenzgaenger;

  const preview = buildElsterPreview({
    year,
    profile: profile as unknown as Parameters<
      typeof buildElsterPreview
    >[0]['profile'],
    documents: documents.map((d) => ({
      id: d.id,
      name: d.name,
      year: d.year,
      taxAmount: d.taxAmount,
      aiConfidence: d.aiConfidence,
      isTaxRelevant: d.isTaxRelevant,
      categoryName: d.category?.name ?? null,
      taxCategory: d.taxCategory,
      notes: d.notes,
    })),
    properties: properties.map((p) => ({
      ...p,
      documentIds: parseDocumentIdList(p.documentIds),
    })),
    nebenkosten: nebenkosten.map((n) => ({
      ...n,
      documentIds: parseDocumentIdList(n.documentIds),
    })),
    rentals: rentals.map((r) => ({
      ...r,
      documentIds: parseDocumentIdList(r.documentIds),
    })),
    taxLines: taxLinesForPreview.map((t) => ({
      ...t,
      documentIds: parseDocumentIdList(t.documentIds),
    })),
    grenzgaenger: ggForPreview
      ? {
          ...ggForPreview,
          documentIds: parseDocumentIdList(ggForPreview.documentIds),
        }
      : null,
  });

  const annotatedFields = annotateFieldsWithProvenance(preview.fields, meta);

  return {
    ...preview,
    fields: annotatedFields,
    provenance: {
      pendingExcludedCount: excludedKeys.length,
      pendingExcludedKeys: excludedKeys,
      flowDe: PROVENANCE_FLOW_DE,
      exportConfirmedOnly: Boolean(opts?.exportConfirmedOnly),
    },
  };
}

function annotateFieldsWithProvenance(
  fields: ElsterPreviewField[],
  meta: ProfileFieldMetaMap
): ElsterPreviewField[] {
  return fields.map((f) => {
    const profileKey = ELSTER_FIELD_TO_PROFILE[f.fieldKey];
    if (!profileKey) return f;
    const entry = meta[profileKey];
    if (!entry) {
      return {
        ...f,
        needsReview: true,
        notes: `${f.notes} · Zur Prüfung (noch nicht bestätigt)`,
      };
    }
    if (entry.status !== 'user_confirmed') {
      return {
        ...f,
        needsReview: true,
        notes: `${f.notes} · Zur Prüfung — nicht exportfähig bis bestätigt`,
      };
    }
    return {
      ...f,
      needsReview: false,
      notes: `${f.notes} · Bestätigt`,
    };
  });
}

export function yearFromSearchParams(raw: string | null): number | null {
  if (!raw) return null;
  const year = parseInt(raw, 10);
  if (Number.isNaN(year) || year < 2000 || year > 2100) return null;
  return year;
}
