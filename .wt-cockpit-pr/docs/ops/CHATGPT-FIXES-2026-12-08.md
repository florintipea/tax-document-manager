# ChatGPT-Fixes — 2026-12-08

Liviu hat die Punkte **1–5** freigegeben. Umgesetzt als Copy-/Klarstellungs-Fixes (kein Deploy).

## Nicht gemacht (explizit)

- Adresse im Impressum **nicht** entfernt
- Keine Fake-DPA / Fake-Handelsregister / Fake-USt-IdNr.
- Kein großes AI-UI
- Kein Deploy

## P0

### 1. Impressum: § 5 TMG → § 5 DDG

- `legal.impressumIntro` in **DE/EN** auf **§ 5 DDG (Digitale-Dienste-Gesetz)** umgestellt.
- Andere Locales (es/ro/el) hatten keinen TMG-Impressum-Text — nichts zu ändern.
- Compliance-Hinweis in `docs/DATENSCHUTZ-COMPLIANCE.md` angepasst (DDG, nicht TMG).

### 2. Handelsregister / USt TODO ehrlich

- `legal.impressumRegisterTodo` klarer: noch **nicht hinterlegt**; nur ergänzen, **falls gesetzlich erforderlich**; **keine Fantasienummern**.
- Adresse und Kontakt unverändert.

## P1

### 3. Login: Passwort nie Klartext — bcrypt-Hash

- Falscher Claim „never stores your password“ entfernt.
- Neu: `auth.passwordStorageNote` — nie Klartext, nur sicherer **bcrypt**-Hash; Browser-Speichern optional.
- Locales: **de, en, es, ro, el**.
- Login-UI: `app/auth/login/page.tsx` nutzt `t("auth.passwordStorageNote")`.

### 4. Trust Center / Beleg-Check: Regeln vs. BYO-KI

Kurzer Kontrast überall, wo der Claim stand:

- **ohne API-Key:** regelnbasiert
- **optionale KI:** nur mit eigenem Key (BYO)

Betroffen u. a.: `trust.byoBody` / `byoStep3`, `belegCheck.*`, `guestBeleg.*` (DE/EN + es/ro/el Sync).

### 5. Pricing: Lizenz bleibt; ohne Jahres-Updates keine neuen Packs

- Eine Zeile in `billing.licenseModelNote` (alle Locales).
- Zusätzlich auf `/pricing` angezeigt (`app/pricing/page.tsx`).
- Billing-Settings nutzen denselben Key weiter.

## Geänderte Dateien

| Datei | Was |
|-------|-----|
| `lib/i18n/messages/de.json` | Impressum DDG + TODO, Passwort, Trust/Beleg, Lizenzzeile |
| `lib/i18n/messages/en.json` | wie DE (EN) |
| `lib/i18n/messages/es.json` | Passwort, Trust/Beleg, Lizenzzeile |
| `lib/i18n/messages/ro.json` | Passwort, Trust/Beleg, Lizenzzeile |
| `lib/i18n/messages/el.json` | Passwort, Trust/Beleg, Lizenzzeile |
| `app/auth/login/page.tsx` | bcrypt-Copy via i18n |
| `app/pricing/page.tsx` | `licenseModelNote` sichtbar |
| `docs/DATENSCHUTZ-COMPLIANCE.md` | DDG / ehrliches TODO |
| `docs/ops/CHATGPT-FIXES-2026-12-08.md` | dieses Log |

## Kurz-Check

1. `/legal/impressum` — § 5 DDG; Handelsregister-TODO ohne Fake-Nummern; Adresse da.
2. `/auth/login` — bcrypt/Klartext-Hinweis (Locale-abhängig).
3. `/trust` und `/beleg-check` — Regeln ohne Key vs. optionale BYO-KI.
4. `/pricing` und Billing — Lizenz bleibt; ohne Updates keine neuen Regelpakete/Features.
