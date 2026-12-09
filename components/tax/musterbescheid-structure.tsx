/**
 * Thin reference UI for Musterbescheid layout sections.
 * Hilfsmittel only — clearly not an official Bescheid.
 */

'use client';

import {
  EINKOMMENSTEUERBESCHEID_FORMAT,
  MUSTERBESCHEID_2024,
  MUSTERBESCHEID_NOTICE_DE,
} from '@/lib/tax/bescheid-format';

type Props = {
  compact?: boolean;
};

export function MusterbescheidStructure({ compact = false }: Props) {
  const sections = EINKOMMENSTEUERBESCHEID_FORMAT.sections.filter(
    (s) => s.id !== 'legal_boilerplate'
  );
  const sampleKeys = Object.keys(MUSTERBESCHEID_2024.profileHints);

  return (
    <aside
      className="rounded-lg border border-amber-200/80 bg-amber-50/60 p-4 text-sm text-stone-800"
      aria-label="Musterbescheid-Struktur"
    >
      <p className="font-medium text-stone-900">Musterbescheid-Struktur</p>
      <p className="mt-1 text-xs text-stone-600">{MUSTERBESCHEID_NOTICE_DE}</p>
      {!compact && (
        <ul className="mt-3 list-inside list-disc space-y-1 text-xs text-stone-700">
          {sections.slice(0, 10).map((s) => (
            <li key={s.id}>
              {s.titleDe}
              {s.columns?.length ? (
                <span className="text-stone-500">
                  {' '}
                  ({s.columns.join(' / ')})
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-stone-500">
        Schema: {EINKOMMENSTEUERBESCHEID_FORMAT.id} · Sample-Felder:{' '}
        {sampleKeys.length} · Spaltenmodell: Ehemann / Ehefrau / insgesamt
      </p>
    </aside>
  );
}
