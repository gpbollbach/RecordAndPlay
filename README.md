# RecordAndPlay & VoiceTest Studio

Dieses Projekt kombiniert eine **serverlose Chrome Extension (Manifest V3)** zur lokalen Fehler- und Test-Aufzeichnung mit einem **optionalen Web-Studio (React + Express)** zum Herunterladen des Extension-Pakets und Auswerten exportierter `session.json`-Sessions.

<p align="center">
  <img src="docs/screenshots/recordandplay-welcome.png" alt="RecordAndPlay Einführungsseite mit Funktionsübersicht in Chrome" width="100%" />
</p>

---

## Zwei Betriebsarten

1. **RecordAndPlay Chrome Extension (`extension/`, v1.4.2)** — arbeitet **vollständig lokal im Browser ohne Server und ohne KI-APIs**:
   - Einheitliche Steuerzentrale im Popup (`popup.html`) ohne überladene Export-Leisten.
   - Jeder abgeschlossene Durchlauf, jeder gepufferte Schritt und jeder gemeldete Fehler öffnet direkt den **Review-Tab (`review.html`)** als zentralen Ort für Prüfung, Maskierung, Live-Replay und Export.
2. **Optionales Web-Studio & Node.js-Backend (`server.ts` + React-App)**:
   - Läuft auf Port `3000`, stellt das aktuelle Extension-Archiv unter `/api/extension.zip` bereit und ermöglicht den zentralen Import, die Ansicht und die Code-Generierung für `session.json`-Bundles (inkl. iPadOS-Safari-Setup und Onboarding-Übersicht).

---

## Funktionen im Überblick

### Für Endanwender & Fachabteilung (ohne Fachsprache)
- **Abläufe einfach aufnehmen:** Per Klick auf **Aufnahme starten** werden Klicks, Eingaben und Screenshots mitgeschnitten; beim Stoppen öffnet sich automatisch die Review-Übersicht.
- **Automatische Fehler-Sicherung (URL-Monitoring):** Auf ausgewählten Webseiten merkt sich die Extension im Hintergrund die letzten 3 Schritte – tritt ein Fehler auf, geht nichts verloren.
- **Vertrauliche Daten maskieren:** Namen, E-Mail-Adressen oder Beträge lassen sich im Review-Tab über verschieb- und skalierbare Kästen direkt im Screenshot schwärzen oder weichzeichnen.
- **Verständlich weitergeben:** Kommentare und Markierungen ergänzen und über **Download Schritte als html** als eigenständige HTML-Seite teilen.

### Für Entwickler & QA (technische Details)
- **Playwright-TypeScript-Export (`.spec.ts`):** Deterministische Testgenerierung mit priorisierten Locators (`data-testid`, ARIA-Label, Role, ID/CSS) und optionaler Parametrisierung (`TEST_USERNAME`).
- **URL-Monitoring & 3-Step-Ringpuffer (`watchlist-matcher.js`):** Wildcard-Regeln (z. B. `http://localhost:3000/*`) puffern laufend Pre-/Post-Screenshots (`MON` / `M:1`–`M:3` am Badge). Über **In Review öffnen** ist der Ringpuffer jederzeit abrufbar – auch ohne vorherigen Fehler.
- **JS-Fehler-Capture & In-Page-Overlay (`page-error-monitor.js`):** Erfasst `error`, `unhandledrejection` und `console.error` im `MAIN`-World-Kontext, blendet ein dezentes Shadow-DOM-Overlay direkt auf der Seite ein und friert die letzten 3 Schritte samt Stacktrace als Vorfall ein.
- **Sanitisierter DOM-Snapshot (`.html`):** Speichert beim JS-Fehler oder Live-Sprung in den Review-Tab ein bereinigtes Abbild des aktuellen DOMs (Passwörter als `***MASKED***`), exportierbar als `.html`.
- **Live-Browser-Replay:** Spielt aufgezeichnete Flows Schritt für Schritt im echten Chrome-Tab ab – mit wählbarem Tempo, Auto-Wait, Konto-Override und automatischer Passwort-Pause.
- **Review-Tab-Exporte (`review.html`):** **Download Schritte als html** (Standalone-Viewer mit Replay & Lightbox), Playwright `.spec.ts`, DOM-Snapshot `.html`, Bug-Bericht (`.md` in die Zwischenablage) sowie `session.json` öffnen/speichern und **Funktionen & Einführung** im Zahnrad-Menü.

---

## Architektur, Abläufe & Walkthrough

Drei eigenständige, interaktive Archify-Diagramme und ein geführter HTML-Walkthrough geben einen schnellen Überblick über Aufbau und Abläufe von RecordAndPlay. Alle Seiten werden über GitHub Pages direkt im Browser angezeigt.

