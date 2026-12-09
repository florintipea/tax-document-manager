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

  // Label repairs (aged-paper / yellow scans often garble these)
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
    [/Bruttoarbe[il1|]ts[il1|]ohn/gi, 'Bruttoarbeitslohn'],
    [/Summe\s+der\s+Eink[uü]nfte/gi, 'Summe der Einkünfte'],
    [/Gesamtbetrag\s+der\s+Eink[uü]nfte/gi, 'Gesamtbetrag der Einkünfte'],
    [/[Ll]ohnsteuer/gi, 'Lohnsteuer'],
    [/K[il1|]rchensteuer/gi, 'Kirchensteuer'],
    [/So[il1|]idar[il1|]t[aä]tszusch[il1|]ag/gi, 'Solidaritätszuschlag'],
    [/Vorauszahlungen/gi, 'Vorauszahlungen'],
    [/Zusammenveran[il1|]agung/gi, 'Zusammenveranlagung'],
    [/Finanzarnt|Finanzarnt/gi, 'Finanzamt'],
    [/Besche[il1|]d/gi, 'Bescheid'],
    [/Anschrift/gi, 'Anschrift'],
    [/Werbungsk[o0]sten/gi, 'Werbungskosten'],
    [/Arbeitnehmer-?Pauschbetrag/gi, 'Arbeitnehmer-Pauschbetrag'],
    [/Sonderausgaben/gi, 'Sonderausgaben'],
    [/au[sß]ergew[oö]hnliche\s+Belastungen/gi, 'außergewöhnliche Belastungen'],
    [/Kinderzuschlag/gi, 'Kinderzuschlag'],
    [/Kinderfreibetrag/gi, 'Kinderfreibetrag'],
    [/Sparerpauschbetrag|Sparer-Pauschbetrag/gi, 'Sparerpauschbetrag'],
    [/Grenzg[aä]nger|Grenzgaenger/gi, 'Grenzgänger'],
    [/Doppelbesteuerungsabkommen/gi, 'Doppelbesteuerungsabkommen'],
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

/** True when PDF text layer looks like garbage / sparse scan remnant → prefer OCR. */
export function isWeakPdfTextLayer(text: string | null | undefined): boolean {
  const raw = text || '';
  const compact = raw.replace(/\s+/g, '');
  if (compact.length < 40) return true;

  const letters = (compact.match(/\p{L}/gu) || []).length;
  const letterRatio = letters / Math.max(1, compact.length);
  if (letterRatio < 0.4 && compact.length < 800) return true;

  // Long-ish extract but no DE tax vocabulary → likely junk text layer
  if (
    compact.length >= 40 &&
    compact.length < 2500 &&
    !/(steuer|bescheid|finanz|einkommen|veranlag|elster|lohn|festsetz|identifik)/i.test(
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
    Number(/Zahlung\s+und\s+Folgen/i.test(t));
  if (legalHits < 2) return false;
  // Still count as legal-only when amount labels are absent
  return !hasBescheidAmountLabels(t);
}

/** Festsetzung / Einkünfte / Vorauszahlung markers (any page of a multi-page Bescheid). */
export function hasBescheidAmountLabels(
  text: string | null | undefined
): boolean {
  return /Bruttoarbeitslohn|Summe\s+der\s+Eink[uü]nfte|Gesamtbetrag\s+der\s+Eink[uü]nfte|festgesetzte\s+(?:Einkommen)?steuer|Vorauszahlungen|Lohnsteuer|Solidarit[aä]tszuschlag|zu\s+zahlende\s+Steuer|Erstattung|Werbungskosten|Arbeitnehmer-Pauschbetrag|Sonderausgaben|au[sß]ergew[oö]hnliche\s+Belastungen|Kinderzuschlag|Grenzg[aä]nger/i.test(
    text || ''
  );
}
