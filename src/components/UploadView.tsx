import type React from "react";
import { useRef, useState } from "react";
import { FileAudio, FileJson, Upload } from "lucide-react";
import type { SessionBundle } from "../shared/types.ts";

interface UploadViewProps {
  onUploaded: (session: SessionBundle) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const str = typeof reader.result === "string" ? reader.result : "";
      const idx = str.indexOf(",");
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(new Error("Datei konnte nicht gelesen werden."));
    reader.readAsDataURL(file);
  });
}

export const UploadView: React.FC<UploadViewProps> = ({ onUploaded }) => {
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const [parsedBundle, setParsedBundle] = useState<SessionBundle | null>(null);
  const [jsonFileName, setJsonFileName] = useState<string | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadJsonFile = async (file: File) => {
    setError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SessionBundle;
      if (!parsed || !Array.isArray(parsed.events)) {
        throw new Error("Ungültige session.json: Das 'events' Array fehlt.");
      }
      setParsedBundle(parsed);
      setJsonFileName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "JSON-Datei konnte nicht gelesen werden.");
    }
  };

  const handleDrop = async (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
    const files = Array.from(event.dataTransfer.files);
    for (const file of files) {
      if (file.name.endsWith(".json") || file.type === "application/json") {
        await loadJsonFile(file);
      } else if (file.type.startsWith("audio/") || file.name.endsWith(".webm")) {
        setAudioFile(file);
      }
    }
  };

  const handleSubmit = async () => {
    if (!parsedBundle) return;
    setError(null);
    setIsUploading(true);
    try {
      const payload: SessionBundle = { ...parsedBundle };
      if (audioFile) {
        payload.audioBase64 = await fileToBase64(audioFile);
        payload.audioMimeType = audioFile.type || "audio/webm";
      }
      const res = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { session: SessionBundle };
      onUploaded(data.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import fehlgeschlagen.");
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-6 py-8 space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Session importieren</h1>
          <p className="text-sm text-slate-600 mt-1">
            Lade eine lokal exportierte <code className="font-mono">session.json</code> aus der Chrome Extension hoch (optional zusammen mit einer separaten <code className="font-mono">.webm</code>/<code className="font-mono">.mp3</code>-Audiodatei).
          </p>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
            isDragging
              ? "border-indigo-500 bg-indigo-50/60"
              : "border-slate-300 bg-slate-50/60"
          }`}
        >
          <Upload className="w-8 h-8 text-slate-400 mx-auto mb-3" aria-hidden="true" />
          <div className="text-sm font-semibold text-slate-900">
            session.json hier ablegen
          </div>
          <p className="text-xs text-slate-500 mt-1 mb-4">
            oder über die Schaltflächen direkt auswählen
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => jsonInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700"
            >
              <FileJson className="w-4 h-4" aria-hidden="true" />
              <span>session.json wählen</span>
            </button>

            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              <FileAudio className="w-4 h-4" aria-hidden="true" />
              <span>Optional: Audio (.webm) anhängen</span>
            </button>
          </div>

          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void loadJsonFile(f);
            }}
          />
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*,.webm"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setAudioFile(f);
            }}
          />
        </div>

        {(parsedBundle || audioFile) && (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 text-xs text-slate-700">
              {parsedBundle && (
                <div>
                  <span className="font-semibold text-slate-900">{jsonFileName}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="font-mono tabular-nums">{parsedBundle.events.length} Events</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span>{parsedBundle.audioBase64 ? "Audio eingebettet" : "Ohne eingebettetes Audio"}</span>
                </div>
              )}
              {audioFile && (
                <div className="text-slate-600">
                  Zusätzliches Audio: <span className="font-mono">{audioFile.name}</span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleSubmit}
              disabled={!parsedBundle || isUploading}
              className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50"
            >
              {isUploading ? "Import läuft..." : "In Test-Studio öffnen"}
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
            {error}
          </div>
        )}
      </div>
    </div>
  );
};