### Archify-Diagramme

| Diagramm | Inhalt | Link |
| --- | --- | --- |
| **Projektarchitektur** | Komponenten und Zusammenspiel von Chrome Extension, Service Worker, Content Script, Speicherung und optionalem Web-Studio. | [Architektur öffnen](https://gpbollbach.github.io/RecordAndPlay/archify/architecture-recordandplay.html) |
| **Sequenz „Aufnahme → Review“** | Nachrichtenfluss vom Start im Popup über Content Script, Service Worker und optionale Audioaufnahme bis zum geladenen Review-Tab. | [Sequenz öffnen](https://gpbollbach.github.io/RecordAndPlay/archify/sequence-aufnahme-review.html) |
| **Workflow „Aufnehmen/Monitoren → Ticket-Anhang“** | Nutzerperspektive mit Screens und Aktionen: manuelle Aufnahme oder URL-Monitoring, Review und HTML-Export bis zum manuellen Anhängen im Ticketsystem. | [Workflow öffnen](https://gpbollbach.github.io/RecordAndPlay/archify/workflow-aufnahme-ticket.html) |

### Geführter Walkthrough

[**RecordAndPlay verstehen**](https://gpbollbach.github.io/RecordAndPlay/walkthroughs/onboarding.html) führt in sechs Schritten vom Popup über Content Script und Service Worker bis zu Review-Tab, URL-Monitoring und Testgenerierung. Jeder Schritt enthält echte Code-Auszüge mit Zeilenangaben, Quellenverweise und Checkpoints. Die Quelldaten liegen unter [`walkthroughs/onboarding/walkthrough.json`](walkthroughs/onboarding/walkthrough.json).

Gesamtübersicht: [Architektur, Abläufe & Walkthrough auf GitHub Pages](https://gpbollbach.github.io/RecordAndPlay/)

---

## Einblick in die Extension

<p align="center">
  <img src="docs/screenshots/recordandplay-popup.png" alt="RecordAndPlay Popup mit Aufnahme-Start, URL-Auto-Schutz und Auto-Vorfällen" width="330" />
</p>
<p align="center"><sub><strong>Popup als Steuerzentrale:</strong> Aufnahme starten, URL-Auto-Schutz verwalten und Auto-Vorfälle direkt im Review-Tab öffnen.</sub></p>

<p align="center">
  <img src="docs/screenshots/recordandplay-review.png" alt="RecordAndPlay Review-Tab mit Timeline, Screenshot-Inspektor und generiertem Playwright-Testcode" width="900" />
</p>
<p align="center"><sub><strong>Review-Tab:</strong> Timeline, Screenshot-Inspektor mit Maskierungs- und Markierungswerkzeugen sowie generierter Playwright-Testcode.</sub></p>

---

## Chrome Extension installieren & starten

1. Entpacke `recordandplay-extension.zip` (über das Web-Studio unter **Chrome Extension** oder direkt `/api/extension.zip`) bzw. nutze direkt den Ordner `extension/`.
2. Öffne in Google Chrome `chrome://extensions/`, aktiviere oben rechts den **Entwicklermodus** und lade den Ordner über **Entpackte Erweiterung laden**.
3. Beim ersten Installieren öffnet sich automatisch die Einführungsseite (`welcome.html`); beim ersten Öffnen des Popups erscheint zudem ein einmaliger Willkommens-Hinweis mit direktem Verweis auf das **`?`**-Hilfesymbol oben rechts.
4. Öffne eine Webseite, klicke auf das **RecordAndPlay**-Icon und wähle **+ Domain überwachen** (für automatisches URL-Monitoring) oder **Aufnahme starten** (beendet über **Aufnahme stoppen & Review öffnen**).
5. *Optional für Audio:* Unter **Aufnahme-Optionen** **Audio aufnehmen** aktivieren und einmalig die Mikrofon-Berechtigung freigeben.

---

## Datenschutz lokal im Browser

- Eingaben in Passwort-Feldern (`type="password"`) werden direkt im Content Script durch `***MASKED***` ersetzt, bevor Daten den Tab verlassen.
- DOM-Snapshots entfernen das Extension-Overlay und maskieren Passwort- sowie sensible Formularwerte vor dem Speichern.
- Manuelle Screenshot-Maskierungen brennen geschwärzte oder weichgezeichnete Bereiche dauerhaft in die Bilddaten ein, bevor Exporte (`Download Schritte als html` oder `session.json`) erzeugt werden.

---

## Optionales Web-Studio lokal starten

```bash
npm install
npm run dev
```

Das Web-Studio startet auf `http://localhost:3000`. Für einen Produktions-Build:

```bash
npm run build
npm start
```
