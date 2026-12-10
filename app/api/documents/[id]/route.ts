import { NextRequest, NextResponse } from "next/server";
import { requireSessionUserId } from "@/lib/auth/session";
import { db } from "@/lib/db/client";
import { unlink } from "fs/promises";
import { existsSync } from "fs";
import { formatDocumentResponse, resolveDocumentFilePath } from "@/lib/utils/documents";
import {
  buildEvidenceLinksForPayload,
  mergeFieldCorrections,
  parseExtractionFromStored,
} from "@/lib/documents/field-evidence";
import { revealExtractedData } from "@/lib/documents/extracted-data-store";
import {
  protectFieldCorrectionRecord,
  revealFieldCorrectionRecord,
} from "@/lib/documents/field-correction-crypto";
import { z } from "zod";

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;

  try {
    const userId = await requireSessionUserId();

    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const document = await db.document.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        userId: true,
        fileUrl: true,
      },
    });

    if (!document) {
      return NextResponse.json({ error: "Document not found" }, { status: 404 });
    }

    if (document.userId !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const filePath = resolveDocumentFilePath(userId, document.fileUrl);
    if (filePath && existsSync(filePath)) {
      await unlink(filePath);
    }

    await db.document.delete({
      where: { id: params.id },
    });

    return NextResponse.json({ message: "Document deleted successfully" });
  } catch (error) {
    console.error("Delete document error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;

  try {
    const userId = await requireSessionUserId();

    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const document = await db.document.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        userId: true,
        name: true,
        originalName: true,
        categoryId: true,
        fileUrl: true,
        fileSize: true,
        fileHash: true,
        contentHash: true,
        mimeType: true,
        thumbnailUrl: true,
        year: true,
        date: true,
        isTaxRelevant: true,
        taxAmount: true,
        taxCategory: true,
        aiConfidence: true,
        extractionStatus: true,
        relatedDocumentIds: true,
        extractedData: true,
        tags: true,
        notes: true,
        isOffline: true,
        lastSynced: true,
        createdAt: true,
        updatedAt: true,
        category: true,
        fieldCorrections: {
          orderBy: { createdAt: "desc" },
          take: 20,
          select: {
            id: true,
            fieldKey: true,
            previousValue: true,
            correctedValue: true,
            previousConfidence: true,
            useAsGroundTruth: true,
            createdAt: true,
          },
        },
      },
    });

    if (!document) {
      return NextResponse.json({ error: "Document not found" }, { status: 404 });
    }

    if (document.userId !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { extractedData, fieldCorrections: rawCorrections, ...rest } =
      document;
    // Authorized owner read — decrypt correction values at rest
    const fieldCorrections = rawCorrections.map((c) =>
      revealFieldCorrectionRecord(c)
    );
    let extraction = parseExtractionFromStored(extractedData);
    if (extraction && fieldCorrections.length) {
      extraction = mergeFieldCorrections(
        extraction,
        fieldCorrections.map((c) => ({
          fieldKey: c.fieldKey,
          correctedValue: c.correctedValue ?? "",
          createdAt: c.createdAt.toISOString(),
        }))
      );
    }

    let plausibilityFlags: unknown[] = [];
    try {
      if (extractedData) {
        const parsed = revealExtractedData(extractedData);
        const nested = parsed.extractedData as
          | Record<string, unknown>
          | undefined;
        const flags =
          nested?.plausibilityFlags || parsed.plausibilityFlags;
        if (Array.isArray(flags)) plausibilityFlags = flags;
      }
    } catch {
      plausibilityFlags = [];
    }

    const relatedIds = formatDocumentResponse(rest).relatedDocumentIds as string[];
    let relatedDocuments: Array<{
      id: string;
      name: string;
      year: number;
      category?: { name: string } | null;
      relationHint?: string;
    }> = [];
    if (relatedIds.length > 0) {
      relatedDocuments = await db.document.findMany({
        where: { userId, id: { in: relatedIds.slice(0, 12) } },
        select: {
          id: true,
          name: true,
          year: true,
          category: { select: { name: true } },
        },
        take: 12,
      });
    }

    const evidenceLinks =
      extraction != null
        ? buildEvidenceLinksForPayload(document.id, extraction)
        : [];

    return NextResponse.json({
      document: {
        ...formatDocumentResponse(rest),
        extraction,
        /** Jump-to-page ready evidence links — pageNumber null when unknown (no fakes) */
        evidenceLinks,
        extractionStatus:
          document.extractionStatus || extraction?.status || null,
        fieldCorrections,
        relatedDocuments,
        plausibilityFlags,
      },
    });
  } catch (error) {
    console.error("Get document error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

const correctionSchema = z.object({
  fieldKey: z.enum([
    "year",
    "taxAmount",
    "category",
    "taxCategory",
    "isTaxRelevant",
  ]),
  correctedValue: z.string().min(1).max(500),
  previousValue: z.string().max(500).optional(),
  previousConfidence: z.number().min(0).max(1).optional(),
  /** Never auto-true from client without explicit flag — still defaults false */
  useAsGroundTruth: z.boolean().optional().default(false),
  note: z.string().max(1000).optional(),
  /** Apply correction to document columns (year/amount/category flags) */
  applyToDocument: z.boolean().optional().default(true),
});

/** PATCH: correct an extracted field (quality signal, not auto ground truth). */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;

  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const parsed = correctionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid correction payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const document = await db.document.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        userId: true,
        year: true,
        taxAmount: true,
        taxCategory: true,
        isTaxRelevant: true,
        categoryId: true,
        category: { select: { name: true } },
      },
    });

    if (!document) {
      return NextResponse.json({ error: "Document not found" }, { status: 404 });
    }
    if (document.userId !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const data = parsed.data;
    const previousValue =
      data.previousValue ??
      (data.fieldKey === "year"
        ? String(document.year)
        : data.fieldKey === "taxAmount"
          ? document.taxAmount != null
            ? String(document.taxAmount)
            : ""
          : data.fieldKey === "taxCategory"
            ? document.taxCategory || ""
            : data.fieldKey === "isTaxRelevant"
              ? String(document.isTaxRelevant)
              : document.category?.name || "");

    const sealed = protectFieldCorrectionRecord({
      previousValue: previousValue || null,
      correctedValue: data.correctedValue,
      note: data.note || null,
    });

    const correctionRaw = await db.documentFieldCorrection.create({
      data: {
        documentId: document.id,
        userId,
        fieldKey: data.fieldKey,
        previousValue: sealed.previousValue,
        correctedValue: sealed.correctedValue || data.correctedValue,
        previousConfidence: data.previousConfidence ?? null,
        // Explicit opt-in only — never treat corrections as automatic ground truth
        useAsGroundTruth: data.useAsGroundTruth === true,
        note: sealed.note,
      },
    });
    const correction = revealFieldCorrectionRecord(correctionRaw);

    if (data.applyToDocument) {
      const updateData: {
        year?: number;
        taxAmount?: number | null;
        taxCategory?: string | null;
        isTaxRelevant?: boolean;
        taxRelevantStatus?: string;
        taxRelevantSource?: string;
        taxRelevantConfidence?: number;
        cockpitIncluded?: boolean;
        cockpitIncludedAt?: Date | null;
      } = {};

      if (data.fieldKey === "year") {
        const y = parseInt(data.correctedValue, 10);
        if (y >= 2000 && y <= 2100) updateData.year = y;
      } else if (data.fieldKey === "taxAmount") {
        const n = parseFloat(data.correctedValue.replace(",", "."));
        if (Number.isFinite(n)) updateData.taxAmount = n;
      } else if (data.fieldKey === "taxCategory") {
        updateData.taxCategory = data.correctedValue;
      } else if (data.fieldKey === "isTaxRelevant") {
        const relevant = /^(1|true|ja|yes|relevant)$/i.test(data.correctedValue);
        const notRelevant = /^(0|false|nein|no|not_relevant)$/i.test(
          data.correctedValue
        );
        updateData.isTaxRelevant = relevant;
        updateData.taxRelevantStatus = relevant
          ? "relevant"
          : notRelevant
            ? "not_relevant"
            : "unclear";
        updateData.taxRelevantSource = "user";
        updateData.taxRelevantConfidence = 1;
        if (!relevant) {
          updateData.cockpitIncluded = false;
          updateData.cockpitIncludedAt = null;
        }
      }

      if (Object.keys(updateData).length > 0) {
        await db.document.update({
          where: { id: document.id },
          data: updateData,
        });
      }
    }

    return NextResponse.json({
      message: "Correction saved",
      correction,
      useAsGroundTruth: correction.useAsGroundTruth,
      noteDe:
        "Korrektur gespeichert (Qualitätssignal). Nicht automatisch als Ground Truth verwendet. Hilfsmittel — bitte weiter prüfen.",
    });
  } catch (error) {
    console.error("Document field correction error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
