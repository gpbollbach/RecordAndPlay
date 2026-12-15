# VoiceTest Studio — Serverlose Chrome Extension & Optionales Test-Studio

Dieses Projekt bietet zwei Betriebsarten:

1. **Serverlose Chrome Extension (Manifest V3)** unter `voice-test-recorder/extension/`:
   Läuft **vollständig ohne Server und ohne KI-APIs** direkt in Google Chrome:
   - Erfasst DOM-Events (`click`, `change`, `submit` mit Passwort-Maskierung `***MASKED***`), rate-limit-geschützte JPEG-Screenshots und `audio/webm`-Sprachaufnahmen (via Offscreen Document).
   - **Sofort-Export im Popup**: Nach **Aufnahme stoppen** lassen sich direkt Playwright (TypeScript / Python) oder Selenium (Python) herunterladen bzw. kopieren — ebenso optional die `.webm`-Audiodatei und `session.json`.
   - **Lokaler Review-Tab (`review.html`)**: Öffnet sich direkt innerhalb der Extension (`chrome-extension://.../review.html`), spielt die WebM-Aufnahme synchron zur Event- und Screenshot-Timeline ab, erlaubt die Pflege manueller Transkripte & Assertions und erzeugt den Testcode live im Browser.

2. **Optionales Node.js Express Backend & Web-Studio** (`server.ts` + React-App):
   Kann optional auf Port `3000` gestartet werden, um die Extension bequem als `.zip` herunterzuladen oder `session.json`-Dateien zentral im Team abzulegen.

## Chrome Extension ohne Server laden

1. Kopiere den Ordner `voice-test-recorder/extension/` (oder lade `voicetest-recorder-extension.zip` über das Web-Studio herunter und entpacke ihn).
2. Öffne in Google Chrome `chrome://extensions/`, aktiviere oben rechts den **Entwicklermodus** und klicke auf **Entpackte Erweiterung laden**.
3. Klicke im Extension-Popup einmalig auf **Mikrofon-Berechtigung prüfen / freigeben**.
4. Starte eine Aufnahme, kommentiere deine Schritte, klicke auf **Aufnahme stoppen** und exportiere den Playwright-Test direkt im Popup oder über **Im lokalen Review-Tab bearbeiten**.

## Optionales Web-Studio lokal starten

```bash
npm install
npm run dev
```
