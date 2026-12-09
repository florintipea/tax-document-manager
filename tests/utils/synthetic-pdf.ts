/**
 * Synthetic PDFs for unit tests — no real tax PII.
 */

/** Minimal multi-page text PDF (Helvetica). */
export function buildSyntheticTextPdf(pageTexts: string[]): Buffer {
  const objects: string[] = [];
  const addObj = (content: string) => {
    objects.push(content);
    return objects.length;
  };
  const fontId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  );
  const contentIds = pageTexts.map((text) => {
    const escaped = text
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
    const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
    return addObj(
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`
    );
  });
  const pageIds = contentIds.map((cid) =>
    addObj(
      `<< /Type /Page /Parent PAGES /MediaBox [0 0 612 792] /Contents ${cid} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`
    )
  );
  const pagesId = addObj(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`
  );
  for (let i = 0; i < pageIds.length; i++) {
    objects[pageIds[i] - 1] = objects[pageIds[i] - 1].replace(
      'PAGES',
      `${pagesId} 0 R`
    );
  }
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefStart = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf);
}

/** Blank multi-page PDF (no text layer) — pageCount only. */
export function buildBlankPagePdf(pageCount: number): Buffer {
  const n = Math.max(1, Math.min(pageCount, 50));
  return buildSyntheticTextPdf(Array.from({ length: n }, () => ' '));
}

/** Trailer with /Encrypt ref — password hint without a real cipher. */
export function buildPasswordHintPdf(): Buffer {
  const base = buildSyntheticTextPdf(['locked synthetic']);
  // Inject /Encrypt into trailer (hint-only; may not open as real encrypt)
  const s = base.toString('latin1');
  const patched = s.replace(
    /trailer\n<< /,
    'trailer\n<< /Encrypt 99 0 R '
  );
  return Buffer.from(patched, 'latin1');
}
