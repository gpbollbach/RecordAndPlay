import type React from "react";
import { useState } from "react";
import { Check, Copy, Download, ShieldCheck } from "lucide-react";

export const ExtensionSetupView: React.FC = () => {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const serverOrigin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

  const handleCopyOrigin = async () => {
    try {
      await navigator.clipboard.writeText(serverOrigin);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h1 className="text-xl font-bold text-slate-900">
              Chrome Extension (Manifest V3) herunterladen &amp; einrichten
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Die Erweiterung arbeitet vollständig <strong>ohne Server und ohne KI-APIs</strong> direkt in Chrome: Sie erfasst DOM-Interaktionen (Passwörter als <code className="font-mono">***MASKED***</code>), JPEG-Screenshots sowie <code className="font-mono">audio/webm</code>-Aufnahmen und erzeugt den Playwright- oder Selenium-Testcode direkt lokal im Popup oder im integrierten Review-Tab.
            </p>
          </div>

          <a
            href="/api/extension.zip"
            download="voicetest-recorder-extension.zip"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Extension als ZIP laden</span>
          </a>
        </div>

        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-700">
              Optional: Test-Studio Server-URL für Team-Upload
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Für den reinen Einzel-Export nicht nötig. Falls du Sessions zentral archivieren möchtest, trage diese Adresse im aufklappbaren Server-Bereich der Extension ein.
            </div>
          </div>

          <div className="flex items-center gap-2">
            <code className="px-3 py-1.5 text-xs font-mono bg-slate-100 border border-slate-200 rounded-md text-slate-900">
              {serverOrigin}
            </code>
            <button
              type="button"
              onClick={handleCopyOrigin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {copiedUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  <span>Kopiert</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>URL kopieren</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <h2 className="text-base font-semibold text-slate-900">
          Installation in Google Chrome (Entwicklermodus)
        </h2>

        <ol className="space-y-4 text-sm text-slate-700">
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-indigo-700 tabular-nums shrink-0">01.</span>
            <div>
              <div className="font-semibold text-slate-900">ZIP entpacken oder Projektordner öffnen</div>
              <p className="text-slate-600 mt-0.5">
                Entpacke <code className="font-mono">voicetest-recorder-extension.zip</code> in einen lokalen Ordner (im Repository liegt sie ebenfalls unter <code className="font-mono">voice-test-recorder/extension/</code>).
              </p>
            </div>
          </li>
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-indigo-700 tabular-nums shrink-0">02.</span>
            <div>
              <div className="font-semibold text-slate-900">Entwicklermodus in Chrome aktivieren</div>
              <p className="text-slate-600 mt-0.5">
                Öffne <code className="font-mono">chrome://extensions/</code>, aktiviere oben rechts den Schalter <strong>Entwicklermodus</strong> und klicke auf <strong>Entpackte Erweiterung laden</strong>.
              </p>
            </div>
          </li>
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-indigo-700 tabular-nums shrink-0">03.</span>
            <div>
              <div className="font-semibold text-slate-900">Mikrofon-Berechtigung einmalig freigeben</div>
              <p className="text-slate-600 mt-0.5">
                Klicke im Extension-Popup auf <strong>Mikrofon-Berechtigung prüfen / freigeben</strong>. Dadurch speichert Chrome die Freigabe dauerhaft, sodass das Offscreen-Dokument beim Starten nicht blockiert wird.
              </p>
            </div>
          </li>
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-indigo-700 tabular-nums shrink-0">04.</span>
            <div>
              <div className="font-semibold text-slate-900">Aufnehmen &amp; Playwright-Test direkt ohne Server erzeugen</div>
              <p className="text-slate-600 mt-0.5">
                Klicke auf <strong>Aufnahme starten</strong>, führe deine Schritte durch und stoppe mit <strong>Aufnahme stoppen</strong>. Danach kannst du den fertigen Playwright-/Selenium-Code sowie optional <code className="font-mono">.webm</code>-Audio und <code className="font-mono">session.json</code> direkt im Popup laden oder über <strong>Im lokalen Review-Tab bearbeiten</strong> Transkript &amp; Assertions ergänzen.
              </p>
            </div>
          </li>
        </ol>

        <div className="pt-4 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-600">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Datenschutz-Hinweis: Eingaben in Passwort-Feldern (<code className="font-mono">type=&quot;password&quot;</code>) werden direkt im Content Script durch <code className="font-mono">***MASKED***</code> ersetzt, bevor ein Event den Tab verlässt.
          </span>
        </div>
      </div>
    </div>
  );
};
