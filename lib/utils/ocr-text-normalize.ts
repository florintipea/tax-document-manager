/**
 * Repair common OCR confusions in DE Steuerbescheid / ELSTER text.
 * Hilfsmittel only — never invents amounts; only fixes labels + digit/letter swaps.
 */

/** Map OCR letter lookalikes → digits inside numeric runs. */
export function repairOcrDigits(token: string): string {
  return token
    .replace(/[Oo]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/[Ss]/g, '5')
    .replace(/[Bb]/g, '8')
    .replace(/[Zz]/g, '2');
}

/**
 * Normalize noisy OCR text before Bescheid field parsers.
 */
export function normalizeOcrBescheidText(text: string): string {
  if (!text) return '';

  let t = text.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n');

  // Finanzamt spaced-out section headers: "V o r a u s z a h l u n g e n"
  const spacedHeaders: Array<[RegExp, string]> = [
    [
      /V\s+o\s+r\s+a\s+u\s+s\s+z\s+a\s+h\s+l\s+u\s+n\s+g\s+e\s+n/gi,
      'Vorauszahlungen',
    ],
    [
      /B\s+e\s+s\s+t\s+e\s+u\s+e\s+r\s+u\s+n\s+g\s+s\s+g\s+r\s+u\s+n\s+d\s+l\s+a\s+g\s+e\s+n/gi,
      'Besteuerungsgrundlagen',
    ],
    [/F\s+e\s+s\s+t\s+s\s+e\s+t\s+z\s+u\s+n\s+g/gi, 'Festsetzung'],
    [
      /R\s+e\s+c\s+h\s+t\s+s\s+b\s+e\s+h\s+e\s+l\s+f\s+s\s+b\s+e\s+l\s+e\s+h\s+r\s+u\s+n\s+g/gi,
      'Rechtsbehelfsbelehrung',
    ],
    [
      /E\s+i\s+n\s+k\s+o\s+m\s+m\s+e\s+n\s+s\s+t\s+e\s+u\s+e\s+r/gi,
      'Einkommensteuer',
    ],
    [
      /S\s+o\s+l\s+i\s+d\s+a\s+r\s+i\s+t[aä]\s*t\s+s\s+z\s+u\s+s\s+c\s+h\s+l\s+a\s+g/gi,
      'Solidaritätszuschlag',
    ],
  ];
  for (const [re, rep] of spacedHeaders) {
    t = t.replace(re, rep);
  }

  // Collapse very long dotted leaders so amount parsers see label → value
  t = t.replace(/\.{4,}/g, ' .... ');
  t = t.replace(/·{3,}/g, ' .... ');

  // Label repairs (aged-paper / yellow / typewriter scans often garble these)
  const labelFixes: Array<[RegExp, string]> = [
    [/[Il1|]dent[il1|]f[il1|]kationsnummer/gi, 'Identifikationsnummer'],
    [/steuerl[il1|]che\s+Ident[il1|]fikationsnummer/gi, 'steuerliche Identifikationsnummer'],
    [/\b[Il1|]dNr\.?/gi, 'IdNr'],
    [/Steuerk[il1|]asse/gi, 'Steuerklasse'],
    [/Steuernurnrner|Steuernurnmer|Steuernurnrner/gi, 'Steuernummer'],
    [/\bStNr\.?/gi, 'StNr'],
    [/Veran[il1|]agungszeitraum/gi, 'Veranlagungszeitraum'],
    [/Einkornmensteuer|Einkornrnensteuer|Einkornmensteuer|Einkornrnensteuer/gi, 'Einkommensteuer'],
    [/Eink[o0]mmensteuer/gi, 'Einkommensteuer'],
    [/[Ff]estgesetz[tl1]e/gi, 'festgesetzte'],
    [/Festgesetzt\s+werden/gi, 'Festgesetzt werden'],
    [/Bruttoarbe[il1|]ts[il1|]ohn/gi, 'Bruttoarbeitslohn'],
    [/Summe\s+der\s+Eink[uü]nfte/gi, 'Summe der Einkünfte'],
    [/Gesamtbetrag\s+der\s+Eink[uü]nfte/gi, 'Gesamtbetrag der Einkünfte'],
    [/zu\s+versteuerndes\s+Einkommen/gi, 'zu versteuerndes Einkommen'],
    [/[Ll]ohnsteuer/gi, 'Lohnsteuer'],
    [/Steuerabzug\s+vom\s+Lohn/gi, 'Steuerabzug vom Lohn'],
    [/K[il1|]rchensteuer/gi, 'Kirchensteuer'],
    [/So[il1|]idar[il1|]t[aä]tszusch[il1|]ag/gi, 'Solidaritätszuschlag'],
    [/Vorauszahlungen/gi, 'Vorauszahlungen'],
    [/bereits\s+get[il1|]lgt/gi, 'bereits getilgt'],
    [/noch\s+zu\s+zahlen/gi, 'noch zu zahlen'],
    [/verble[il1|]bende\s+Steuer/gi, 'verbleibende Steuer'],
    [/Abzugsteuer\s+Schwe[il1|]z/gi, 'Abzugsteuer Schweiz'],
    [/Kapitalertragsteuer/gi, 'Kapitalertragsteuer'],
    [/Versp[aä]tungszuschlag/gi, 'Verspätungszuschlag'],
    [/Nachzahlungszinsen|festzusetzende\s+Zinsen/gi, 'Nachzahlungszinsen'],
    [/Entfernungspauschale/gi, 'Entfernungspauschale'],
    [/Kinderbetreuungskosten/gi, 'Kinderbetreuungskosten'],
    [/zumutbare\s+Belastung/gi, 'zumutbare Belastung'],
    [/Zusammenveran[il1|]agung/gi, 'Zusammenveranlagung'],
    [/Finanzarnt|Finanzarnt/gi, 'Finanzamt'],
    [/Besche[il1|]d/gi, 'Bescheid'],
    [/Anschrift/gi, 'Anschrift'],
    [/Werbungsk[o0]sten/gi, 'Werbungskosten'],
    [/Arbeitnehmer-?Pauschbetrag/gi, 'Arbeitnehmer-Pauschbetrag'],
    [/Sonderausgaben/gi, 'Sonderausgaben'],
    [/Altersvorsorgeaufwendungen/gi, 'Altersvorsorgeaufwendungen'],
    [/au[sß]ergew[oö]hnliche\s+Belastungen/gi, 'außergewöhnliche Belastungen'],
    [/Kinderzuschlag/gi, 'Kinderzuschlag'],
    [/Kinderfreibetrag/gi, 'Kinderfreibetrag'],
    [/Sparerpauschbetrag|Sparer-Pauschbetrag/gi, 'Sparerpauschbetrag'],
    [/Grenzg[aä]nger|Grenzgaenger/gi, 'Grenzgänger'],
    [/Doppelbesteuerungsabkommen/gi, 'Doppelbesteuerungsabkommen'],
    [/Vermietung\s+und\s+Verpachtung/gi, 'Vermietung und Verpachtung'],
  ];
  for (const [re, rep] of labelFixes) {
    t = t.replace(re, rep);
  }

  // EUR / Euro confusions
  t = t.replace(/\bEU[R8]\b/gi, 'EUR');
  t = t.replace(/\bEur[o0]\b/gi, 'Euro');

  // Amount tokens: repair O/l inside digit groups (48OOO,OO → 48000,00)
  t = t.replace(
    /\b(\d{1,3}(?:[.\s]?\d{0,3})*[.,]\d{0,2}|\d{2,7})[OoIl|]{1,4}(\d{0,3}(?:[.,]\d{2})?)\b/g,
    (full, a: string, b: string) => {
      const mid = full.slice(a.length, full.length - b.length);
      return `${a}${repairOcrDigits(mid)}${b}`;
    }
  );
  t = t.replace(/(\d)[Oo]([.,]\d)/g, '$10$2');
  t = t.replace(/([.,])[Oo](\d)/g, '$10$2');
  t = t.replace(/(\d)[Il|](\d)/g, '$11$2');

  // IdNr-ish digit runs with letter lookalikes (keep spaces)
  t = t.replace(
    /(?:Identifikationsnummer|IdNr\.?)[:\s]*([0-9OIl|\s]{11,18})/gi,
    (full, digits: string) => {
      const fixed = digits.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
      return full.replace(digits, fixed);
    }
  );

  return t;
}

