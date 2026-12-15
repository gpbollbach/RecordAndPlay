import type React from "react";
import { Upload } from "lucide-react";

export type StudioView = "workbench" | "extension" | "ipad" | "upload";

interface TopBarProps {
  activeView: StudioView;
  onChangeView: (view: StudioView) => void;
  onTriggerQuickUpload: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onChangeView,
  onTriggerQuickUpload,
}) => {
  const navItems: { id: StudioView; label: string }[] = [
    { id: "workbench", label: "Test-Studio" },
    { id: "extension", label: "Chrome Extension" },
    { id: "ipad", label: "iPadOS Safari" },
    { id: "upload", label: "Session importieren" },
  ];

  return (
    <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 shrink-0">
      <button
        type="button"
        onClick={() => onChangeView("workbench")}
        className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        VoiceTest Studio
      </button>

      <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Hauptnavigation">
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeView(item.id)}
              className={`py-4 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                isActive
                  ? "border-indigo-600 text-slate-900"
                  : "border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="shrink-0">
        <button
          type="button"
          onClick={onTriggerQuickUpload}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>session.json laden</span>
        </button>
      </div>
    </header>
  );
};
