import type React from "react";
import { useMemo, useState } from "react";
import { RefreshCw, Search, Trash2 } from "lucide-react";
import type { SessionSummary } from "../shared/types.ts";
import { formatMs } from "../shared/generator.ts";

interface SessionSidebarProps {
  sessions: SessionSummary[];
  activeSessionId: string | null;
  isLoading: boolean;
  onSelectSession: (sessionId: string) => void;
  onRefresh: () => void;
  onDeleteSession: (sessionId: string) => void;
}

export const SessionSidebar: React.FC<SessionSidebarProps> = ({
  sessions,
  activeSessionId,
  isLoading,
  onSelectSession,
  onRefresh,
  onDeleteSession,
}) => {
  const [query, setQuery] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.sessionId.toLowerCase().includes(q) ||
        s.startUrl.toLowerCase().includes(q)
    );
  }, [sessions, query]);

  return (
    <aside className="w-full lg:w-[272px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
      <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">Aufnahmen</h2>
        <button
          type="button"
          onClick={onRefresh}
          title="Sessions neu laden"
          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="p-3 border-b border-slate-200">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Sessions filtern..."
            aria-label="Sessions filtern"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-2 focus:outline-indigo-600 focus:bg-white"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-[300px] lg:max-h-none">
        {isLoading && sessions.length === 0 ? (
          <div className="p-4 space-y-3">
            <div className="h-12 bg-slate-100 rounded-md animate-pulse" />
            <div className="h-12 bg-slate-100 rounded-md animate-pulse" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-5 text-xs text-slate-500 leading-relaxed">
            Keine passenden Sessions gefunden. Zeichne einen Walkthrough mit der Extension auf oder importiere eine session.json.
          </div>
        ) : (
          filtered.map((item) => {
            const isSelected = item.sessionId === activeSessionId;
            return (
              <div
                key={item.sessionId}
                className={`group px-4 py-3 transition-colors ${
                  isSelected ? "bg-indigo-50/70" : "hover:bg-slate-50"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectSession(item.sessionId)}
                    className="text-left min-w-0 flex-1 focus-visible:outline-2 focus-visible:outline-indigo-600"
                  >
                    <div
                      className={`text-sm font-medium truncate ${
                        isSelected ? "text-indigo-950" : "text-slate-900"
                      }`}
                    >
                      {item.sessionId}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 truncate">
                      {item.startUrl || "Unbekannte URL"}
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500 tabular-nums font-mono">
                      <span>{item.eventCount} Events</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatMs(item.durationMs).slice(0, 5)}</span>
                      {item.hasAudio && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans">Audio</span>
                        </>
                      )}
                      {item.isDemo && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans text-indigo-700">Beispiel</span>
                        </>
                      )}
                    </div>
                  </button>

                  {confirmDeleteId === item.sessionId ? (
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteSession(item.sessionId);
                        setConfirmDeleteId(null);
                      }}
                      className="text-xs font-medium text-red-700 hover:underline shrink-0 whitespace-nowrap"
                    >
                      Löschen
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.sessionId)}
                      title="Session löschen"
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-slate-400 hover:text-red-600 transition-opacity shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