/**
 * Per-page encoding / sparsity check (no tax-vocabulary gate).
 * Readable non-tax pages must NOT be forced into OCR.
 */
export function isWeakPdfPageText(text: string | null | undefined): boolean {
  const raw = text || '';
  const compact = raw.replace(/\s+/g, '');
  if (compact.length < 40) return true;

  const letters = (compact.match(/\p{L}/gu) || []).length;
  const letterRatio = letters / Math.max(1, compact.length);
  // Bad encoding / symbol soup
  if (letterRatio < 0.4 && compact.length < 800) return true;
  // Replacement chars / mojibake heavy
  const bad = (compact.match(/�|\uFFFD/g) || []).length;
  if (bad > 0 && bad / Math.max(1, compact.length) > 0.05) return true;

  return false;
}

/** True when whole-document PDF text layer looks like garbage / sparse scan remnant. */
export function isWeakPdfTextLayer(text: string | null | undefined): boolean {
  if (isWeakPdfPageText(text)) return true;

  const raw = text || '';
  const compact = raw.replace(/\s+/g, '');

  // Document-level: long-ish extract but no DE tax vocabulary → likely junk layer
  if (
    compact.length >= 40 &&
    compact.length < 2500 &&
    !/(steuer|bescheid|finanz|einkommen|veranlag|elster|lohn|festsetz|identifik|vorauszahl|zahlung|rechtsbehelf)/i.test(
      raw
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Legal appendix pages (Hinweis / Zahlung / Datenschutz) look like a Bescheid
 * but carry almost no Festsetzung numbers — do not treat them as “fields found”.
 */
export function isLegalBoilerplatePageText(
  text: string | null | undefined
): boolean {
  const t = text || '';
  if (t.replace(/\s+/g, '').length < 80) return false;
  const legalHits =
    Number(/Grundlagenbescheid|Folgebescheid/i.test(t)) +
    Number(/Säumniszuschlag|verspäteter\s+Zahlung/i.test(t)) +
    Number(/Datenschutzhinweis|Datenschutz-Grundverordnung|finanzamt\.de/i.test(t)) +
    Number(/Zu\s+Ihrer\s+Information|Mein\s+ELSTER/i.test(t)) +
    Number(/Zahlung\s+und\s+Folgen/i.test(t)) +
    Number(/Rechtsbehelfsbelehrung|Einspruch.*Monats|Finanzgericht/i.test(t)) * 2;
  // Strong legal-page markers alone (Rechtsbehelfsbelehrung) count as appendix
  if (legalHits < 2) return false;
  // Still count as legal-only when amount labels are absent
  return !hasBescheidAmountLabels(t);
}

/** Festsetzung / Einkünfte / Vorauszahlung markers (any page of a multi-page Bescheid). */
export function hasBescheidAmountLabels(
  text: string | null | undefined
): boolean {
  return /Bruttoarbeitslohn|Summe\s+der\s+Eink[uü]nfte|Gesamtbetrag\s+der\s+Eink[uü]nfte|festgesetzte\s+(?:Einkommen)?steuer|Festgesetzt\s+werden|festzusetzende\s+Einkommensteuer|Vorauszahlungen|Jahresvorauszahlungsbetrag|bereits\s+getilgt|Lohnsteuer|Steuerabzug\s+vom\s+Lohn|Solidarit[aä]tszuschlag|zu\s+zahlende\s+Steuer|noch\s+zu\s+zahlen|verbleibende\s+Steuer|Erstattung|Werbungskosten|Arbeitnehmer-Pauschbetrag|Sonderausgaben|au[sß]ergew[oö]hnliche\s+Belastungen|Kinderzuschlag|Grenzg[aä]nger|Abzugsteuer\s+Schweiz|zu\s+versteuerndes\s+Einkommen|Besteuerungsgrundlagen|Versp[aä]tungszuschlag|Nachzahlungszinsen|Entfernungspauschale|Gewerbebetrieb|Einzelunternehmer/i.test(
    text || ''
  );
}
