# VoiceTest Studio — Chrome Extension & Test-Workbench

Dieses Projekt besteht aus zwei aufeinander abgestimmten Teilen:

1. **Chrome Extension (Manifest V3)** unter `voice-test-recorder/extension/`:
   Zeichnet auf beliebigen Client-Rechnern **ohne lokale KI-Modelle oder KI-APIs** DOM-Events (`click`, `change`, `submit` inkl. Passwort-Maskierung `***MASKED***`), rate-limit-geschützte Viewport-Screenshots (`JPEG`, Qualität 60 %) und Mikrofon-Audio (`audio/webm`, via Offscreen Document) auf.
2. **Node.js Express Backend & Test-Studio** (`server.ts` + React-App):
   Empfängt Aufnahmen direkt per HTTP POST (`CORS` aktiviert) oder über den manuellen `session.json`-Upload, spielt das Audio synchron zur Event- und Screenshot-Timeline ab, ermöglicht die nachträgliche manuelle Transkription (Fließtext, `[mm:ss]`-Zeilen, SRT/VTT oder Schritt-Notizen) und generiert sofort ausführbaren Testcode für **Playwright (TypeScript)**, **Playwright (Python)** und **Selenium (Python)**.

## Chrome Extension im Entwicklermodus laden

1. Lade im Test-Studio oben über **Extension** das Paket `voicetest-recorder-extension.zip` herunter und entpacke es (oder nutze direkt den Ordner `voice-test-recorder/extension/`).
2. Öffne in Google Chrome `chrome://extensions/`.
3. Aktiviere oben rechts den **Entwicklermodus** (*Developer mode*).
4. Klicke auf **Entpackte Erweiterung laden** (*Load unpacked*) und wähle den entpackten Ordner aus.
5. Öffne das Extension-Popup, trage als **Test-Studio Server-URL** die URL deines laufenden Servers ein (z. B. `http://localhost:3000` oder deine AI-Studio-/Codespaces-URL) und klicke einmalig auf **Mikrofon-Berechtigung prüfen / freigeben**.

## Server starten (Node.js)

```bash
npm install
npm run dev
```

Der Server läuft anschließend auf Port `3000`. Hochgeladene Sessions werden unter `./recordings/<sessionId>/` und generierte Tests unter `./generated_tests/` gespeichert.
