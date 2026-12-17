import type React from "react";
import { Download, ShieldCheck } from "lucide-react";

const FEATURES = [
  {
    num: "01.",
    title: "Aufnahme & direkter Review-Tab",
    description:
      "Starte eine Aufnahme direkt im Popup. Jeder Klick, jede Eingabe, Vorher-/Nachher-Screenshots sowie optionale Audio- und JS-Fehler-Daten werden erfasst. Beim Stoppen öffnet sich automatisch der Review-Tab.",
    meta: "Keine Export-Umwege im Popup · Passwörter immer als ***MASKED***",
  },
  {
    num: "02.",
    title: "URL-Auto-Schutz (3-Schritte-Ringpuffer)",
    description:
      "Hinterlege eigene Dev-Domains oder Pfad-Muster (z. B. http://localhost:3000/*). Auf überwachten Seiten merkt sich die Extension automatisch die letzten 3 Schritte samt Screenshots — jederzeit per „In Review öffnen“ abrufbar.",
    meta: "Live-Status direkt am Icon (MON / M:1–M:3) und im Popup",
  },
  {
    num: "03.",
    title: "JS-Fehler-Overlay & DOM-Snapshot",
    description:
      "Tritt auf einer überwachten URL ein unbemerkter JavaScript-Fehler auf, erscheint ein dezentes Overlay auf der Webseite. Die letzten 3 Schritte plus ein bereinigter DOM-Snapshot (.html) werden automatisch als Vorfall gesichert.",
    meta: "Erfasst Laufzeitfehler, unhandled Rejections & console.error",
  },
  {
    num: "04.",
    title: "Screenshot-Maskierung & Markierungen",
    description:
      "Schwärze oder verpixele sensible Bereiche über verschieb- und skalierbare Kästen dauerhaft direkt im Screenshot, bevor du HTML-Berichte oder session.json weitergibst.",
    meta: "Zusätzlich farbige Hinweis-Kästen und eigene Schritt-Notizen",
  },
  {
    num: "05.",
    title: "Live-Replay direkt im Browser",
    description:
      "Spiele jede Session über „Im Browser abspielen“ Schritt für Schritt gegen deine Web-App ab — mit konfigurierbarem Tempo, Auto-Wait, Konto-Override und automatischer Pause bei Passwort-Feldern.",
    meta: "Inklusive Schritt-Protokoll in der Zeitleiste",
  },
  {
    num: "06.",
    title: "Playwright, HTML-Bericht & DOM-Export",
    description:
      "Exportiere im Review-Tab sauberen Playwright-TypeScript-Code (.spec.ts), lade alle Schritte als eigenständigen HTML-Report („Download Schritte als html“) oder speichere DOM-Snapshot und session.json.",
    meta: "Läuft vollständig lokal im Browser ohne Cloud-Zwang",
  },
];

