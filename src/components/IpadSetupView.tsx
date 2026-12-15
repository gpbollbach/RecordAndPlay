import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Check, Copy, Play, ShieldCheck, Smartphone } from "lucide-react";
import {
  buildIpadBookmarkletUrl,
  buildIpadRecorderInlineScript,
} from "../shared/ipadRecorderScript.ts";

export const IpadSetupView: React.FC = () => {
  const inlineScript = useMemo(() => buildIpadRecorderInlineScript(), []);
  const bookmarkletUrl = useMemo(() => buildIpadBookmarkletUrl(), []);
  const bookmarkAnchorRef = useRef<HTMLAnchorElement | null>(null);

  const [copiedTarget, setCopiedTarget] = useState<"shortcut" | "bookmarklet" | null>(null);
  const [previewLaunched, setPreviewLaunched] = useState(false);

  useEffect(() => {
    const el = bookmarkAnchorRef.current;
    if (el) {
      el.setAttribute("href", bookmarkletUrl);
    }
  }, [bookmarkletUrl]);

  const handleCopy = async (text: string, target: "shortcut" | "bookmarklet") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      setTimeout(() => setCopiedTarget(null), 2000);
    } catch {
      // Clipboard access denied
    }
  };

  const handleLaunchPreview = () => {
    try {
      const runner = new Function(inlineScript);
      runner();
      setPreviewLaunched(true);
    } catch {
      setPreviewLaunched(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h1 className="text-xl font-bold text-slate-900">
              iPadOS Safari Recorder (ohne Mac &amp; ohne Xcode)
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Zeichne Walkthroughs und Bugs direkt in Safari auf dem iPad auf — auf jeder beliebigen Web-App. Das schwebende Touch-Panel exportiert fertigen <strong>Playwright-TypeScript-Code (<code className="font-mono">.spec.ts</code>)</strong> und eine mit dem Chrome-Review-Tab kompatible <code className="font-mono">session.json</code>.
            </p>
          </div>

          <button
            type="button"
            onClick={handleLaunchPreview}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>Overlay hier testen</span>
          </button>
        </div>

        {previewLaunched && (
          <div className="pt-3 border-t border-slate-200 text-xs font-medium text-emerald-700">
            Das iPadOS-Recorder-Overlay wurde unten eingeblendet — du kannst hier direkt eine Test-Aufnahme ausprobieren.
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
              <span>Weg 1 (Empfohlen): Apple Kurzbefehl für iPadOS Safari</span>
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Funktioniert auch auf Websites mit strenger Content-Security-Policy (CSP), weil Apple Kurzbefehle das Script direkt über das Safari-Teilen-Menü ausführt.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleCopy(inlineScript, "shortcut")}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 whitespace-nowrap shrink-0"
          >
            {copiedTarget === "shortcut" ? (
              <>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kurzbefehl-Code kopiert</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kurzbefehl-JavaScript kopieren</span>
              </>
            )}
          </button>
        </div>

        <ol className="space-y-3 text-sm text-slate-700">
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-indigo-700 tabular-nums shrink-0">01.</span>
            <div>
              <strong>Kurzbefehle-App auf dem iPad öffnen</strong> und oben rechts über <code className="font-mono">+</code> einen neuen Kurzbefehl namens <strong>VoiceTest iPad</strong> anlegen.
            </div>
          </li>
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-indigo-700 tabular-nums shrink-0">02.</span>
            <div>
              Die Aktion <strong>JavaScript auf Webseite ausführen</strong> (unter Safari) hinzufügen und den kopierten Code dort einfügen. Als Eingabe <em>Kurzbefehlseingabe</em> (Webseite aus Safari) belassen.
            </div>
          </li>
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-indigo-700 tabular-nums shrink-0">03.</span>
            <div>
              Unten in den Kurzbefehl-Details (Info-Symbol) den Schalter <strong>Im Teilen-Blatt anzeigen</strong> aktivieren (unter iPadOS Einstellungen → Safari ggf. <em>JavaScript aus Apple-Events erlauben</em> bzw. Berechtigung einmalig bestätigen).
            </div>
          </li>
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-indigo-700 tabular-nums shrink-0">04.</span>
            <div>
              Auf jeder Web-App in iPad-Safari auf <strong>Teilen → VoiceTest iPad</strong> tippen, Walkthrough aufnehmen und am Ende per <strong>Teilen / AirDrop</strong> oder Download als <code className="font-mono">.spec.ts</code> und <code className="font-mono">session.json</code> sichern.
            </div>
          </li>
        </ol>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
              <span>Weg 2: Safari-Bookmarklet (Lesezeichen)</span>
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Ziehe die Schaltfläche in deine Lesezeichenleiste (über iCloud-Safari-Sync sofort auf dem iPad verfügbar) oder kopiere den <code className="font-mono">javascript:</code>-Link manuell in ein Safari-Lesezeichen.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              ref={bookmarkAnchorRef}
              onClick={(e) => {
                e.preventDefault();
                handleLaunchPreview();
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 whitespace-nowrap"
            >
              VoiceTest iPad Recorder
            </a>

            <button
              type="button"
              onClick={() => void handleCopy(bookmarkletUrl, "bookmarklet")}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              {copiedTarget === "bookmarklet" ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  <span>Link kopiert</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Bookmarklet-Link kopieren</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 space-y-2 text-xs text-slate-600">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Seitenwechsel &amp; PC-Replay:</strong> Innerhalb von Single-Page-Apps bleibt das Panel durchgehend sichtbar. Nach einem harten Seiten-Reload derselben Domain tippst du den Kurzbefehl bzw. das Lesezeichen erneut an — alle bisherigen Schritte werden aus <code className="font-mono">sessionStorage</code> automatisch wiederhergestellt. Die exportierte <code className="font-mono">session.json</code> kannst du am PC direkt im lokalen Review-Tab der Chrome-Extension öffnen und im Browser abspielen.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
