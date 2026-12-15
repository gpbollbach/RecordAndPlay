import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TopBar, type StudioView } from "./components/TopBar.tsx";
import { SessionSidebar } from "./components/SessionSidebar.tsx";
import { TimelinePanel } from "./components/TimelinePanel.tsx";
import { InspectorAndTranscript } from "./components/InspectorAndTranscript.tsx";
import { CodeGeneratorPanel } from "./components/CodeGeneratorPanel.tsx";
import { ExtensionSetupView } from "./components/ExtensionSetupView.tsx";
import { IpadSetupView } from "./components/IpadSetupView.tsx";
import { UploadView } from "./components/UploadView.tsx";
import { formatMs, generateTestCode, parseManualTranscript } from "./shared/generator.ts";
import type {
  RecordedEvent,
  SessionBundle,
  SessionSummary,
  TestFramework,
} from "./shared/types.ts";

export default function App() {
  const [activeView, setActiveView] = useState<StudioView>("workbench");
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [activeSession, setActiveSession] = useState<SessionBundle | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [activePlaybackEventId, setActivePlaybackEventId] = useState<string | null>(null);
  const [currentAudioMs, setCurrentAudioMs] = useState(0);

  const [transcriptDraft, setTranscriptDraft] = useState("");
  const [isSavingTranscript, setIsSavingTranscript] = useState(false);
  const [transcriptSavedBanner, setTranscriptSavedBanner] = useState<string | null>(null);

  const [framework, setFramework] = useState<TestFramework>("playwright-ts");
  const [testName, setTestName] = useState("");
  const [isSavingTest, setIsSavingTest] = useState(false);
  const [savedPathBanner, setSavedPathBanner] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const annotationSaveTimerRef = useRef<number | null>(null);

  const loadSessionDetail = useCallback(async (sessionId: string) => {
    setIsLoadingDetail(true);
    setErrorBanner(null);
    setSavedPathBanner(null);
    setTranscriptSavedBanner(null);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`);
      if (!res.ok) {
        throw new Error(`Session konnte nicht geladen werden (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as { session: SessionBundle };
      setActiveSession(data.session);
      setSelectedEventId(data.session.events[0]?.eventId ?? null);
      setActivePlaybackEventId(null);
      setCurrentAudioMs(0);
      setTranscriptDraft(data.session.manualTranscriptRaw || "");
      setTestName(data.session.sessionId);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Fehler beim Laden der Session.");
    } finally {
      setIsLoadingDetail(false);
    }
  }, []);

  const refreshSessions = useCallback(
    async (preferredSessionId?: string) => {
      setIsLoadingSessions(true);
      setErrorBanner(null);
      try {
        const res = await fetch("/api/sessions");
        if (!res.ok) {
          throw new Error(`Sessions konnten nicht abgerufen werden (HTTP ${res.status}).`);
        }
        const data = (await res.json()) as { sessions: SessionSummary[] };
        setSessions(data.sessions);

        const targetId =
          preferredSessionId ||
          (activeSession && data.sessions.some((s) => s.sessionId === activeSession.sessionId)
            ? activeSession.sessionId
            : data.sessions[0]?.sessionId);

        if (targetId && (!activeSession || preferredSessionId || targetId !== activeSession.sessionId)) {
          await loadSessionDetail(targetId);
        } else if (!targetId) {
          setActiveSession(null);
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : "Server nicht erreichbar.");
      } finally {
        setIsLoadingSessions(false);
      }
    },
    [activeSession, loadSessionDetail]
  );

  useEffect(() => {
    void refreshSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
      if (activeSession?.sessionId === sessionId) {
        setActiveSession(null);
      }
      await refreshSessions();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Löschen fehlgeschlagen.");
    }
  };

  const handleSeekToMs = useCallback((ms: number) => {
    setCurrentAudioMs(ms);
    if (audioRef.current) {
      audioRef.current.currentTime = Math.max(0, ms / 1000);
    }
  }, []);

  const handleSelectEvent = (evt: RecordedEvent) => {
    setSelectedEventId(evt.eventId);
    handleSeekToMs(evt.timestampMs);
  };

  const handleAudioTimeUpdate = () => {
    if (!audioRef.current || !activeSession) return;
    const ms = Math.round(audioRef.current.currentTime * 1000);
    setCurrentAudioMs(ms);

    let currentEvt: RecordedEvent | null = null;
    for (const evt of activeSession.events) {
      if (evt.timestampMs <= ms + 400) {
        currentEvt = evt;
      } else {
        break;
      }
    }
    setActivePlaybackEventId(currentEvt?.eventId ?? null);
  };

  const persistTranscriptAndEvents = useCallback(
    async (sessionId: string, rawText: string, events: RecordedEvent[]) => {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/transcript`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          manualTranscriptRaw: rawText,
          events,
        }),
      });
      if (!res.ok) {
        throw new Error(`Speichern fehlgeschlagen (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as { session: SessionBundle };
      return data.session;
    },
    []
  );

  const handleUpdateEventAnnotation = (
    eventId: string,
    patch: { spokenNote?: string; expectedAssertion?: string }
  ) => {
    if (!activeSession) return;
    const updatedEvents = activeSession.events.map((evt) =>
      evt.eventId === eventId ? { ...evt, ...patch } : evt
    );
    const nextSession: SessionBundle = {
      ...activeSession,
      events: updatedEvents,
    };
    setActiveSession(nextSession);

    if (annotationSaveTimerRef.current) {
      window.clearTimeout(annotationSaveTimerRef.current);
    }
    const targetId = activeSession.sessionId;
    const draftSnapshot = transcriptDraft;
    annotationSaveTimerRef.current = window.setTimeout(() => {
      void persistTranscriptAndEvents(targetId, draftSnapshot, updatedEvents).catch(() => {});
    }, 500);
  };

  const handleApplyAndSaveTranscript = async () => {
    if (!activeSession) return;
    setIsSavingTranscript(true);
    setTranscriptSavedBanner(null);
    setErrorBanner(null);
    try {
      const saved = await persistTranscriptAndEvents(
        activeSession.sessionId,
        transcriptDraft,
        activeSession.events
      );
      setActiveSession(saved);
      setTranscriptSavedBanner("Transkript gespeichert und Zeitleiste aktualisiert.");
      await refreshSessions(saved.sessionId);
    } catch (err) {
      // Fall back to local parsing even if offline
      const parsed = parseManualTranscript(
        transcriptDraft,
        activeSession.events,
        activeSession.durationMs
      );
      setActiveSession({
        ...activeSession,
        manualTranscriptRaw: transcriptDraft,
        transcriptSegments: parsed,
      });
      setErrorBanner(err instanceof Error ? err.message : "Transkript konnte nicht gespeichert werden.");
    } finally {
      setIsSavingTranscript(false);
    }
  };

  const generatedTest = useMemo(() => {
    if (!activeSession) {
      return {
        framework,
        filename: "test_walkthrough.spec.ts",
        code: "// Bitte links eine Session auswählen oder importieren.",
      };
    }
    return generateTestCode(activeSession, framework, testName);
  }, [activeSession, framework, testName]);

  const handleSaveGeneratedTestToServer = async () => {
    if (!activeSession) return;
    setIsSavingTest(true);
    setSavedPathBanner(null);
    setErrorBanner(null);
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(activeSession.sessionId)}/generate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ framework, testName }),
        }
      );
      if (!res.ok) {
        throw new Error(`Testdatei konnte nicht gespeichert werden (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as { savedPath: string };
      setSavedPathBanner(data.savedPath);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Speichern fehlgeschlagen.");
    } finally {
      setIsSavingTest(false);
    }
  };

  const audioSrc = useMemo(() => {
    if (!activeSession) return null;
    if (activeSession.audioUrl) return activeSession.audioUrl;
    if (activeSession.audioBase64) {
      return `data:${activeSession.audioMimeType || "audio/webm"};base64,${activeSession.audioBase64}`;
    }
    return null;
  }, [activeSession]);

  const selectedEvent = useMemo(() => {
    if (!activeSession) return null;
    return (
      activeSession.events.find((e) => e.eventId === selectedEventId) ||
      activeSession.events[0] ||
      null
    );
  }, [activeSession, selectedEventId]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        activeView={activeView}
        onChangeView={setActiveView}
        onTriggerQuickUpload={() => setActiveView("upload")}
      />

      {errorBanner && (
        <div className="bg-red-50 border-b border-red-200 px-6 py-2.5 text-xs text-red-800 flex items-center justify-between gap-4">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="font-semibold hover:underline shrink-0"
          >
            Schließen
          </button>
        </div>
      )}

      {activeView === "extension" && (
        <main className="flex-1">
          <ExtensionSetupView />
        </main>
      )}

      {activeView === "ipad" && (
        <main className="flex-1">
          <IpadSetupView />
        </main>
      )}

      {activeView === "upload" && (
        <main className="flex-1">
          <UploadView
            onUploaded={(session) => {
              setActiveSession(session);
              setSelectedEventId(session.events[0]?.eventId ?? null);
              setTranscriptDraft(session.manualTranscriptRaw || "");
              setTestName(session.sessionId);
              setActiveView("workbench");
              void refreshSessions(session.sessionId);
            }}
          />
        </main>
      )}

      {activeView === "workbench" && (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          <SessionSidebar
            sessions={sessions}
            activeSessionId={activeSession?.sessionId ?? null}
            isLoading={isLoadingSessions}
            onSelectSession={(id) => void loadSessionDetail(id)}
            onRefresh={() => void refreshSessions()}
            onDeleteSession={(id) => void handleDeleteSession(id)}
          />

          <main className="flex-1 p-5 lg:p-6 overflow-y-auto">
            {isLoadingDetail ? (
              <div className="max-w-6xl space-y-4">
                <div className="h-16 bg-white border border-slate-200 rounded-xl animate-pulse" />
                <div className="h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
              </div>
            ) : !activeSession ? (
              <div className="max-w-xl mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
                <h1 className="text-lg font-bold text-slate-900">Keine Aufnahme ausgewählt</h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Lade eine mit der Chrome Extension erstellte <code className="font-mono">session.json</code> hoch oder richte die Extension für deinen Browser ein.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveView("upload")}
                    className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700"
                  >
                    Session importieren
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView("extension")}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    Extension laden
                  </button>
                </div>
              </div>
            ) : (
              <div className="max-w-[1360px] mx-auto space-y-5">
                <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0">
                    <h1 className="text-base font-bold text-slate-900 truncate">
                      {activeSession.sessionId}
                    </h1>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono truncate max-w-md">
                        {activeSession.startUrl || "—"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {activeSession.events.length} Events
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Dauer {formatMs(activeSession.durationMs)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {new Date(activeSession.recordedAt).toLocaleString("de-DE")}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveView("extension")}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      Extension einrichten
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                  <div className="xl:col-span-5">
                    <TimelinePanel
                      events={activeSession.events}
                      transcriptSegments={activeSession.transcriptSegments || []}
                      selectedEventId={selectedEvent?.eventId ?? null}
                      activePlaybackEventId={activePlaybackEventId}
                      onSelectEvent={handleSelectEvent}
                      onUpdateEventAnnotation={handleUpdateEventAnnotation}
                    />
                  </div>

                  <div className="xl:col-span-7 space-y-5">
                    <InspectorAndTranscript
                      session={activeSession}
                      selectedEvent={selectedEvent}
                      audioSrc={audioSrc}
                      audioRef={audioRef}
                      currentAudioMs={currentAudioMs}
                      onAudioTimeUpdate={handleAudioTimeUpdate}
                      onSeekToMs={handleSeekToMs}
                      transcriptDraft={transcriptDraft}
                      onChangeTranscriptDraft={setTranscriptDraft}
                      onApplyAndSaveTranscript={() => void handleApplyAndSaveTranscript()}
                      isSavingTranscript={isSavingTranscript}
                      transcriptSavedBanner={transcriptSavedBanner}
                    />

                    <CodeGeneratorPanel
                      framework={framework}
                      onChangeFramework={setFramework}
                      testName={testName}
                      onChangeTestName={setTestName}
                      filename={generatedTest.filename}
                      code={generatedTest.code}
                      onSaveToServer={() => void handleSaveGeneratedTestToServer()}
                      isSaving={isSavingTest}
                      savedPathBanner={savedPathBanner}
                    />
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      )}
    </div>
  );
}
