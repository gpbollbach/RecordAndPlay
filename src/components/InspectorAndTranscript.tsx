import type React from "react";
import { useState } from "react";
import { Check, Copy, Download, FileText, Image as ImageIcon, Play, Volume2 } from "lucide-react";
import type { RecordedEvent, SessionBundle } from "../shared/types.ts";
import { formatMs } from "../shared/generator.ts";

interface InspectorAndTranscriptProps {
  session: SessionBundle;
  selectedEvent: RecordedEvent | null;
  audioSrc: string | null;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  currentAudioMs: number;
  onAudioTimeUpdate: () => void;
  onSeekToMs: (ms: number) => void;
  transcriptDraft: string;
  onChangeTranscriptDraft: (value: string) => void;
  onApplyAndSaveTranscript: () => void;
  isSavingTranscript: boolean;
  transcriptSavedBanner: string | null;
}

export const InspectorAndTranscript: React.FC<InspectorAndTranscriptProps> = ({
  session,
  selectedEvent,
  audioSrc,
  audioRef,
  currentAudioMs,
  onAudioTimeUpdate,
  onSeekToMs,
  transcriptDraft,
  onChangeTranscriptDraft,
  onApplyAndSaveTranscript,
  isSavingTranscript,
  transcriptSavedBanner,
}) => {
  const [activeTab, setActiveTab] = useState<"inspector" | "transcript">("inspector");
  const [shotModeByEventId, setShotModeByEventId] = useState<Record<string, "pre" | "post">>({});
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [copiedDomEventId, setCopiedDomEventId] = useState<string | null>(null);

  const segments = session.transcriptSegments || [];

  const copyDomSnapshot = async (evt: RecordedEvent) => {
    const html = evt.domSnapshot?.html;
    if (!html) return;
    await navigator.clipboard.writeText(html);
    setCopiedDomEventId(evt.eventId);
    setTimeout(() => {
      setCopiedDomEventId((prev) => (prev === evt.eventId ? null : prev));
    }, 1800);
  };

  const downloadDomSnapshot = (evt: RecordedEvent) => {
    const html = evt.domSnapshot?.html;
    if (!html) return;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dom-snapshot-${evt.eventId || Date.now()}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const insertTimestampTemplate = () => {
    const marker = `[${formatMs(currentAudioMs).slice(0, 5)}] `;
    const next = transcriptDraft ? `${transcriptDraft.trimEnd()}\n${marker}` : marker;
    onChangeTranscriptDraft(next);
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/50 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <Volume2 className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <span>Aufnahme-Audio</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="font-mono tabular-nums text-slate-600">
              {formatMs(currentAudioMs)} / {formatMs(session.durationMs)}
            </span>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab("inspector")}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                activeTab === "inspector"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Screenshot &amp; DOM</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("transcript")}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                activeTab === "transcript"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Manuelles Transkript</span>
            </button>
          </div>
        </div>

        {audioSrc ? (
          <audio
            ref={audioRef}
            src={audioSrc}
            controls
            onTimeUpdate={onAudioTimeUpdate}
            className="w-full h-9"
          />
        ) : (
          <div className="px-3 py-2 text-xs text-slate-500 bg-white border border-slate-200 rounded-md">
            Keine Audiodatei in dieser Session enthalten. Bei echten Aufnahmen mit der Chrome Extension erscheint hier der synchronisierte WebM-Player.
          </div>
        )}
      </div>

      {activeTab === "inspector" ? (
        <div className="p-4 space-y-4">
          {!selectedEvent ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Wähle links einen Schritt aus der Timeline aus.
            </div>
          ) : (
            <>
              <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-100">
                {(() => {
                  const hasPre = Boolean(selectedEvent.screenshotDataUrl);
                  const hasPost = Boolean(selectedEvent.postScreenshotDataUrl);
                  const defaultMode: "pre" | "post" =
                    hasPost && (selectedEvent.eventType === "submit" || !hasPre) ? "post" : "pre";
                  const saved = shotModeByEventId[selectedEvent.eventId];
                  const activeMode: "pre" | "post" =
                    saved && ((saved === "post" && hasPost) || (saved === "pre" && hasPre))
                      ? saved
                      : defaultMode;
                  const activeSrc =
                    activeMode === "post"
                      ? selectedEvent.postScreenshotDataUrl
                      : selectedEvent.screenshotDataUrl;
                  const preLabel =
                    selectedEvent.eventType === "js-error"
                      ? "Momentaufnahme bei Fehler"
                      : selectedEvent.eventType === "submit"
                      ? "Vor Submit"
                      : "Vor Klick";
                  const postLabel =
                    selectedEvent.eventType === "submit"
                      ? "Nach Submit (Ergebnis)"
                      : "Nach Klick (Ergebnis)";

                  if (!hasPre && !hasPost) {
                    return (
                      <div className="h-44 flex flex-col items-center justify-center text-xs text-slate-500 px-4 text-center">
                        <ImageIcon className="w-6 h-6 text-slate-400 mb-2" aria-hidden="true" />
                        <span>Kein Screenshot für diesen Schritt gespeichert (Rate-Limit oder geschützte Seite).</span>
                      </div>
                    );
                  }

                  const shotAnnotations = (selectedEvent.annotations || []).filter(
                    (ann) => (ann.target || "pre") === activeMode
                  );

                  return (
                    <>
                      {(hasPost || shotAnnotations.length > 0) && (
                        <div className="px-3 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-600">
                            {hasPost
                              ? activeMode === "post"
                                ? postLabel
                                : preLabel
                              : "Screenshot"}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            {shotAnnotations.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setShowAnnotations((v) => !v)}
                                className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                              >
                                {showAnnotations
                                  ? `Markierungen ausblenden (${shotAnnotations.length})`
                                  : `Markierungen einblenden (${shotAnnotations.length})`}
                              </button>
                            )}
                            {hasPost && hasPre && (
                              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShotModeByEventId((prev) => ({
                                      ...prev,
                                      [selectedEvent.eventId]: "pre",
                                    }))
                                  }
                                  className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap transition-colors ${
                                    activeMode === "pre"
                                      ? "bg-white text-slate-900 shadow-xs"
                                      : "text-slate-600 hover:text-slate-900"
                                  }`}
                                >
                                  {preLabel}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShotModeByEventId((prev) => ({
                                      ...prev,
                                      [selectedEvent.eventId]: "post",
                                    }))
                                  }
                                  className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap transition-colors ${
                                    activeMode === "post"
                                      ? "bg-white text-slate-900 shadow-xs"
                                      : "text-slate-600 hover:text-slate-900"
                                  }`}
                                >
                                  {postLabel}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                      <div className="p-2 flex justify-center bg-slate-100">
                        <div className="relative inline-block max-w-full leading-none">
                          <img
                            src={activeSrc || ""}
                            alt={`Screenshot bei ${formatMs(selectedEvent.timestampMs)}`}
                            referrerPolicy="no-referrer"
                            className="block max-w-full max-h-[280px] w-auto h-auto"
                          />
                          {showAnnotations && shotAnnotations.length > 0 && (
                            <div className="absolute inset-0 pointer-events-none">
                              {shotAnnotations.map((ann, idx) => {
                                const color = ["#dc2626", "#d97706", "#4f46e5", "#16a34a"].includes(ann.color)
                                  ? ann.color
                                  : "#dc2626";
                                const nearTop = ann.yPct < 7;
                                return (
                                  <div
                                    key={ann.id}
                                    style={{
                                      left: `${ann.xPct}%`,
                                      top: `${ann.yPct}%`,
                                      width: `${ann.wPct}%`,
                                      height: `${ann.hPct}%`,
                                      borderColor: color,
                                    }}
                                    className="absolute border-[3px] rounded-[3px] shadow-[0_0_0_1px_rgba(255,255,255,0.85)]"
                                  >
                                    <span
                                      style={{ backgroundColor: color }}
                                      className={`absolute left-[-1px] px-1.5 py-0.5 text-[10px] font-bold leading-tight text-white whitespace-nowrap max-w-[180px] truncate ${
                                        nearTop
                                          ? "top-[-1px] rounded-br"
                                          : "top-[-1px] -translate-y-full rounded-t rounded-br"
                                      }`}
                                    >
                                      {ann.label ? `${idx + 1}. ${ann.label}` : `#${idx + 1}`}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              {selectedEvent.eventType === "js-error" ? (
                <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg space-y-2 text-xs">
                  <div className="font-semibold text-red-900">
                    JavaScript-Fehlerdetails (
                    {selectedEvent.errorMeta?.kind === "unhandled-rejection"
                      ? "Promise Rejection"
                      : selectedEvent.errorMeta?.kind === "console-error"
                      ? "console.error"
                      : "Laufzeitfehler"}
                    )
                  </div>
                  <div className="text-red-950 font-mono font-medium break-words">
                    {selectedEvent.errorMeta?.message || selectedEvent.elementMeta.innerText || "—"}
                  </div>
                  <div className="text-red-800 truncate">
                    <span className="text-red-600">Quelle: </span>
                    <span className="font-mono">
                      {selectedEvent.errorMeta?.source
                        ? selectedEvent.errorMeta.lineno != null
                          ? selectedEvent.errorMeta.colno != null
                            ? `${selectedEvent.errorMeta.source}:${selectedEvent.errorMeta.lineno}:${selectedEvent.errorMeta.colno}`
                            : `${selectedEvent.errorMeta.source}:${selectedEvent.errorMeta.lineno}`
                          : selectedEvent.errorMeta.source
                        : "—"}
                    </span>
                  </div>
                  <div className="text-red-800 truncate">
                    <span className="text-red-600">URL: </span>
                    <span className="font-mono">{selectedEvent.url}</span>
                  </div>
                  {selectedEvent.errorMeta?.stack && (
                    <pre className="p-2.5 bg-white border border-red-200 rounded text-[11px] font-mono text-red-900 overflow-x-auto whitespace-pre-wrap break-all max-h-36">
                      {selectedEvent.errorMeta.stack}
                    </pre>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
                    <div className="font-semibold text-slate-700">Selektor-Metadaten</div>
                    <div className="text-slate-600 truncate">
                      <span className="text-slate-400">data-testid: </span>
                      <span className="font-mono text-slate-900">
                        {selectedEvent.elementMeta.dataTestId || "—"}
                      </span>
                    </div>
                    <div className="text-slate-600 truncate">
                      <span className="text-slate-400">aria-label: </span>
                      <span className="font-mono text-slate-900">
                        {selectedEvent.elementMeta.ariaLabel || "—"}
                      </span>
                    </div>
                    <div className="text-slate-600 truncate">
                      <span className="text-slate-400">id / name: </span>
                      <span className="font-mono text-slate-900">
                        {selectedEvent.elementMeta.id || "—"} / {selectedEvent.elementMeta.name || "—"}
                      </span>
                    </div>
                    <div className="text-slate-600 truncate">
                      <span className="text-slate-400">CSS: </span>
                      <span className="font-mono text-slate-900">
                        {selectedEvent.elementMeta.cssSelector}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
                    <div className="font-semibold text-slate-700">Kontext &amp; HTML-Auszug</div>
                    <div className="text-slate-600 truncate">
                      <span className="text-slate-400">URL: </span>
                      <span className="font-mono text-slate-900">{selectedEvent.url}</span>
                    </div>
                    <pre className="p-2 bg-white border border-slate-200 rounded text-[11px] font-mono text-slate-700 overflow-x-auto whitespace-pre-wrap break-all max-h-24">
                      {selectedEvent.elementMeta.outerHTML}
                    </pre>
                  </div>
                </div>
              )}

              {selectedEvent.domSnapshot?.html && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-800">
                        DOM-Abbild zum Fehlerzeitpunkt
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500">
                        {[
                          selectedEvent.domSnapshot.nodeCount
                            ? `${selectedEvent.domSnapshot.nodeCount} Elemente`
                            : null,
                          `${Math.max(1, Math.round(selectedEvent.domSnapshot.html.length / 1024))} KB`,
                          selectedEvent.domSnapshot.truncated ? "gekürzt bei 1,5 MB" : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void copyDomSnapshot(selectedEvent)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                      >
                        {copiedDomEventId === selectedEvent.eventId ? (
                          <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>
                          {copiedDomEventId === selectedEvent.eventId ? "Kopiert" : "DOM kopieren"}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadDomSnapshot(selectedEvent)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                      >
                        <Download className="w-3 h-3" aria-hidden="true" />
                        <span>DOM als .html laden</span>
                      </button>
                    </div>
                  </div>
                  <pre className="p-2.5 bg-slate-900 text-slate-100 rounded-md text-[11px] font-mono overflow-auto whitespace-pre-wrap break-all max-h-52">
                    {selectedEvent.domSnapshot.html.length > 120000
                      ? `${selectedEvent.domSnapshot.html.slice(0, 120000)}\n\n... [Vorschau bei 120.000 Zeichen gekürzt — vollständiges HTML über „DOM kopieren“ oder „DOM als .html laden“]`
                      : selectedEvent.domSnapshot.html}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-600 leading-relaxed">
              Füge dein manuelles Transkript ein (Format <code className="font-mono">[mm:ss] Text</code>, SRT/VTT oder einfache Zeilen). Sätze mit Erwartungen wie „muss ‚Erfolgreich‘ stehen“ werden automatisch als Assertions erkannt.
            </p>
            {audioSrc && (
              <button
                type="button"
                onClick={insertTimestampTemplate}
                className="px-2.5 py-1 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md hover:bg-indigo-100 whitespace-nowrap shrink-0"
              >
                Aktuellen Zeitstempel einfügen
              </button>
            )}
          </div>

          <textarea
            value={transcriptDraft}
            onChange={(e) => onChangeTranscriptDraft(e.target.value)}
            rows={7}
            placeholder="[00:02] Ich gebe meine E-Mail-Adresse ein.&#10;[00:14] Jetzt klicke ich auf Speichern. Danach muss oben 'Erfolgreich gespeichert' stehen."
            className="w-full p-3 text-xs font-mono leading-relaxed bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-2 focus:outline-indigo-600 focus:bg-white"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              {transcriptSavedBanner ? (
                <span className="text-emerald-700 font-medium">{transcriptSavedBanner}</span>
              ) : (
                <span>{segments.length} erkannte Zeitsegmente synchronisiert</span>
              )}
            </div>

            <button
              type="button"
              onClick={onApplyAndSaveTranscript}
              disabled={isSavingTranscript}
              className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {isSavingTranscript ? "Speichern..." : "Transkript synchronisieren & speichern"}
            </button>
          </div>

          {segments.length > 0 && (
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-44 overflow-y-auto">
              {segments.map((seg) => (
                <div
                  key={seg.id}
                  className="px-3 py-2 flex items-start justify-between gap-3 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onSeekToMs(seg.startMs)}
                    className="inline-flex items-center gap-1 font-mono tabular-nums text-indigo-700 hover:underline shrink-0"
                    title="Zur Stelle im Audio springen"
                  >
                    <Play className="w-3 h-3" aria-hidden="true" />
                    <span>{formatMs(seg.startMs).slice(0, 5)}</span>
                  </button>
                  <div className="flex-1 text-slate-700">
                    <span>{seg.text}</span>
                    {seg.detectedAssertion && (
                      <span className="ml-2 text-emerald-700 font-medium">
                        (Assertion: „{seg.detectedAssertion}“)
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
