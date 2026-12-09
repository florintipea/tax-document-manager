'use client';

import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, CircleDashed } from 'lucide-react';

interface MissingDocItem {
  id: string;
  titleDe: string;
  whyDe: string;
  severity: string;
  status: 'missing' | 'present';
  matchedDocumentIds: string[];
}

interface MissingReport {
  year: number;
  provisional: true;
  disclaimerDe: string;
  items: MissingDocItem[];
  missingCount: number;
  presentCount: number;
  profileIncomplete?: boolean;
  activePaths?: string[];
}

export function MissingDocumentsPanel({
  year,
  enabled = true,
}: {
  year: number;
  enabled?: boolean;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['documents-missing', year],
    queryFn: async () => {
      const res = await fetch(`/api/documents/missing?year=${year}`);
      if (!res.ok) throw new Error('Failed to load missing docs');
      return res.json() as Promise<{ report: MissingReport }>;
    },
    enabled,
  });

  const report = data?.report;

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4 border border-gray-100 dark:border-gray-700">
      <div className="flex items-start gap-2 mb-2">
        <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div>
          <h3 className="font-medium text-gray-900 dark:text-white">
            Was fehlt noch für {year}?
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            Vorläufige Checkliste (Hilfsmittel) anhand Steuerprofil — keine
            Steuerberatung, keine Auto-Abgabe.
          </p>
        </div>
      </div>

      {isLoading && (
        <p className="text-sm text-gray-500 py-2">Checkliste wird geladen…</p>
      )}
      {error && (
        <p className="text-sm text-red-600 dark:text-red-400 py-2">
          Checkliste konnte nicht geladen werden.
        </p>
      )}

      {report && (
        <>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
            {report.disclaimerDe} · {report.missingCount} offen (ohne optionale) /{' '}
            {report.presentCount} erkannt
            {report.activePaths && report.activePaths.length > 0
              ? ` · Pfade: ${report.activePaths.join(', ')}`
              : ''}
          </p>
          {report.profileIncomplete && (
            <p className="mb-3 text-xs rounded-md bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 px-2 py-1.5 text-sky-900 dark:text-sky-100">
              Steuerprofil ergänzen (Einstellungen): z. B. Arbeitnehmer und/oder
              Vermietung — dann zeigt die Liste nur relevante Belege.
            </p>
          )}
          <ul className="space-y-2 max-h-64 overflow-y-auto">
            {report.items.map((item) => (
              <li
                key={item.id}
                className="flex items-start gap-2 text-sm border-b border-gray-100 dark:border-gray-700 pb-2"
              >
                {item.status === 'present' ? (
                  <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 shrink-0 mt-0.5" />
                ) : (
                  <CircleDashed className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-medium text-gray-900 dark:text-white">
                    {item.titleDe}
                    <span className="ml-2 text-xs font-normal text-gray-500">
                      {item.status === 'present' ? 'vorhanden' : 'noch offen'} ·{' '}
                      {item.severity}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {item.whyDe}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
