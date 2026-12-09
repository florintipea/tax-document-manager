# Tester 004 — ChatGPT Monitor & Verbesserungsloop

Kurzleitfaden: ChatGPT als **Tester nr 4** einsetzen, Aktivität in Admin beobachten, Ergebnisse an Cursor zurückgeben und TaxDoc iterativ verbessern.

| Feld | Wert |
|------|------|
| Live | https://taxdoc-beta.onrender.com |
| Login | https://taxdoc-beta.onrender.com/auth/login |
| Tester-Konto | `tester004@taxdoc.test` |
| Passwort | `TaxDocTest2026!` (wie in `docs/TESTER-INVITE-DE.md`) |
| Admin | `lf.tipea@gmail.com` |
| Slot | **4** (bei `TEST_ACCOUNT_COUNT=200` → 3-stelliges Padding) |

---

## 1) ChatGPT als Tester 4 zuweisen

### Empfohlen: Label „ChatGPT“ am Slot 4 setzen

Die Spalte **Vergeben an** kommt aus `BetaInvite.assignedToName` / `assignedToEmail`. Zusätzlich erscheint `User.name` unter der Tester-E-Mail.

**Render Shell** (Production), nachdem die App DB-Zugang hat:

```bash
npx tsx -e '
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const email = "tester004@taxdoc.test";
const user = await db.user.findUnique({ where: { email } });
if (!user) throw new Error("tester004 fehlt — zuerst create-test-accounts");
await db.user.update({ where: { id: user.id }, data: { name: "ChatGPT" } });
await db.betaInvite.upsert({
  where: { userId: user.id },
  create: {
    userId: user.id,
    testerEmail: email,
    assignedToEmail: "chatgpt@taxdoc.internal",
    assignedToName: "ChatGPT",
  },
  update: {
    assignedToEmail: "chatgpt@taxdoc.internal",
    assignedToName: "ChatGPT",
  },
});
console.log("OK: tester004 labeled ChatGPT");
await db.$disconnect();
'
```

Danach in Admin → Tester-Aktivität: Slot **#4** zeigt Name **ChatGPT** und Vergeben an **ChatGPT**.

### Alternative (nur wenn Slot 4 der nächste freie ist)

Öffentliche Zuweisung über https://taxdoc-beta.onrender.com/beta bzw. `/beta-anfrage` mit Name `ChatGPT` und einer eindeutigen E-Mail. Das vergibt immer den **nächsten freien** Slot — nicht gezielt Slot 4. Für feste Zuordnung Slot 4 → Script oben nutzen.

### Was ChatGPT bekommt

Kopiere den Block aus Abschnitt **„ChatGPT-Testbrief (DE)“** unten in einen ChatGPT-Chat. Keine `.env`-Secrets weitergeben.

---

## 2) Wo Liviu die Aktivität beobachtet

Als Admin (`lf.tipea@gmail.com`) einloggen, dann:

| Ort | URL | Was du siehst |
|-----|-----|----------------|
| **Tester-Aktivität** | [/admin/tester-activity](https://taxdoc-beta.onrender.com/admin/tester-activity) | Slot #4: Login, Uploads, KI-Chats, Feedback-Anzahl, Status, Support-Nachricht |
| **Feedback / Bugs** | [/admin/reports](https://taxdoc-beta.onrender.com/admin/reports) | `TestReport` (feedback / bug / error), inkl. Seite & Text |
| **Support-Chat** | [/admin/support](https://taxdoc-beta.onrender.com/admin/support) | In-App-Hilfe; Escalations; proaktiv „Nachricht senden“ |
| **Admin-Zentrale** | [/admin](https://taxdoc-beta.onrender.com/admin) | Insights, kürzlich aktive Tester, Glocke |
| **Beta KPI** | [/admin/beta-funnel](https://taxdoc-beta.onrender.com/admin/beta-funnel) | Funnel / Aggregat (nicht session-detail) |
| **SSE-Badge** | `/api/admin/notifications/stream` | Unread-Notifications + escalated Threads (Navbar-Glocke) |

### Was technisch getrackt wird

- **Login:** `User.lastLoginAt`
- **Uploads:** `Document`-Count + letzter Upload
- **KI:** `AIInteraction`-Count
- **Feedback:** `TestReport` (In-App Feedback-Dialog: Feedback oder Bug)
- **Chat:** `SupportThread` / `SupportMessage` (Bot + Admin + User)
- **SSE:** Admin-Notification-Badge (kein volles Activity-Log-Stream)
- **Kein** separates Session-Replay / Keystroke-Log — Beobachten = Admin-UI + von ChatGPT zurückgegebene Notizen

---

## 3) Nach einer Session an Cursor zurückgeben

Bitte in den Cursor-Chat (dieses Workspace) einfügen:

1. **Kurzprotokoll** (5–15 Zeilen): was getestet, wo hängen geblieben, Erwartung vs. Ist
2. **Bugs / UX** als Liste: Schwere (blocker / major / minor), Seite/URL, Repro-Schritte
3. **Screenshots** oder Pfade zu Exporten (wenn vorhanden)
4. **In-App-Feedback-IDs** oder Titel aus `/admin/reports`, falls ChatGPT Feedback gesendet hat
5. Optional: Support-Chat-Auszug von `/admin/support` für tester004

Vorlage zum Einfügen:

```
## ChatGPT Tester004 Session — YYYY-MM-DD

### Flow
- …

### Bugs / UX
- [blocker|major|minor] …

### Feedback in App
- Report: …

### Bitte priorisieren / fixen
1. …
```

---

## 4) Recurring Improvement Loop

```
observe → list bugs/UX → fix priority → verify → repeat
```

1. **Observe:** Admin Tester-Aktivität + Reports + Support während/nach der Session; Cursor-Paste von ChatGPT.
2. **List:** Issues sammeln (Bug vs. UX vs. Copy/Legal). Keine echten Steuer-/PII-Daten.
3. **Fix priority:**
   - P0 Blocker (Login, Upload kaputt, Crash)
   - P1 Major UX (unklare Schritte, falsche Labels, toter Link)
   - P2 Polish / Nice-to-have
4. **Verify:** Fix deployen → ChatGPT kurz denselben Flow erneut → Admin-Metriken prüfen.
5. **Learn:** Wiederkehrende Pain Points in Roadmap/Docs festhalten; Brief für nächste Session anpassen.

Cursor-Agent-Rolle: Session-Notizen lesen → priorisierte Fix-Liste vorschlagen → nach Freigabe umsetzen → kurz re-testen lassen.

---

## 5) ChatGPT-Testbrief (DE) — copy-paste

```
Du bist Beta-Tester Nr. 4 für TaxDoc (Hilfsmittel zur Beleg-Organisation und Steuerjahr-Vorbereitung — KEINE Steuerberatung, kein ELSTER-Auto-Submit).

Login:
URL: https://taxdoc-beta.onrender.com/auth/login
E-Mail: tester004@taxdoc.test
Passwort: TaxDocTest2026!

Regeln:
- Nur fiktive Testdaten (keine echten Namen, Adressen, Steuer-IDs, Belege von echten Personen).
- TaxDoc ist ein Hilfsmittel (§ 5 StBerG) — keine verbindliche Steuerberatung geben oder erwarten.
- Bugs/UX-Probleme: wenn möglich über den In-App-Feedback-Button melden (Feedback oder Bug). Zusätzlich kurze Notizen für mich behalten.

Bitte erkunden (ca. 20–40 Min):
1. Login → Onboarding/Tour (falls angezeigt)
2. Dashboard
3. Dokumente: kleines fiktives PDF/Foto hochladen, Zuordnung prüfen
4. Steuerrechner: fiktive Eingaben speichern, Ergebnis grob prüfen
5. Optional: KI-Assistent / ELSTER-Checkliste / Hilfe-Chat — stichprobenartig
6. Ein Feedback oder einen Bug über die In-App-Funktion senden

Am Ende liefere mir:
- Was funktioniert hat
- Was unklar oder kaputt war (mit Seite + Schritten)
- 3 konkrete Verbesserungsvorschläge (priorisiert)
```

---

## 6) Verwandte Docs

- `docs/TESTER-INVITE-DE.md` — Zugangsdaten & Einladungsvorlage
- `docs/ADMIN-LIVE-SUPPORT.md` — Support-Chat, SSE, Onboarding
- `docs/BETA-FUNNEL-AUTOMATION.md` — Beta-Funnel / Admin-KPIs