export const ExtensionSetupView: React.FC = () => {
  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-semibold text-indigo-600">
            Chrome Extension · Onboarding &amp; Funktionsübersicht
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            RecordAndPlay einrichten &amp; alle Funktionen verstehen
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Die Erweiterung arbeitet vollständig <strong>lokal in Chrome ohne Server</strong>: Starte gezielt eine Aufnahme oder monitore deine URLs automatisch mit 3-Schritte-Ringpuffer und JS-Fehler-Erkennung. Alle Auswertungen, Maskierungen, Live-Replays und Exporte erfolgen zentral im Review-Tab.
          </p>
        </div>

        <a
          href="/api/extension.zip"
          download="recordandplay-extension.zip"
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          <span>Extension als ZIP laden</span>
        </a>
      </section>

      <section className="space-y-3" aria-label="Hauptfunktionen nach Zielgruppe">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Hauptfunktionen auf einen Blick</h2>
          <span className="text-xs text-slate-500">
            Links verständlich erklärt · Rechts mit technischen Details
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div>
              <div className="text-[11px] font-bold text-slate-500">
                Für Endanwender · ohne Fachsprache
              </div>
              <h3 className="text-sm font-bold text-slate-900 mt-0.5">
                Einfach zeigen statt lang erklären
              </h3>
            </div>
            <ul className="list-disc pl-4 space-y-2 text-xs text-slate-600 leading-relaxed">
              <li>
                <strong className="text-slate-900">Klicks &amp; Abläufe aufnehmen:</strong> Ein Klick startet die Aufnahme, am Ende öffnet sich sofort die fertige Übersicht mit allen Bildern.
              </li>
              <li>
                <strong className="text-slate-900">Automatische Fehler-Sicherung:</strong> Auf ausgewählten Seiten merkt sich die Erweiterung im Hintergrund die letzten 3 Schritte – passiert ein Fehler, geht nichts verloren.
              </li>
              <li>
                <strong className="text-slate-900">Vertrauliche Daten verdecken:</strong> Namen, E-Mail-Adressen oder Beträge lassen sich per verschiebbarem Kasten direkt auf dem Screenshot schwärzen oder weichzeichnen.
              </li>
              <li>
                <strong className="text-slate-900">Verständlich weitergeben:</strong> Notizen und farbige Markierungen ergänzen und alles als übersichtliche HTML-Seite („Download Schritte als html“) versenden.
              </li>
            </ul>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div>
              <div className="text-[11px] font-bold text-indigo-600">
                Für Entwickler · mit Fachsprache
              </div>
              <h3 className="text-sm font-bold text-slate-900 mt-0.5">
                Repro-Daten &amp; Automatisierung
              </h3>
            </div>
            <ul className="list-disc pl-4 space-y-2 text-xs text-slate-600 leading-relaxed">
              <li>
                <strong className="text-slate-900">Playwright-Code-Generierung:</strong> Erzeugt deterministische <code className="font-mono">.spec.ts</code>-Tests mit stabilen Locators (<code className="font-mono">data-testid</code>, ARIA, Role) und optionalem <code className="font-mono">TEST_USERNAME</code>-Override.
              </li>
              <li>
                <strong className="text-slate-900">URL-Monitoring &amp; 3-Step-Ringpuffer:</strong> Wildcard-Rules aktivieren Pre/Post-Screenshot-Pufferung sowie Capture von <code className="font-mono">error</code>, <code className="font-mono">unhandledrejection</code> &amp; <code className="font-mono">console.error</code> inkl. Stacktrace.
              </li>
              <li>
                <strong className="text-slate-900">Sanitisierter DOM-Snapshot:</strong> Friert beim Fehler oder Live-Review-Sprung das aktuelle Document als bereinigten <code className="font-mono">.html</code>-Snapshot ein (Passwörter als <code className="font-mono">***MASKED***</code>).
              </li>
              <li>
                <strong className="text-slate-900">Browser-Live-Replay &amp; Portabilität:</strong> Führt aufgezeichnete Schritte mit Auto-Wait, Replay-Timing, Credential-Pause und vollständigem <code className="font-mono">session.json</code>-Export aus.
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Funktionen im Überblick</h2>
          <span className="text-xs text-slate-500">
            Steuerung im Popup · Bearbeitung &amp; Export im Review-Tab
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {FEATURES.map((feat) => (
            <article
              key={feat.num}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <span className="font-mono text-xs font-bold tabular-nums text-indigo-600">
                  {feat.num}
                </span>
                <h3 className="text-sm font-bold text-slate-900">{feat.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{feat.description}</p>
              </div>
              <div className="pt-2.5 border-t border-slate-100 text-[11px] text-slate-500">
                {feat.meta}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <h2 className="text-base font-semibold text-slate-900">
          Installation &amp; erster Start in Google Chrome
        </h2>

        <ol className="space-y-4 text-sm text-slate-700">
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-indigo-700 tabular-nums shrink-0">01.</span>
            <div>
              <div className="font-semibold text-slate-900">ZIP entpacken</div>
              <p className="text-slate-600 mt-0.5 text-xs leading-relaxed">
                Lade <code className="font-mono">recordandplay-extension.zip</code> herunter und entpacke das Archiv in einen lokalen Ordner.
              </p>
            </div>
          </li>
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-indigo-700 tabular-nums shrink-0">02.</span>
            <div>
              <div className="font-semibold text-slate-900">Entwicklermodus aktivieren &amp; laden</div>
              <p className="text-slate-600 mt-0.5 text-xs leading-relaxed">
                Öffne <code className="font-mono">chrome://extensions/</code>, aktiviere oben rechts <strong>Entwicklermodus</strong> und lade den entpackten Ordner über <strong>Entpackte Erweiterung laden</strong>. Direkt danach öffnet sich automatisch die Einführungsseite der Extension.
              </p>
            </div>
          </li>
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-indigo-700 tabular-nums shrink-0">03.</span>
            <div>
              <div className="font-semibold text-slate-900">URL-Auto-Schutz oder Aufnahme nutzen</div>
              <p className="text-slate-600 mt-0.5 text-xs leading-relaxed">
                Aktiviere auf deinen Entwicklungsseiten per Klick <strong>+ Domain überwachen</strong> oder starte gezielt eine <strong>Aufnahme</strong>. Optionale Einstellungen (Mikrofon-Audio, JS-Fehler, Fehler-Overlay) findest du unter <strong>Aufnahme-Optionen</strong>.
              </p>
            </div>
          </li>
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-indigo-700 tabular-nums shrink-0">04.</span>
            <div>
              <div className="font-semibold text-slate-900">Im Review-Tab prüfen, maskieren &amp; exportieren</div>
              <p className="text-slate-600 mt-0.5 text-xs leading-relaxed">
                Nach dem Stoppen oder bei einem Vorfall öffnet sich der Review-Tab automatisch. Dort kannst du Screenshots maskieren, Schritte live abspielen sowie Playwright-Code (<code className="font-mono">.spec.ts</code>), <strong>Download Schritte als html</strong>, den DOM-Snapshot oder <code className="font-mono">session.json</code> exportieren.
              </p>
            </div>
          </li>
        </ol>

        <div className="pt-4 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-600">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Datenschutz-Hinweis: Eingaben in Passwort-Feldern (<code className="font-mono">type=&quot;password&quot;</code>) werden bereits direkt im Tab durch <code className="font-mono">***MASKED***</code> ersetzt und auch in DOM-Snapshots maskiert.
          </span>
        </div>
      </section>
    </div>
  );
};
