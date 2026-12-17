import type React from "react";
import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Camera, Lock } from "lucide-react";
import type { RecordedEvent, TranscriptSegment } from "../shared/types.ts";
import { formatMs } from "../shared/generator.ts";

interface TimelinePanelProps {
  events: RecordedEvent[];
  transcriptSegments: TranscriptSegment[];
  selectedEventId: string | null;
  activePlaybackEventId: string | null;
  onSelectEvent: (event: RecordedEvent) => void;
  onUpdateEventAnnotation: (
    eventId: string,
    patch: { spokenNote?: string; expectedAssertion?: string }
  ) => void;
}

type EventFilter = "all" | "click" | "input" | "assertion" | "error";

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  events,
  transcriptSegments,
  selectedEventId,
  activePlaybackEventId,
  onSelectEvent,
  onUpdateEventAnnotation,
}) => {
  const [filter, setFilter] = useState<EventFilter>("all");

  const segmentByEventId = useMemo(() => {
    const map = new Map<string, TranscriptSegment[]>();
    for (const seg of transcriptSegments) {
      if (!seg.matchedEventId) continue;
      const list = map.get(seg.matchedEventId) || [];
      list.push(seg);
      map.set(seg.matchedEventId, list);
    }
    return map;
  }, [transcriptSegments]);

  const jsErrorCount = useMemo(
    () => events.filter((e) => e.eventType === "js-error").length,
    [events]
  );

  const filteredEvents = useMemo(() => {
    return events.filter((evt) => {
      if (filter === "click") return evt.eventType === "click";
      if (filter === "input")
        return evt.eventType === "change" || evt.eventType === "input" || evt.eventType === "submit";
      if (filter === "assertion") {
        const matched = segmentByEventId.get(evt.eventId) || [];
        return Boolean(
          evt.expectedAssertion?.trim() || matched.some((s) => Boolean(s.detectedAssertion))
        );
      }
      if (filter === "error") {
        return evt.eventType === "js-error";
      }
      return true;
    });
  }, [events, filter, segmentByEventId]);

  const selectedEvent = events.find((e) => e.eventId === selectedEventId) || null;

  return (
    <section className="bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Synchron-Timeline</h2>
          <p className="text-xs text-slate-500">
            Klick auf einen Schritt synchronisiert Audio und Screenshot.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: "all", label: "Alle" },
              { id: "click", label: "Klicks" },
              { id: "input", label: "Eingaben" },
              { id: "assertion", label: "Assertions" },
              { id: "error", label: jsErrorCount > 0 ? `Fehler (${jsErrorCount})` : "Fehler" },
            ] as { id: EventFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                filter === tab.id
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="divide-y divide-slate-100 overflow-y-auto max-h-[430px]">
        {filteredEvents.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">
            Keine Events für diesen Filter vorhanden.
          </div>
        ) : (
          filteredEvents.map((evt, index) => {
            const isSelected = evt.eventId === selectedEventId;
            const isPlayingHere = evt.eventId === activePlaybackEventId;
            const isJsErr = evt.eventType === "js-error";
            const errMeta = evt.errorMeta;
            const matchedSegs = segmentByEventId.get(evt.eventId) || [];
            const hasAssertion = Boolean(
              evt.expectedAssertion?.trim() || matchedSegs.some((s) => s.detectedAssertion)
            );
            const errKindLabel =
              errMeta?.kind === "unhandled-rejection"
                ? "Promise Rejection"
                : errMeta?.kind === "console-error"
                ? "console.error"
                : "Laufzeitfehler";
            const errLocation = errMeta?.source
              ? errMeta.lineno != null
                ? errMeta.colno != null
                  ? `${errMeta.source}:${errMeta.lineno}:${errMeta.colno}`
                  : `${errMeta.source}:${errMeta.lineno}`
                : errMeta.source
              : "";
            const label = isJsErr
              ? errMeta?.message || evt.elementMeta.innerText || "JavaScript-Fehler"
              : evt.elementMeta.dataTestId ||
                evt.elementMeta.ariaLabel ||
                evt.elementMeta.innerText ||
                evt.elementMeta.id ||
                evt.elementMeta.cssSelector;

            return (
              <button
                key={evt.eventId}
                type="button"
                onClick={() => onSelectEvent(evt)}
                className={`w-full text-left px-4 py-3 transition-colors block focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                  isJsErr ? "border-l-[3px] border-l-red-600 " : ""
                }${
                  isSelected
                    ? isJsErr
                      ? "bg-red-50/90"
                      : "bg-indigo-50/70"
                    : isPlayingHere
                    ? "bg-amber-50/60"
                    : isJsErr
                    ? "bg-red-50/35 hover:bg-red-50/70"
                    : "hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums min-w-0">
                    <span className="text-slate-400">#{index + 1}</span>
                    <span className="font-medium text-slate-700">{formatMs(evt.timestampMs)}</span>
                    <span aria-hidden="true">·</span>
                    {isJsErr ? (
                      <>
                        <span className="font-sans font-semibold text-red-700 uppercase">
                          JS-FEHLER
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans text-red-600 truncate">{errKindLabel}</span>
                      </>
                    ) : (
                      <>
                        <span className="font-sans font-medium text-slate-700 uppercase">
                          {evt.eventType}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans text-slate-500">&lt;{evt.elementMeta.tagName}&gt;</span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 text-xs text-slate-500">
                    {isJsErr && (
                      <AlertTriangle className="w-3.5 h-3.5 text-red-600" aria-label="JavaScript-Fehler" />
                    )}
                    {evt.value === "***MASKED***" && (
                      <span className="inline-flex items-center gap-1 text-amber-700" title="Passwort maskiert">
                        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Maskiert</span>
                      </span>
                    )}
                    {evt.screenshotDataUrl && (
                      <Camera className="w-3.5 h-3.5 text-slate-400" aria-label="Screenshot vorhanden" />
                    )}
                    {hasAssertion && (
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-emerald-600"
                        aria-label="Assertion verknüpft"
                      />
                    )}
                  </div>
                </div>

                <div
                  className={`mt-1 text-sm font-medium truncate ${
                    isJsErr ? "text-red-900" : "text-slate-900"
                  }`}
                >
                  {label}
                </div>

                {errLocation && (
                  <div className="mt-0.5 text-xs text-red-700 font-mono truncate">
                    Quelle: {errLocation}
                  </div>
                )}

                {evt.value && evt.value !== "***MASKED***" && (
                  <div className="mt-0.5 text-xs text-slate-600 font-mono truncate">
                    Wert: {evt.value}
                  </div>
                )}

                {(evt.spokenNote || matchedSegs.length > 0) && (
                  <div className="mt-1.5 text-xs text-slate-600 line-clamp-2">
                    „{evt.spokenNote || matchedSegs.map((s) => s.text).join(" ")}“
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>

      {selectedEvent && (
        <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-3">
          <div className="text-xs font-semibold text-slate-700">
            Schritt-Annotation ({formatMs(selectedEvent.timestampMs)})
          </div>
          <div>
            <label
              htmlFor="step-spoken-note"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              Gesprochene Notiz / Kontext
            </label>
            <input
              id="step-spoken-note"
              type="text"
              value={selectedEvent.spokenNote || ""}
              onChange={(e) =>
                onUpdateEventAnnotation(selectedEvent.eventId, { spokenNote: e.target.value })
              }
              placeholder="z. B. Ich gebe die Login-Daten ein..."
              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-2 focus:outline-indigo-600"
            />
          </div>
          <div>
            <label
              htmlFor="step-assertion"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              Erwarteter Text / Assertion (erzeugt expect / WebDriverWait)
            </label>
            <input
              id="step-assertion"
              type="text"
              value={selectedEvent.expectedAssertion || ""}
              onChange={(e) =>
                onUpdateEventAnnotation(selectedEvent.eventId, {
                  expectedAssertion: e.target.value,
                })
              }
              placeholder="z. B. Erfolgreich gespeichert"
              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-2 focus:outline-indigo-600"
            />
          </div>
        </div>
      )}
    </section>
  );
};
