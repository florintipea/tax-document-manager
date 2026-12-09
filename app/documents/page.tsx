"use client";

import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loading } from "@/components/ui/loading";
import { Button } from "@/components/ui/button";
import { DragDrop } from "@/components/ui/drag-drop";
import { AdvancedSearch } from "@/components/search/advanced-search";
import { BulkActions, SelectAllCheckbox, MultiSelectCheckbox } from "@/components/documents/bulk-actions";
import { EmptyDocuments } from "@/components/ui/empty-state";
import { SkeletonList } from "@/components/ui/skeleton";
import { FileText, Upload, Trash2, Download, Eye, Camera, RefreshCw, ClipboardCheck, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import type { Document, DocumentCategory } from "@/lib/types";
import { openDocumentFile, downloadDocumentFile } from "@/lib/utils/document-client";
import { uploadLimits } from "@/lib/utils/upload-limits";
import { CameraScanner } from "@/components/documents/camera-scanner";
import {
  DuplicateUploadDialog,
  type DuplicateUploadItem,
} from "@/components/documents/duplicate-upload-dialog";
import { AuthenticatedLayout } from "@/components/layout/authenticated-layout";
import { useI18n } from "@/lib/i18n/provider";
import { BatchAutofillPanel } from "@/components/elster/batch-autofill-panel";
import { PriorElsterUploadPanel } from "@/components/elster/prior-elster-upload-panel";
import {
  DocumentExtractionPanel,
  ExtractionToggleButton,
} from "@/components/documents/document-extraction-panel";
import { MissingDocumentsPanel } from "@/components/documents/missing-documents-panel";
import { TaxRelevanceReviewQueue } from "@/components/documents/tax-relevance-review-queue";
import { BelegImpactCard } from "@/components/documents/beleg-impact-card";
import { BescheidImportPrompt } from "@/components/documents/bescheid-import-prompt";
import type { BelegImpactPreview } from "@/lib/tax/beleg-impact";
import {
  fetchWithTimeout,
  pollDocumentAnalysis,
} from "@/lib/client/poll-document-analysis";
type BescheidClientPreview = {
  detected: boolean;
  documentKind?: "bescheid" | "steuererklaerung" | "other";
  documentKindLabelDe?: string;
  documentId?: string;
  sourceYear: number;
  targetYear: number;
  confidence: number;
  needsReview: true;
  promptDe: string;
  disclaimerDe: string;
  noticeDe: string;
  fields: Array<{
    key: string;
    labelDe: string;
    value: string;
    kind: "stammdaten" | "betrag" | "flag";
  }>;
  lines: Array<{ key: string; labelDe: string; amount: number | null }>;
  extractionNoteDe?: string | null;
  pageCount?: number | null;
  pagesProcessed?: number | null;
  fieldsUpdated?: string[];
};

export default function DocumentsPage() {
  const { status } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [filters, setFilters] = useState<any>({});
  const [showCamera, setShowCamera] = useState(false);
  const [duplicateDialog, setDuplicateDialog] = useState<DuplicateUploadItem[] | null>(null);
  const [expandedExtractionId, setExpandedExtractionId] = useState<string | null>(null);
  const [impactPreviews, setImpactPreviews] = useState<BelegImpactPreview[]>([]);
  const [bescheidPreview, setBescheidPreview] = useState<BescheidClientPreview | null>(null);
  /** Track docs that were processing so we can open Bescheid-Vorschau when OCR finishes in background. */
  const processingIdsRef = useRef<Set<string>>(new Set());
  const offeredBescheidDocIdsRef = useRef<Set<string>>(new Set());
  const checklistYear = filters.year
    ? Number(filters.year)
    : new Date().getFullYear() - 1;

  const offerBescheidPreview = useCallback(
    (
      preview: BescheidClientPreview | Record<string, unknown> | null | undefined
    ) => {
      if (
        preview &&
        typeof preview === "object" &&
        (preview as { detected?: boolean }).detected &&
        (preview as { documentId?: string }).documentId
      ) {
        const documentId = (preview as { documentId: string }).documentId;
        const alreadyOffered = offeredBescheidDocIdsRef.current.has(documentId);
        offeredBescheidDocIdsRef.current.add(documentId);
        setBescheidPreview(preview as BescheidClientPreview);
        if (!alreadyOffered) {
          toast.success(
            "Bescheid erkannt — bitte Vorschau prüfen und übernehmen"
          );
        }
        return true;
      }
      return false;
    },
    []
  );

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/login");
    }
  }, [status, router]);

  const { data: categoriesData } = useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const response = await fetch("/api/categories");
      if (!response.ok) throw new Error("Failed to fetch categories");
      return response.json();
    },
    enabled: status === "authenticated",
  });

  const categories: DocumentCategory[] = categoriesData?.categories || [];
  const categoryNames = useMemo(
    () => categories.map((category) => category.name),
    [categories]
  );

  const categoryIdByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const category of categories) {
      map.set(category.name, category.id);
    }
    return map;
  }, [categories]);

  const { data, isLoading, error } = useQuery({
    queryKey: ["documents", filters, categories],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters.year) params.append("year", String(filters.year));
      if (filters.category) {
        const categoryId = categoryIdByName.get(filters.category);
        if (categoryId) params.append("categoryId", categoryId);
      }
      if (filters.isTaxRelevant) params.append("isTaxRelevant", "true");
      if (filters.query) params.append("search", filters.query);

      const response = await fetch(`/api/documents?${params.toString()}`);
      if (!response.ok) throw new Error("Failed to fetch documents");
      return response.json();
    },
    enabled: status === "authenticated",
    refetchInterval: (query) => {
      const docs = (query.state.data as { documents?: Document[] } | undefined)
        ?.documents;
      const busy = docs?.some((d) => d.extractionStatus === "processing");
      return busy ? 3_000 : false;
    },
  });

  const documents: Document[] = data?.documents || [];

  // When chunked OCR finishes (list refetch), surface Steuerprofil-Vorschau — same as upload path.
  useEffect(() => {
    if (status !== "authenticated" || !documents.length) return;
    const nowProcessing = new Set(
      documents
        .filter((d) => d.extractionStatus === "processing")
        .map((d) => d.id)
    );
    const finishedIds = [...processingIdsRef.current].filter(
      (id) => !nowProcessing.has(id)
    );
    processingIdsRef.current = nowProcessing;
    if (!finishedIds.length || bescheidPreview) return;

    for (const id of finishedIds) {
      const doc = documents.find((d) => d.id === id);
      if (!doc || doc.extractionStatus === "failed") continue;
      void fetch(`/api/documents/${id}/analysis`)
        .then((r) => r.json().catch(() => ({})))
        .then((payload) => {
          if (payload?.ready) {
            offerBescheidPreview(payload.bescheidImportPreview);
          }
        })
        .catch(() => undefined);
    }
  }, [documents, status, bescheidPreview, offerBescheidPreview]);

  const deleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const responses = await Promise.all(
        ids.map((id) =>
          fetch(`/api/documents/${id}`, { method: "DELETE" })
        )
      );
      const errors = responses.filter((r) => !r.ok);
      if (errors.length > 0) throw new Error("Failed to delete some documents");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      setSelectedIds([]);
      toast.success(t("documents.deleteSuccess"));
    },
    onError: () => {
      toast.error(t("documents.deleteFailed"));
    },
  });

  const downloadMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) {
        const doc = documents.find((d) => d.id === id);
        if (doc?.fileUrl) {
          downloadDocumentFile(doc.fileUrl, doc.originalName || doc.name);
        }
      }
    },
    onSuccess: () => {
      toast.success(t("documents.downloadStarted"));
    },
    onError: () => {
      toast.error(t("documents.downloadFailed"));
    },
  });

  const uploadMutation = useMutation({
    mutationFn: async (files: File[]) => {
      const CHUNK = uploadLimits.uploadChunkSize;
      const allDocs: Document[] = [];
      const allImpacts: BelegImpactPreview[] = [];
      const skippedFiles: string[] = [];
      const contentDuplicates: DuplicateUploadItem[] = [];
      let bescheidImportPreview: BescheidClientPreview | null = null;
      // Keine künstliche Datei-Obergrenze — große Auswahl in Paketen hochladen.
      const fileList = files;

      for (let i = 0; i < fileList.length; i += CHUNK) {
        const chunk = fileList.slice(i, i + CHUNK);
        const formData = new FormData();
        chunk.forEach((file) => formData.append("files", file));

        let response: Response;
        try {
          response = await fetchWithTimeout("/api/documents/upload", {
            method: "POST",
            body: formData,
            timeoutMs: 60_000,
          });
        } catch (err) {
          const aborted =
            err instanceof DOMException && err.name === "AbortError";
          skippedFiles.push(
            ...chunk.map(
              (f) =>
                `${f.name} (${
                  aborted
                    ? "Zeitüberschreitung beim Upload"
                    : "Upload fehlgeschlagen"
                })`
            )
          );
          continue;
        }

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          skippedFiles.push(
            ...chunk.map(
              (f) =>
                `${f.name} (${typeof data.error === "string" ? data.error : "Upload fehlgeschlagen"})`
            )
          );
          continue;
        }
        const docs = (data.documents || []) as Document[];
        allDocs.push(...docs);
        if (Array.isArray(data.impactPreviews)) {
          allImpacts.push(...data.impactPreviews);
        }
        if (Array.isArray(data.skippedFiles)) skippedFiles.push(...data.skippedFiles);
        if (Array.isArray(data.contentDuplicates)) {
          contentDuplicates.push(...data.contentDuplicates);
        }
        if (
          !bescheidImportPreview &&
          data.bescheidImportPreview?.detected &&
          data.bescheidImportPreview?.documentId
        ) {
          bescheidImportPreview = data.bescheidImportPreview;
        }

        // Background OCR: wait for first pending doc that looks like Bescheid,
        // otherwise poll briefly so impact/category update before toast.
        const pendingIds: string[] = Array.isArray(data.analysisPendingIds)
          ? data.analysisPendingIds
          : docs.map((d) => d.id);
        for (const id of pendingIds.slice(0, 3)) {
          try {
            const polled = await pollDocumentAnalysis(id, {
              timeoutMs: 300_000,
              absoluteTimeoutMs: 1_080_000,
              retriggerAfterMs: 60_000,
              onProgress: (msg) => {
                toast.loading(msg, { id: `ocr-${id}` });
              },
            });
            toast.dismiss(`ocr-${id}`);
            if (polled.document) {
              const idx = allDocs.findIndex((d) => d.id === id);
              if (idx >= 0) {
                allDocs[idx] = {
                  ...allDocs[idx],
                  ...(polled.document as unknown as Document),
                };
              }
            }
            if (
              !bescheidImportPreview &&
              polled.bescheidImportPreview?.detected
            ) {
              bescheidImportPreview =
                polled.bescheidImportPreview as BescheidClientPreview;
            }
            if (
              polled.ready &&
              Array.isArray((polled as { impactPreview?: BelegImpactPreview }).impactPreview)
            ) {
              /* impact comes from GET only as null — ignore */
            }
          } catch (pollErr) {
            toast.dismiss(`ocr-${id}`);
            const msg =
              pollErr instanceof Error
                ? pollErr.message
                : "OCR/Analyse dauert zu lange — Datei ist gespeichert.";
            toast.error(msg, { duration: 8_000 });
            // File is already saved; list shows failed/processing + retry
          }
        }
      }

      if (allDocs.length === 0) {
        throw new Error(
          skippedFiles[0] || "Upload fehlgeschlagen"
        );
      }

      return {
        documents: allDocs,
        impactPreviews: allImpacts,
        skippedFiles,
        contentDuplicates,
        hasContentDuplicates: contentDuplicates.length > 0,
        bescheidImportPreview,
      };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      queryClient.invalidateQueries({ queryKey: ["documents-missing"] });
      const uploaded = data?.documents || [];
      const taxRelevantCount = uploaded.filter(
        (d: Document & { taxRelevantStatus?: string }) =>
          d.taxRelevantStatus === "relevant" ||
          (d.taxRelevantStatus == null && d.isTaxRelevant)
      ).length;

      if (Array.isArray(data?.impactPreviews) && data.impactPreviews.length > 0) {
        setImpactPreviews(data.impactPreviews);
      }
      if (data?.bescheidImportPreview?.detected) {
        setBescheidPreview(data.bescheidImportPreview);
      }

      if (data?.skippedFiles?.length) {
        toast.error(`Skipped ${data.skippedFiles.length} file(s): ${data.skippedFiles.join(", ")}`);
      }

      if (data?.contentDuplicates?.length) {
        setDuplicateDialog(data.contentDuplicates);
      }

      if (uploaded.length === 1 && uploaded[0]?.category?.name && !data?.contentDuplicates?.length) {
        toast.success(
          t("documents.uploadSuccessWithCategory")
            .replace("{count}", "1")
            .replace("{category}", uploaded[0].category.name)
        );
      } else if (taxRelevantCount > 0 && !data?.contentDuplicates?.length) {
        toast.success(
          t("documents.uploadSuccessTaxRelevant")
            .replace("{count}", String(uploaded.length))
            .replace("{taxCount}", String(taxRelevantCount))
        );
      } else if (uploaded.length > 0 && !data?.contentDuplicates?.length) {
        toast.success(t("documents.uploadSuccess"));
      }
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : t("documents.uploadFailed"));
    },
  });

  const reanalyzeMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/documents/reanalyze", { method: "POST" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Reanalyze failed");
      }
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      const n = typeof data?.reclassifiedFromUnclear === "number"
        ? data.reclassifiedFromUnclear
        : null;
      toast.success(
        n != null && n > 0
          ? `${t("documents.recategorizeSuccess")} (${n} aus Unklar)`
          : t("documents.recategorizeSuccess")
      );
    },
    onError: () => {
      toast.error(t("documents.recategorizeFailed"));
    },
  });

  const retryDocAnalysisMutation = useMutation({
    mutationFn: async (documentId: string) => {
      const response = await fetch(`/api/documents/${documentId}/analysis`, {
        method: "POST",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Erneute Analyse fehlgeschlagen"
        );
      }
      return { documentId, data };
    },
    onSuccess: ({ documentId }) => {
      processingIdsRef.current.add(documentId);
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      toast.loading(
        "OCR neu gestartet — große Scans brauchen oft 5–15 Min. (Seite X von Y)…",
        { id: `ocr-${documentId}` }
      );
      void pollDocumentAnalysis(documentId, {
        timeoutMs: 300_000,
        absoluteTimeoutMs: 1_080_000,
        retriggerAfterMs: 60_000,
        onProgress: (msg) => toast.loading(msg, { id: `ocr-${documentId}` }),
      })
        .then((polled) => {
          toast.dismiss(`ocr-${documentId}`);
          const offered = offerBescheidPreview(polled.bescheidImportPreview);
          if (!offered && polled.ready) {
            if (polled.extractionStatus === "failed") {
              toast.error(
                polled.processing?.errorDe ||
                  polled.messageDe ||
                  "Analyse fehlgeschlagen — bitte „Erneut analysieren“ tippen"
              );
            } else {
              toast.success(
                "Analyse fertig. Kein Bescheid erkannt — ggf. Extraktion öffnen oder erneut versuchen."
              );
            }
          }
          queryClient.invalidateQueries({ queryKey: ["documents"] });
          queryClient.invalidateQueries({ queryKey: ["dashboard"] });
        })
        .catch((err) => {
          toast.dismiss(`ocr-${documentId}`);
          toast.error(
            err instanceof Error
              ? err.message
              : "Analyse fehlgeschlagen — Datei bleibt gespeichert. Bitte „Erneut analysieren“."
          );
          queryClient.invalidateQueries({ queryKey: ["documents"] });
        });
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : "Erneute Analyse fehlgeschlagen"
      );
    },
  });

  const removeDuplicateUploadsMutation = useMutation({
    mutationFn: async (documentIds: string[]) => {
      const responses = await Promise.all(
        documentIds.map((id) => fetch(`/api/documents/${id}`, { method: "DELETE" }))
      );
      const errors = responses.filter((response) => !response.ok);
      if (errors.length > 0) {
        throw new Error("Failed to remove duplicate upload");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      setDuplicateDialog(null);
      toast.success(t("documents.duplicateRemoved"));
    },
    onError: () => {
      toast.error(t("documents.duplicateRemoveFailed"));
    },
  });

  const handleFilesSelected = (files: File[]) => {
    if (files.length === 0) return;
    uploadMutation.mutate(files);
  };

  const handleKeepBothDuplicates = () => {
    setDuplicateDialog(null);
    toast.success(t("documents.duplicateKeptBoth"));
  };

  const handleRemoveDuplicateUploads = () => {
    if (!duplicateDialog) return;
    const ids = duplicateDialog.map((duplicate) => duplicate.newDocument.id);
    removeDuplicateUploadsMutation.mutate(ids);
  };

  const handleDelete = (ids: string[]) => {
    const message = t("documents.deleteConfirm").replace("{count}", String(ids.length));
    if (confirm(message)) {
      deleteMutation.mutate(ids);
    }
  };

  const handleDownload = (ids: string[]) => {
    downloadMutation.mutate(ids);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    setSelectedIds(documents.map((d) => d.id));
  };

  const handleDeselectAll = () => {
    setSelectedIds([]);
  };

  if (status === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loading variant="spinner" size="lg" text={t("common.loading")} />
      </div>
    );
  }

  if (status === "unauthenticated") {
    return null;
  }

  return (
    <AuthenticatedLayout>
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
        <div className="container mx-auto px-3 sm:px-4 py-4 sm:py-8 pb-28 sm:pb-8">
          <div className="mb-6 sm:mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white mb-1 sm:mb-2">
                {t("documents.title")}
              </h1>
              <p className="text-sm sm:text-base text-gray-600 dark:text-gray-400">
                {t("documents.manage")} · PC &amp; Handy
              </p>
            </div>
            <div className="flex gap-2 flex-wrap">
              {documents.length > 0 && (
                <Button
                  variant="outline"
                  className="hidden sm:inline-flex"
                  leftIcon={<ClipboardCheck className="w-5 h-5" />}
                  onClick={() => {
                    const year =
                      filters.year ||
                      documents[0]?.year ||
                      new Date().getFullYear() - 1;
                    router.push(`/steuererklaerung?year=${year}&step=preview`);
                  }}
                >
                  {t("documents.assignToTax")}
                </Button>
              )}
              {documents.length > 0 && (
                <Button
                  variant="outline"
                  className="hidden md:inline-flex"
                  leftIcon={<RefreshCw className="w-5 h-5" />}
                  onClick={() => reanalyzeMutation.mutate()}
                  isLoading={reanalyzeMutation.isPending}
                >
                  {t("documents.recategorize")}
                </Button>
              )}
              <Button
                variant="outline"
                className="flex-1 sm:flex-none min-h-11"
                leftIcon={<Camera className="w-5 h-5" />}
                onClick={() => setShowCamera(true)}
              >
                {t("documents.scan")}
              </Button>
              <Button
                variant="primary"
                className="flex-1 sm:flex-none min-h-11"
                leftIcon={<Upload className="w-5 h-5" />}
                onClick={() => {
                  document.getElementById("documents-header-upload")?.click();
                }}
              >
                {t("common.upload")}
              </Button>
            </div>
          </div>

          <div className="mb-6">
            <AdvancedSearch
              onSearch={setFilters}
              categories={categoryNames}
              availableTags={["tax-deductible", "business", "personal"]}
              availableYears={[2026, 2025, 2024, 2023, 2022, 2021]}
            />
          </div>

          <div className="mb-6">
            <DragDrop
              onFilesSelected={handleFilesSelected}
              accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.webp"
              maxSize={uploadLimits.maxFileSizeMB}
              inputId="documents-drag-upload"
              disabled={uploadMutation.isPending}
            />
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
              {t("documents.batchHint")}
            </p>
          </div>

          <div className="mb-6">
            <PriorElsterUploadPanel
              year={
                Number(filters.year) ||
                documents[0]?.year ||
                new Date().getFullYear() - 1
              }
              compact
              onProfileUpdated={() => {
                queryClient.invalidateQueries({ queryKey: ["documents"] });
              }}
            />
          </div>

          <div className="mb-8">
            <BatchAutofillPanel
              year={
                Number(filters.year) ||
                documents[0]?.year ||
                new Date().getFullYear() - 1
              }
              compact
              onApplied={() => {
                queryClient.invalidateQueries({ queryKey: ["documents"] });
              }}
            />
          </div>

          {bescheidPreview && (
            <BescheidImportPrompt
              preview={bescheidPreview}
              onApplied={() => {
                if (bescheidPreview.documentId) {
                  offeredBescheidDocIdsRef.current.delete(
                    bescheidPreview.documentId
                  );
                }
                setBescheidPreview(null);
                queryClient.invalidateQueries({ queryKey: ["documents"] });
                queryClient.invalidateQueries({ queryKey: ["dashboard"] });
              }}
              onDismiss={() => {
                if (bescheidPreview.documentId) {
                  offeredBescheidDocIdsRef.current.delete(
                    bescheidPreview.documentId
                  );
                }
                setBescheidPreview(null);
              }}
            />
          )}

          {impactPreviews.length > 0 && (
            <BelegImpactCard
              impacts={impactPreviews}
              onDismiss={() => setImpactPreviews([])}
              onConfirmed={() => {
                queryClient.invalidateQueries({ queryKey: ["documents"] });
                queryClient.invalidateQueries({ queryKey: ["documents-missing"] });
              }}
            />
          )}

          <TaxRelevanceReviewQueue />

          <div className="mb-8">
            <MissingDocumentsPanel
              year={checklistYear}
              enabled={status === "authenticated"}
            />
          </div>

          {isLoading ? (
            <SkeletonList items={5} />
          ) : error ? (
            <div className="text-center py-12">
              <p className="text-red-600 dark:text-red-400">
                {t("documents.loadFailed")}
              </p>
            </div>
          ) : documents.length === 0 ? (
            <EmptyDocuments
              onUpload={() => document.getElementById("documents-header-upload")?.click()}
            />
          ) : (
            <>
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow">
                <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex items-center gap-4">
                  <SelectAllCheckbox
                    selectedCount={selectedIds.length}
                    totalCount={documents.length}
                    onSelectAll={handleSelectAll}
                    onDeselectAll={handleDeselectAll}
                  />
                  <span className="text-sm text-gray-600 dark:text-gray-400">
                    {selectedIds.length > 0
                      ? `${selectedIds.length} ${t("documents.selected")}`
                      : `${documents.length} ${t("documents.documentCount")}`}
                  </span>
                </div>

                <div className="divide-y divide-gray-200 dark:divide-gray-700">
                  {documents.map((doc) => (
                    <div
                      key={doc.id}
                      className="p-4 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
                        <div className="flex items-start gap-3 flex-1 min-w-0">
                        <MultiSelectCheckbox
                          isSelected={selectedIds.includes(doc.id)}
                          onToggle={() => toggleSelect(doc.id)}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <FileText className="w-5 h-5 text-gray-400 shrink-0" />
                            <h3 className="font-medium text-gray-900 dark:text-white break-words">
                              {doc.name}
                            </h3>
                            {doc.category?.name ? (
                              <span
                                className="px-2 py-0.5 text-xs rounded text-white"
                                style={{
                                  backgroundColor: doc.category.color || "#6B7280",
                                }}
                              >
                                {doc.category.name}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-xs rounded">
                                {t("documents.uncategorized")}
                              </span>
                            )}
                            {doc.isTaxRelevant && (
                              <span className="px-2 py-0.5 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 text-xs rounded">
                                {t("documents.taxRelevant")}
                              </span>
                            )}
                            {doc.extractionStatus === "processing" ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-sky-100 dark:bg-sky-900/30 text-sky-800 dark:text-sky-300 text-xs rounded">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                {doc.processing?.pagesDone != null &&
                                doc.processing?.pagesTotal != null
                                  ? `OCR Seite ${doc.processing.pagesDone} von ${doc.processing.pagesTotal}`
                                  : doc.processing?.messageDe || "OCR/Analyse…"}
                              </span>
                            ) : null}
                            {doc.extractionStatus === "failed" ? (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300 text-xs rounded max-w-full"
                                title={
                                  doc.processing?.errorDe ||
                                  "Analyse fehlgeschlagen"
                                }
                              >
                                {doc.processing?.errorDe
                                  ? doc.processing.errorDe.length > 72
                                    ? `${doc.processing.errorDe.slice(0, 72)}…`
                                    : doc.processing.errorDe
                                  : "Analyse fehlgeschlagen"}
                              </span>
                            ) : null}
                            {doc.extractionStatus === "no_text" ||
                            doc.extractionStatus === "filename_only" ? (
                              <span className="px-2 py-0.5 bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 text-xs rounded">
                                {t("documents.filenameOnly")}
                              </span>
                            ) : doc.aiConfidence &&
                              doc.aiConfidence > 0.5 &&
                              doc.extractionStatus !== "failed" &&
                              doc.extractionStatus !== "processing" ? (
                              <span className="px-2 py-0.5 bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 text-xs rounded">
                                {t("documents.aiAnalyzed")}
                              </span>
                            ) : null}
                            {Array.isArray(doc.relatedDocumentIds) &&
                              doc.relatedDocumentIds.length > 0 && (
                                <span className="px-2 py-0.5 bg-sky-100 dark:bg-sky-900/30 text-sky-800 dark:text-sky-300 text-xs rounded">
                                  {t("documents.relatedDocs")}:{" "}
                                  {doc.relatedDocumentIds.length}
                                </span>
                              )}
                          </div>
                          <div className="flex items-center gap-4 text-sm text-gray-600 dark:text-gray-400 flex-wrap">
                            <span>
                              {t("documents.year")}: {doc.year}
                            </span>
                            <span>{(doc.fileSize / 1024 / 1024).toFixed(2)} MB</span>
                            <span>{new Date(doc.date).toLocaleDateString()}</span>
                            {doc.taxCategory && (
                              <span>
                                {t("documents.taxType")}: {doc.taxCategory}
                              </span>
                            )}
                            {doc.aiConfidence != null &&
                              doc.extractionStatus === "ok" && (
                                <span>
                                  KI: {Math.round(doc.aiConfidence * 100)} %
                                </span>
                              )}
                          </div>
                          {doc.tags.length > 0 && (
                            <div className="flex gap-2 mt-2 flex-wrap">
                              {doc.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="px-2 py-0.5 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 text-xs rounded"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}
                          {expandedExtractionId === doc.id && (
                            <DocumentExtractionPanel
                              documentId={doc.id}
                              documentName={doc.name}
                              extractionStatus={doc.extractionStatus}
                              aiConfidence={doc.aiConfidence}
                              onClose={() => setExpandedExtractionId(null)}
                              onUpdated={() =>
                                queryClient.invalidateQueries({
                                  queryKey: ["documents"],
                                })
                              }
                            />
                          )}
                        </div>
                        </div>
                        <div className="flex items-center gap-1 sm:gap-2 flex-wrap pl-8 sm:pl-0">
                          {(doc.extractionStatus === "failed" ||
                            doc.extractionStatus === "processing") && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="min-h-10 text-xs"
                              disabled={retryDocAnalysisMutation.isPending}
                              onClick={() =>
                                retryDocAnalysisMutation.mutate(doc.id)
                              }
                              title="Texterkennung erneut starten"
                            >
                              <RefreshCw className="w-3.5 h-3.5 mr-1" />
                              Erneut analysieren
                            </Button>
                          )}
                          <ExtractionToggleButton
                            open={expandedExtractionId === doc.id}
                            label={t("documents.extractionDetails")}
                            onToggle={() =>
                              setExpandedExtractionId((cur) =>
                                cur === doc.id ? null : doc.id
                              )
                            }
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            className="min-h-10 min-w-10"
                            title={t("documents.assignToTax")}
                            onClick={() =>
                              router.push(
                                `/steuererklaerung?year=${doc.year}&step=preview`
                              )
                            }
                          >
                            <ClipboardCheck className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="min-h-10 min-w-10"
                            onClick={() => openDocumentFile(doc.fileUrl)}
                          >
                            <Eye className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="min-h-10 min-w-10"
                            onClick={() => handleDownload([doc.id])}
                          >
                            <Download className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="min-h-10 min-w-10"
                            onClick={() => handleDelete([doc.id])}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {selectedIds.length > 0 && (
                <BulkActions
                  selectedIds={selectedIds}
                  onDeselectAll={handleDeselectAll}
                  onDelete={handleDelete}
                  onDownload={handleDownload}
                  onTag={() => toast("Tag feature coming soon", { icon: "ℹ️" })}
                  onMove={() => toast("Move feature coming soon", { icon: "ℹ️" })}
                  onArchive={() => toast("Archive feature coming soon", { icon: "ℹ️" })}
                />
              )}
            </>
          )}
        </div>

        {duplicateDialog && (
          <DuplicateUploadDialog
            duplicates={duplicateDialog}
            onKeepBoth={handleKeepBothDuplicates}
            onRemoveNew={handleRemoveDuplicateUploads}
            isRemoving={removeDuplicateUploadsMutation.isPending}
            labels={{
              title: t("documents.duplicateTitle"),
              description: t("documents.duplicateDescriptionAfterUpload"),
              newUploadLabel: t("documents.duplicateNewUpload"),
              existingLabel: t("documents.duplicateExisting"),
              uploadedOn: t("documents.duplicateUploadedOn"),
              category: t("documents.category"),
              keepBoth: t("documents.keepBoth"),
              removeNew: t("documents.removeNewUpload"),
              sameFile: t("documents.duplicateSameFile"),
              sameContent: t("documents.duplicateSameContent"),
              similarContent: t("documents.duplicateSimilarContent"),
            }}
          />
        )}

        {showCamera && (
          <CameraScanner
            onCapture={(file) => {
              handleFilesSelected([file]);
              setShowCamera(false);
            }}
            onClose={() => setShowCamera(false)}
          />
        )}

        <input
          id="documents-header-upload"
          type="file"
          multiple
          accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,image/*"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            if (files.length > 0) {
              handleFilesSelected(files);
            }
            e.target.value = "";
          }}
        />

        {/* Mobile sticky actions — camera first for daily Beleg capture */}
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-40 border-t border-gray-200 dark:border-gray-700 bg-white/95 dark:bg-gray-900/95 backdrop-blur px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] flex gap-2">
          <Button
            variant="outline"
            className="flex-1 min-h-12"
            leftIcon={<Camera className="w-5 h-5" />}
            onClick={() => setShowCamera(true)}
          >
            Kamera
          </Button>
          <Button
            variant="primary"
            className="flex-1 min-h-12"
            leftIcon={<Upload className="w-5 h-5" />}
            onClick={() => {
              document.getElementById("documents-header-upload")?.click();
            }}
          >
            Upload
          </Button>
        </div>
      </div>
    </AuthenticatedLayout>
  );
}
