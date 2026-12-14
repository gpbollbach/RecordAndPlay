import type React from "react";
import { useState } from "react";
import { Check, Copy, Download, Save } from "lucide-react";
import type { TestFramework } from "../shared/types.ts";

interface CodeGeneratorPanelProps {
  framework: TestFramework;
  onChangeFramework: (fw: TestFramework) => void;
  testName: string;
  onChangeTestName: (name: string) => void;
  filename: string;
  code: string;
  onSaveToServer: () => void;
  isSaving: boolean;
  savedPathBanner: string | null;
}

export const CodeGeneratorPanel: React.FC<CodeGeneratorPanelProps> = ({
  framework,
  onChangeFramework,
  testName,
  onChangeTestName,
  filename,
  code,
  onSaveToServer,
  isSaving,
  savedPathBanner,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleDownload = () => {
    const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const lines = code.split("\n");

  return (
    <section className="bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Generierter Testcode</h2>
          <p className="text-xs text-slate-500 font-mono">{filename}</p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: "playwright-ts", label: "Playwright (TS)" },
              { id: "playwright-py", label: "Playwright (Python)" },
              { id: "selenium-py", label: "Selenium (Python)" },
            ] as { id: TestFramework; label: string }[]
          ).map((fw) => (
            <button
              key={fw.id}
              type="button"
              onClick={() => onChangeFramework(fw.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                framework === fw.id
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {fw.label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[200px]">
          <label htmlFor="test-name-input" className="text-xs font-medium text-slate-600 whitespace-nowrap">
            Testname:
          </label>
          <input
            id="test-name-input"
            type="text"
            value={testName}
            onChange={(e) => onChangeTestName(e.target.value)}
            placeholder="walkthrough_test"
            className="flex-1 max-w-xs px-2.5 py-1 text-xs font-mono bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-2 focus:outline-indigo-600"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onSaveToServer}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isSaving ? "Speichert..." : "Auf Server sichern"}</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                <span>Kopiert</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kopieren</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 rounded-md hover:bg-indigo-700 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Datei laden</span>
          </button>
        </div>
      </div>

      {savedPathBanner && (
        <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-800">
          Gespeichert unter <code className="font-mono font-medium">{savedPathBanner}</code>
        </div>
      )}

      <div className="bg-slate-950 text-slate-100 overflow-auto max-h-[380px] text-xs font-mono leading-relaxed p-4">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => (
              <tr key={idx}>
                <td className="select-none pr-4 text-right text-slate-500 tabular-nums align-top w-8">
                  {idx + 1}
                </td>
                <td className="whitespace-pre text-slate-100">{line || " "}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
