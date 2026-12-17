export function formatMs(ms) {
  const safe = Math.max(0, Math.round(ms || 0));
  const totalSec = Math.floor(safe / 1000);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  const remMs = String(safe % 1000).padStart(3, "0");
  return `${mins}:${secs}.${remMs}`;
}

function escapeSingleQuote(val) {
  return String(val || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function escapeDoubleQuote(val) {
  return String(val || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function sanitizeIdentifier(raw) {
  const cleaned = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "recorded_walkthrough";
}

function isLikelyDynamicId(id) {
  return /\d{4,}|^[0-9a-f]{8}-[0-9a-f]{4}/i.test(id);
}

function getPlaywrightTsLocator(meta = {}) {
  if (meta.dataTestId) {
    return `page.getByTestId('${escapeSingleQuote(meta.dataTestId)}')`;
  }
  if (meta.ariaLabel) {
    return `page.getByLabel('${escapeSingleQuote(meta.ariaLabel)}')`;
  }
  if (
    (meta.tagName === "button" || meta.role === "button") &&
    meta.innerText &&
    meta.innerText.length <= 60
  ) {
    return `page.getByRole('button', { name: '${escapeSingleQuote(meta.innerText)}' })`;
  }
  if (meta.tagName === "a" && meta.innerText && meta.innerText.length <= 60) {
    return `page.getByRole('link', { name: '${escapeSingleQuote(meta.innerText)}' })`;
  }
  if (meta.placeholder) {
    return `page.getByPlaceholder('${escapeSingleQuote(meta.placeholder)}')`;
  }
  if (meta.id && !isLikelyDynamicId(meta.id)) {
    return `page.locator('#${escapeSingleQuote(meta.id)}')`;
  }
  if (meta.name) {
    return `page.locator('${meta.tagName}[name="${escapeDoubleQuote(meta.name)}"]')`;
  }
  if (meta.innerText && meta.innerText.length <= 50) {
    return `page.getByText('${escapeSingleQuote(meta.innerText)}').first()`;
  }
  return `page.locator('${escapeSingleQuote(meta.cssSelector || meta.tagName || "body")}')`;
}

function isUsernameFieldMeta(meta = {}) {
  if (meta.inputType === "password") return false;
  if (meta.inputType === "email") return true;
  const hay = [meta.id, meta.name, meta.dataTestId, meta.ariaLabel, meta.placeholder]
    .filter(Boolean)
    .join(" ");
  return /(user|username|benutzer|login|e-?mail|account)/i.test(hay);
}

function getJsErrorKindLabel(kind) {
  if (kind === "unhandled-rejection") return "Promise Rejection";
  if (kind === "console-error") return "console.error";
  return "Laufzeitfehler";
}

function formatJsErrorLocation(errMeta = {}) {
  const src = errMeta.source ? String(errMeta.source).trim() : "";
  const hasLine = typeof errMeta.lineno === "number";
  const hasCol = typeof errMeta.colno === "number";
  if (src && hasLine) {
    return hasCol ? `${src}:${errMeta.lineno}:${errMeta.colno}` : `${src}:${errMeta.lineno}`;
  }
  if (src) return src;
  if (hasLine) {
    return hasCol ? `Zeile ${errMeta.lineno}:${errMeta.colno}` : `Zeile ${errMeta.lineno}`;
  }
  return "";
}

export function generateTestCode(session, customTestName = "", options = {}) {
  const slug = sanitizeIdentifier(customTestName || session.sessionId || "walkthrough");
  const events = session.events || [];
  const startUrl = session.startUrl || events[0]?.url || "https://example.com";
  const parameterizeUsername = Boolean(options?.parameterizeUsername);

  const lines = [
    `import { test, expect } from '@playwright/test';`,
    ``,
    `test('${escapeSingleQuote(customTestName || `Walkthrough ${session.sessionId || "recording"}`)}', async ({ page }) => {`,
    `  await page.goto('${escapeSingleQuote(startUrl)}');`,
  ];

  let lastUrl = startUrl;

  for (const evt of events) {
    if (evt.eventType === "js-error") {
      const err = evt.errorMeta || {};
      const kindLabel = getJsErrorKindLabel(err.kind);
      const loc = formatJsErrorLocation(err);
      const singleLineMsg = String(err.message || evt.elementMeta?.innerText || "Unbekannter JS-Fehler")
        .replace(/\s+/g, " ")
        .trim();
      lines.push(``);
      lines.push(`  // [${formatMs(evt.timestampMs)}] JS-FEHLER (${kindLabel}): ${singleLineMsg}`);
      if (loc) {
        lines.push(`  // Quelle: ${loc}`);
      }
      if (evt.spokenNote?.trim()) {
        lines.push(`  // Notiz: ${evt.spokenNote.trim()}`);
      }
      if (evt.expectedAssertion?.trim()) {
        lines.push(
          `  await expect(page.getByText('${escapeSingleQuote(evt.expectedAssertion.trim())}')).toBeVisible();`
        );
      }
      continue;
    }

    const meta = evt.elementMeta || {};
    lines.push(``);
    lines.push(
      `  // [${formatMs(evt.timestampMs)}] ${String(evt.eventType || "event").toUpperCase()} (${meta.tagName || "element"})`
    );
    if (evt.spokenNote?.trim()) {
      lines.push(`  // Notiz: ${evt.spokenNote.trim()}`);
    }

    if (evt.url && evt.url !== lastUrl) {
      lines.push(`  await expect(page).toHaveURL('${escapeSingleQuote(evt.url)}');`);
      lastUrl = evt.url;
    }

    const locator = getPlaywrightTsLocator(meta);
    const effectiveVal =
      evt.replayValueOverride != null && String(evt.replayValueOverride).trim() !== ""
        ? String(evt.replayValueOverride)
        : evt.value ?? "";

    if (evt.eventType === "click") {
      lines.push(`  await ${locator}.click();`);
    } else if (evt.eventType === "change" || evt.eventType === "input") {
      if (meta.tagName === "select") {
        const selectVal = effectiveVal.split(" (")[0];
        lines.push(`  await ${locator}.selectOption('${escapeSingleQuote(selectVal)}');`);
      } else if (meta.inputType === "checkbox" || meta.inputType === "radio") {
        lines.push(
          effectiveVal !== "unchecked" ? `  await ${locator}.check();` : `  await ${locator}.uncheck();`
        );
      } else if (evt.value === "***MASKED***") {
        lines.push(
          `  await ${locator}.fill(process.env.TEST_PASSWORD ?? 'CHANGE_ME'); // Passwort maskiert`
        );
      } else if (parameterizeUsername && isUsernameFieldMeta(meta)) {
        lines.push(
          `  await ${locator}.fill(process.env.TEST_USERNAME ?? '${escapeSingleQuote(effectiveVal)}'); // Benutzerkonto parametrisiert`
        );
      } else {
        lines.push(`  await ${locator}.fill('${escapeSingleQuote(effectiveVal)}');`);
      }
    } else if (evt.eventType === "submit") {
      lines.push(`  await ${locator}.evaluate((form) => (form as HTMLFormElement).requestSubmit());`);
    }

    if (evt.expectedAssertion?.trim()) {
      lines.push(
        `  await expect(page.getByText('${escapeSingleQuote(evt.expectedAssertion.trim())}')).toBeVisible();`
      );
    }
  }

  lines.push(`});`);
  return {
    framework: "playwright-ts",
    filename: `test_${slug}.spec.ts`,
    code: lines.join("\n"),
  };
}

export function generateBugReportMarkdown(session, replayState = null) {
  const events = session?.events || [];
  const results = replayState?.stepResults || {};

  const lines = [
    `# Bug-Repro / Walkthrough: ${session?.sessionId || "recording"}`,
    ``,
    `- **Start-URL**: ${session?.startUrl || events[0]?.url || "—"}`,
    ...(session?.captureSource === "watch-auto"
      ? [
          `- **Erfassungsmodus**: Auto-Watchlist${session?.matchedRule ? ` (\`${session.matchedRule}\`)` : ""}`,
        ]
      : session?.captureSource === "watch-buffer"
      ? [
          `- **Erfassungsmodus**: Watch-Ringpuffer${session?.matchedRule ? ` (\`${session.matchedRule}\`)` : ""}`,
        ]
      : []),
    `- **Aufgenommen am**: ${session?.recordedAt ? new Date(session.recordedAt).toLocaleString("de-DE") : "—"}`,
    `- **Dauer**: ${formatMs(session?.durationMs || 0)}`,
    `- **Replay-Status**: ${replayState?.status && replayState.status !== "idle" ? replayState.status : "Noch nicht abgespielt"}`,
    ``,
    `## Schritte zur Reproduktion`,
    ``,
  ];

  events.forEach((evt, idx) => {
    if (evt.eventType === "js-error") {
      const err = evt.errorMeta || {};
      const kindLabel = getJsErrorKindLabel(err.kind);
      const loc = formatJsErrorLocation(err);
      lines.push(
        `${idx + 1}. **[${formatMs(evt.timestampMs)}] JS-FEHLER (${kindLabel})**: \`${err.message || evt.elementMeta?.innerText || "Unbekannter Fehler"}\``
      );
      if (loc) {
        lines.push(`   - Quelle: \`${loc}\``);
      }
      if (evt.url) {
        lines.push(`   - URL: ${evt.url}`);
      }
      if (evt.domSnapshot && typeof evt.domSnapshot.html === "string") {
        const kb = Math.max(1, Math.round(evt.domSnapshot.html.length / 1024));
        lines.push(
          `   - DOM-Snapshot: ${evt.domSnapshot.nodeCount || "?"} Elemente (${kb} KB)${evt.domSnapshot.truncated ? " (gekürzt bei 1,5 MB)" : ""}`
        );
      }
    } else {
      const meta = evt.elementMeta || {};
      const label =
        meta.dataTestId || meta.ariaLabel || meta.innerText || meta.id || meta.cssSelector || meta.tagName;

      let valueStr = "";
      if (evt.value === "***MASKED***") {
        valueStr = " (Passwort maskiert)";
      } else if (evt.value != null && evt.value !== "") {
        valueStr = ` -> Wert: \`${evt.value}\``;
      }

      lines.push(
        `${idx + 1}. **[${formatMs(evt.timestampMs)}] ${String(evt.eventType || "").toUpperCase()}** auf \`${label}\` (\`${meta.cssSelector || meta.tagName}\`)${valueStr}`
      );
    }

    const stepRes = results[evt.eventId];
    if (evt.spokenNote?.trim()) {
      lines.push(`   - Notiz: ${evt.spokenNote.trim()}`);
    }
    if (evt.expectedAssertion?.trim()) {
      lines.push(`   - Erwartet: "${evt.expectedAssertion.trim()}"`);
    }
    const validAnnots = Array.isArray(evt.annotations)
      ? evt.annotations.filter(
          (a) => a && Number.isFinite(Number(a.wPct)) && Number.isFinite(Number(a.hPct))
        )
      : [];
    if (validAnnots.length > 0) {
      const labeled = validAnnots.filter((a) => a.label && String(a.label).trim());
      if (labeled.length > 0) {
        labeled.forEach((ann) => {
          const targetText = ann.target === "post" ? "Nachher" : "Vorher";
          lines.push(`   - Markierung (${targetText}): "${String(ann.label).trim()}"`);
        });
      } else {
        lines.push(
          `   - Markierungen im Screenshot: ${validAnnots.length} ${validAnnots.length === 1 ? "Kasten" : "Kästen"}`
        );
      }
    }
    if (stepRes && stepRes.status !== "pending") {
      const statusText =
        stepRes.status === "passed"
          ? `Bestanden (${stepRes.durationMs} ms)`
          : stepRes.status === "failed"
          ? `Fehlgeschlagen: ${stepRes.error || "Unbekannter Fehler"}`
          : stepRes.status;
      lines.push(`   - Replay-Ergebnis: ${statusText}`);
    }
  });

  const jsErrors = events.filter((e) => e.eventType === "js-error");
  if (jsErrors.length > 0) {
    lines.push(``);
    lines.push(`## Aufgezeichnete JavaScript-Fehler (${jsErrors.length})`);
    lines.push(``);
    jsErrors.forEach((evt) => {
      const err = evt.errorMeta || {};
      const kindLabel = getJsErrorKindLabel(err.kind);
      const loc = formatJsErrorLocation(err);
      lines.push(
        `- **[${formatMs(evt.timestampMs)}] ${kindLabel}**: \`${err.message || evt.elementMeta?.innerText || "Unbekannter Fehler"}\`${loc ? ` (\`${loc}\`)` : ""}`
      );
      if (err.stack) {
        lines.push("  ```text");
        lines.push(`  ${String(err.stack).replace(/\n/g, "\n  ")}`);
        lines.push("  ```");
      }
    });
  }

  return lines.join("\n");
}

function escapeHtmlAttr(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function generateStandaloneReviewHtml(session, options = {}) {
  const customTestName = options?.customTestName || session?.sessionId || "walkthrough";
  const parameterizeUsername = Boolean(options?.parameterizeUsername);
  const replayState = options?.replayState || null;

  const generated = generateTestCode(session || {}, customTestName, {
    parameterizeUsername,
  });
  const bugReportMarkdown = generateBugReportMarkdown(session || {}, replayState);

  const safeSession = {
    sessionId: session?.sessionId || "recording",
    recordedAt: session?.recordedAt || null,
    startUrl: session?.startUrl || "",
    durationMs: Number(session?.durationMs || 0),
    captureSource: session?.captureSource || "manual",
    matchedRule: session?.matchedRule || null,
    audioMimeType: session?.audioMimeType || "audio/webm",
    audioBase64: session?.audioBase64 || "",
    events: Array.isArray(session?.events) ? session.events : [],
  };

  const safeReplay =
    replayState && replayState.status && replayState.status !== "idle"
      ? {
          status: replayState.status,
          totalSteps: replayState.totalSteps || safeSession.events.length,
          currentIndex: replayState.currentIndex ?? 0,
          error: replayState.error || null,
          stepResults: replayState.stepResults || {},
        }
      : null;

  const payload = {
    session: safeSession,
    replayState: safeReplay,
    generatedTest: {
      filename: generated.filename,
      code: generated.code,
    },
    bugReport: {
      filename: `bug-report-${safeSession.sessionId || "recording"}.md`,
      markdown: bugReportMarkdown,
    },
  };

  const safeJson = JSON.stringify(payload)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");

  const titleText = escapeHtmlAttr(`RecordAndPlay Entwickler-Review — ${safeSession.sessionId}`);

  return `<!doctype html>
<html lang="de">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="voicetest-review" content="standalone-v1" />
    <title>${titleText}</title>
    <style>
      :root {
        color-scheme: light;
        --bg: #f8fafc;
        --surface: #ffffff;
        --border: #e2e8f0;
        --text: #0f172a;
        --muted: #64748b;
        --accent: #4f46e5;
        --accent-hover: #4338ca;
        --ok: #16a34a;
        --warn: #d97706;
        --err: #dc2626;
      }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      body {
        margin: 0;
        background: var(--bg);
        color: var(--text);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        min-height: 100vh;
        display: flex;
        flex-direction: column;
      }
      .mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-variant-numeric: tabular-nums;
      }
      header.topbar {
        min-height: 56px;
        background: var(--surface);
        border-bottom: 1px solid var(--border);
        padding: 10px 24px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
      }
      .brand {
        font-size: 16px;
        font-weight: 700;
        letter-spacing: -0.01em;
        white-space: nowrap;
      }
      .top-meta {
        font-size: 12px;
        color: var(--muted);
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .top-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 7px 13px;
        border-radius: 8px;
        border: 1px solid transparent;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
        font-family: inherit;
      }
      button:disabled { opacity: 0.45; cursor: not-allowed; }
      .btn-primary { background: var(--accent); color: #ffffff; }
      .btn-primary:hover:not(:disabled) { background: var(--accent-hover); }
      .btn-secondary { background: var(--surface); color: var(--text); border-color: #cbd5e1; }
      .btn-secondary:hover:not(:disabled) { background: #f1f5f9; }
      .btn-warn { background: var(--warn); color: #ffffff; }
      .btn-warn:hover:not(:disabled) { background: #b45309; }
      .btn-danger { background: #ffffff; color: var(--err); border-color: #fecaca; }
      .btn-danger:hover:not(:disabled) { background: #fef2f2; }
      main.workspace {
        flex: 1;
        max-width: 1380px;
        width: 100%;
        margin: 0 auto;
        padding: 20px 24px;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .replay-bar {
        padding: 12px 16px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
      }
      .replay-controls {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }
      .inline-field {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: #334155;
        font-weight: 600;
      }
      select,
      input[type="text"],
      input[type="password"] {
        padding: 7px 10px;
        border: 1px solid #cbd5e1;
        border-radius: 7px;
        font-size: 12px;
        color: var(--text);
        background: #ffffff;
        font-family: inherit;
      }
      input[type="text"],
      input[type="password"] {
        width: 100%;
      }
      select:focus,
      input[type="text"]:focus,
      input[type="password"]:focus {
        outline: 2px solid var(--accent);
        outline-offset: 1px;
      }
      .replay-status-bar {
        padding: 9px 16px;
        border-top: 1px solid var(--border);
        font-size: 12px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .replay-status-bar.running { background: #eef2ff; color: #3730a3; }
      .replay-status-bar.paused { background: #fffbeb; color: #92400e; }
      .replay-status-bar.passed { background: #f0fdf4; color: #166534; }
      .replay-status-bar.failed { background: #fef2f2; color: #991b1b; }
      .replay-status-bar.aborted { background: #f8fafc; color: #475569; }
      .bridge-hint {
        padding: 8px 16px;
        border-top: 1px solid var(--border);
        background: #f8fafc;
        font-size: 12px;
        color: #475569;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .bridge-hint.connected {
        background: #f0fdf4;
        color: #166534;
      }
      .bridge-hint.warn {
        background: #fffbeb;
        color: #92400e;
      }
      details.override-drawer {
        border-top: 1px solid var(--border);
        background: #f8fafc;
      }
      details.override-drawer > summary {
        padding: 10px 16px;
        font-size: 12px;
        font-weight: 600;
        color: #334155;
        cursor: pointer;
        user-select: none;
      }
      .override-grid {
        padding: 4px 16px 14px;
        display: grid;
        grid-template-columns: repeat(3, minmax(180px, 1fr));
        gap: 12px;
        align-items: end;
      }
      @media (max-width: 900px) {
        .override-grid { grid-template-columns: 1fr; }
      }
      .field-label {
        display: block;
        font-size: 11px;
        font-weight: 600;
        color: #334155;
        margin-bottom: 4px;
      }
      .checkbox-row {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        font-size: 12px;
        color: #334155;
        cursor: pointer;
        user-select: none;
      }
      .checkbox-row input[type="checkbox"] {
        accent-color: var(--accent);
        width: 14px;
        height: 14px;
      }
      .replay-banner {
        padding: 10px 16px;
        border-radius: 10px;
        border: 1px solid var(--border);
        font-size: 12px;
        font-weight: 600;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .replay-banner.passed { background: #f0fdf4; border-color: #bbf7d0; color: #166534; }
      .replay-banner.failed { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
      .replay-banner.other { background: #ffffff; color: #334155; }
      .grid {
        display: grid;
        grid-template-columns: 430px 1fr;
        gap: 20px;
        align-items: start;
      }
      @media (max-width: 1024px) {
        .grid { grid-template-columns: 1fr; }
      }
      .card {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 12px;
        overflow: hidden;
      }
      .card-header {
        padding: 12px 16px;
        border-bottom: 1px solid var(--border);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .card-title { font-size: 14px; font-weight: 700; margin: 0; }
      .card-sub { font-size: 12px; color: var(--muted); margin: 2px 0 0; }
      .segmented {
        display: inline-flex;
        gap: 3px;
        padding: 3px;
        background: #f1f5f9;
        border-radius: 8px;
      }
      .segmented button {
        padding: 5px 10px;
        border-radius: 6px;
        background: transparent;
        color: #475569;
        border: none;
        font-size: 11px;
      }
      .segmented button.active {
        background: #ffffff;
        color: var(--text);
        box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
      }
      .timeline-list { max-height: 640px; overflow-y: auto; }
      .event-row {
        width: 100%;
        text-align: left;
        background: transparent;
        border: none;
        border-bottom: 1px solid #f1f5f9;
        border-radius: 0;
        padding: 12px 16px;
        display: block;
        white-space: normal;
      }
      .event-row:hover { background: #f8fafc; }
      .event-row.is-error { box-shadow: inset 3px 0 0 #dc2626; background: #fffafa; }
      .event-row.is-error:hover { background: #fef2f2; }
      .event-row.selected { background: #eef2ff; }
      .event-row.is-error.selected { background: #fee2e2; }
      .event-row.playing { background: #fffbeb; }
      .event-meta-line {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 11px;
        color: var(--muted);
        margin-bottom: 4px;
      }
      .event-label { font-size: 13px; font-weight: 600; color: var(--text); word-break: break-word; }
      .event-value { margin-top: 3px; font-size: 11px; color: #475569; word-break: break-word; }
      .replay-step-line { margin-top: 5px; font-size: 11px; font-weight: 600; }
      .replay-step-line.passed { color: var(--ok); }
      .replay-step-line.failed { color: var(--err); }
      .replay-step-line.paused { color: var(--warn); }
      .replay-step-line.running { color: var(--accent); }
      .replay-step-line.pending { color: var(--muted); font-weight: 500; }
      .right-stack { display: flex; flex-direction: column; gap: 20px; }
      .audio-bar {
        padding: 12px 16px;
        background: #f8fafc;
        border-bottom: 1px solid var(--border);
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      audio { width: 100%; height: 36px; }
      .inspector-body { padding: 16px; display: flex; flex-direction: column; gap: 14px; }
      .screenshot-frame {
        border: 1px solid var(--border);
        border-radius: 8px;
        background: #f1f5f9;
        overflow: hidden;
        text-align: center;
        position: relative;
      }
      .screenshot-switch-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 8px 12px;
        background: #ffffff;
        border-bottom: 1px solid var(--border);
        flex-wrap: wrap;
      }
      .screenshot-mode-label {
        font-size: 11px;
        font-weight: 600;
        color: #475569;
      }
      .annot-stage-wrap {
        padding: 10px;
        display: flex;
        justify-content: center;
        align-items: center;
        background: #f1f5f9;
      }
      .annot-stage {
        position: relative;
        display: inline-block;
        max-width: 100%;
        line-height: 0;
        user-select: none;
      }
      .annot-stage img {
        max-width: 100%;
        max-height: 360px;
        width: auto;
        height: auto;
        display: block;
        cursor: zoom-in;
      }
      .annot-layer {
        position: absolute;
        inset: 0;
        pointer-events: none;
      }
      .annot-box {
        position: absolute;
        border: 2.5px solid #dc2626;
        border-radius: 3px;
        background: rgba(255, 255, 255, 0.04);
        box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.72), inset 0 0 0 1px rgba(255, 255, 255, 0.4);
        pointer-events: none;
      }
      .annot-tag {
        position: absolute;
        left: -1px;
        top: -1px;
        transform: translateY(-100%);
        color: #ffffff;
        font-size: 10px;
        font-weight: 700;
        line-height: 1.25;
        padding: 2px 6px;
        border-radius: 3px 3px 3px 0;
        white-space: nowrap;
        max-width: 240px;
        overflow: hidden;
        text-overflow: ellipsis;
        box-shadow: 0 1px 2px rgba(15, 23, 42, 0.25);
      }
      .annot-tag.inside-top {
        transform: none;
        border-radius: 0 0 3px 0;
      }
      .screenshot-empty { padding: 40px 16px; font-size: 12px; color: var(--muted); }
      .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      @media (max-width: 720px) { .meta-grid { grid-template-columns: 1fr; } }
      .meta-box {
        background: #f8fafc;
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 10px 12px;
        font-size: 12px;
      }
      .meta-box.is-error-box {
        grid-column: 1 / -1;
        background: #fef2f2;
        border-color: #fecaca;
      }
      .meta-box div { margin-top: 4px; word-break: break-all; }
      .dom-snapshot-box {
        grid-column: 1 / -1;
        background: #f8fafc;
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 10px 12px;
        font-size: 12px;
      }
      .dom-snapshot-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
      }
      .dom-snapshot-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .dom-snapshot-pre {
        margin: 8px 0 0;
        padding: 8px 10px;
        background: #0f172a;
        color: #e2e8f0;
        border-radius: 6px;
        font-size: 11px;
        line-height: 1.45;
        max-height: 220px;
        overflow: auto;
        white-space: pre-wrap;
        word-break: break-all;
      }
      .code-view {
        background: #0f172a;
        color: #f8fafc;
        padding: 14px 16px;
        margin: 0;
        overflow: auto;
        max-height: 360px;
        font-size: 12px;
        line-height: 1.55;
      }
      .status-banner {
        padding: 8px 16px;
        font-size: 12px;
        background: #f0fdf4;
        color: #166534;
        border-bottom: 1px solid #bbf7d0;
      }
      .lightbox {
        position: fixed;
        inset: 0;
        z-index: 9999;
        background: rgba(15, 23, 42, 0.9);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 20px;
        gap: 14px;
      }
      .lightbox-bar {
        width: 100%;
        max-width: 1240px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        color: #f8fafc;
        font-size: 13px;
        flex-wrap: wrap;
      }
      .lightbox-stage {
        position: relative;
        display: inline-block;
        line-height: 0;
        max-width: 94vw;
        max-height: 82vh;
      }
      .lightbox img {
        display: block;
        max-width: 94vw;
        max-height: 82vh;
        width: auto;
        height: auto;
        border-radius: 8px;
        background: #ffffff;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
      }
    </style>
  </head>
  <body>
    <header class="topbar">
      <div class="brand">RecordAndPlay Entwickler-Review</div>
      <div id="sessionMetaLine" class="top-meta"></div>
      <div class="top-actions">
        <button id="topCodeDownloadBtn" class="btn-primary" type="button">Playwright (.spec.ts) laden</button>
      </div>
    </header>

    <main class="workspace">
      <section class="card" aria-label="Live-Replay im Browser">
        <div class="replay-bar">
          <div>
            <h2 class="card-title">Live-Replay im Browser</h2>
            <p id="replayStartUrlLabel" class="card-sub mono">Start-URL: —</p>
          </div>
          <div class="replay-controls">
            <label class="inline-field" for="replaySpeedSelect">
              Tempo
              <select id="replaySpeedSelect">
                <option value="400">Schnell (400 ms)</option>
                <option value="900" selected>Normal (900 ms)</option>
                <option value="2000">Langsam (2000 ms)</option>
              </select>
            </label>
            <label class="inline-field" for="replayTimeoutSelect">
              Auto-Wait
              <select id="replayTimeoutSelect">
                <option value="5000" selected>5 s</option>
                <option value="10000">10 s</option>
              </select>
            </label>
            <button id="startReplayBtn" class="btn-primary" type="button">Im Browser abspielen</button>
            <button id="focusReplayTabBtn" class="btn-secondary" type="button" hidden>Zum Ziel-Tab wechseln</button>
            <button id="resumeReplayBtn" class="btn-warn" type="button" hidden>Weiter abspielen</button>
            <button id="abortReplayBtn" class="btn-danger" type="button" hidden>Abbrechen</button>
          </div>
        </div>
        <div id="bridgeStatusBar" class="bridge-hint">
          <span id="bridgeStatusText">Prüfe Verbindung zur RecordAndPlay-Chrome-Extension...</span>
          <button id="recheckBridgeBtn" class="btn-secondary" type="button" hidden>Erneut prüfen</button>
        </div>
        <div id="replayStatusBar" class="replay-status-bar" hidden>
          <span id="replayStatusText"></span>
          <span id="replayStepCounter" class="mono"></span>
        </div>
        <details class="override-drawer">
          <summary>Optional: Anderes Benutzerkonto / Werte überschreiben</summary>
          <div class="override-grid">
            <div>
              <label class="field-label" for="overrideUsernameInput">Benutzername / E-Mail überschreiben (optional)</label>
              <input id="overrideUsernameInput" type="text" autocomplete="off" placeholder="Leer lassen = aufgezeichneten Wert verwenden" />
            </div>
            <div>
              <label class="field-label" for="overridePasswordModeSelect">Passwort-Verhalten</label>
              <select id="overridePasswordModeSelect" style="width: 100%; padding: 8px 10px;">
                <option value="pause" selected>Beim Passwort pausieren (manuell eingeben)</option>
                <option value="temporary">Temporäres Passwort für diesen Lauf verwenden</option>
              </select>
            </div>
            <div id="tempPasswordContainer" hidden>
              <label class="field-label" for="overrideTempPasswordInput">Temporäres Passwort (nur im RAM)</label>
              <input id="overrideTempPasswordInput" type="password" autocomplete="off" placeholder="Wird nach dem Lauf gelöscht" />
            </div>
            <div>
              <label class="checkbox-row">
                <input id="pauseOnUsernameCheckbox" type="checkbox" />
                <span>Auch bei Benutzername-Feld pausieren</span>
              </label>
            </div>
          </div>
        </details>
      </section>

      <div id="replayBanner" class="replay-banner" hidden>
        <span id="replayBannerText"></span>
        <span id="replayBannerMeta" class="mono"></span>
      </div>

      <div class="grid">
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Aufgezeichnete Schritte</h2>
              <p class="card-sub">Klick oder Pfeiltasten (↑ / ↓) wechseln Schritt</p>
            </div>
            <div class="segmented" id="eventFilterGroup">
              <button type="button" data-filter="all" class="active">Alle</button>
              <button type="button" data-filter="click">Klicks</button>
              <button type="button" data-filter="input">Eingaben</button>
              <button type="button" data-filter="assertion">Assertions</button>
              <button type="button" data-filter="error">Fehler</button>
            </div>
          </div>
          <div id="timelineList" class="timeline-list"></div>
        </section>

        <div class="right-stack">
          <section class="card">
            <div id="audioBar" class="audio-bar" hidden>
              <div style="font-size: 12px; font-weight: 600;">
                Audio-Wiedergabe <span class="mono" id="audioTimeLabel" style="color: #64748b; margin-left: 6px;">00:00.000 / 00:00.000</span>
              </div>
              <audio id="audioPlayer" controls></audio>
            </div>

            <div class="card-header">
              <div>
                <h2 class="card-title">Screenshot &amp; DOM-Inspektor</h2>
                <p id="stepCaption" class="card-sub mono">Schritt —</p>
              </div>
              <div style="display: flex; align-items: center; gap: 8px;">
                <button id="prevStepBtn" class="btn-secondary" type="button">Zurück</button>
                <button id="nextStepBtn" class="btn-secondary" type="button">Weiter</button>
                <button id="zoomScreenshotBtn" class="btn-secondary" type="button" hidden>Screenshot vergrößern</button>
              </div>
            </div>

            <div class="inspector-body">
              <div class="screenshot-frame" id="screenshotContainer"></div>
              <div class="meta-grid" id="selectorMetaGrid"></div>
            </div>
          </section>

          <section class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Exportierter Code &amp; Bug-Bericht</h2>
                <p id="artifactFilename" class="card-sub mono"></p>
              </div>
              <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                <div class="segmented" id="artifactTabGroup">
                  <button type="button" data-artifact="code" class="active">Playwright (TS)</button>
                  <button type="button" data-artifact="bug">Bug-Bericht (.md)</button>
                </div>
                <button id="downloadDomArtifactBtn" class="btn-secondary" type="button" hidden>DOM (.html) laden</button>
                <button id="copyArtifactBtn" class="btn-secondary" type="button">Kopieren</button>
                <button id="downloadArtifactBtn" class="btn-primary" type="button">Datei laden</button>
              </div>
            </div>
            <div id="actionBanner" class="status-banner" hidden></div>
            <pre id="artifactPreview" class="code-view mono"></pre>
          </section>
        </div>
      </div>
    </main>

    <div id="lightbox" class="lightbox" hidden role="dialog" aria-modal="true" aria-label="Screenshot-Zoom">
      <div class="lightbox-bar">
        <span id="lightboxCaption" class="mono"></span>
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <button id="lbToggleAnnotBtn" class="btn-secondary" type="button" hidden>Markierungen ausblenden</button>
          <button id="lbPrevBtn" class="btn-secondary" type="button">Vorheriger</button>
          <button id="lbNextBtn" class="btn-secondary" type="button">Nächster</button>
          <button id="lbCloseBtn" class="btn-primary" type="button">Schließen (Esc)</button>
        </div>
      </div>
      <div class="lightbox-stage">
        <img id="lightboxImg" src="" alt="Vergrößerter Screenshot" />
        <div id="lightboxAnnotLayer" class="annot-layer"></div>
      </div>
    </div>

    <script type="application/json" id="voicetest-export-data">${safeJson}</script>
    <script>
      (function () {
        var dataNode = document.getElementById("voicetest-export-data");
        var payload = JSON.parse((dataNode && dataNode.textContent) || "{}");
        var session = payload.session || { events: [] };
        var events = Array.isArray(session.events) ? session.events : [];
        var replayState = payload.replayState || null;
        var generatedTest = payload.generatedTest || { filename: "test.spec.ts", code: "" };
        var bugReport = payload.bugReport || { filename: "bug-report.md", markdown: "" };

        var initialAutoErr =
          session.captureSource === "watch-auto"
            ? events.find(function (e) { return e.eventType === "js-error"; })
            : null;
        var selectedEventId = initialAutoErr ? initialAutoErr.eventId : (events[0] ? events[0].eventId : null);
        var activePlaybackEventId = null;
        var currentFilter = "all";
        var currentArtifact = "code";
        var shotModeByEventId = {};
        var showAnnotations = true;
        var ALLOWED_ANNOT_COLORS = ["#dc2626", "#d97706", "#4f46e5", "#16a34a"];

        var sessionMetaLine = document.getElementById("sessionMetaLine");
        var topCodeDownloadBtn = document.getElementById("topCodeDownloadBtn");
        var replayStartUrlLabel = document.getElementById("replayStartUrlLabel");
        var replaySpeedSelect = document.getElementById("replaySpeedSelect");
        var replayTimeoutSelect = document.getElementById("replayTimeoutSelect");
        var startReplayBtn = document.getElementById("startReplayBtn");
        var focusReplayTabBtn = document.getElementById("focusReplayTabBtn");
        var resumeReplayBtn = document.getElementById("resumeReplayBtn");
        var abortReplayBtn = document.getElementById("abortReplayBtn");
        var bridgeStatusBar = document.getElementById("bridgeStatusBar");
        var bridgeStatusText = document.getElementById("bridgeStatusText");
        var recheckBridgeBtn = document.getElementById("recheckBridgeBtn");
        var replayStatusBar = document.getElementById("replayStatusBar");
        var replayStatusText = document.getElementById("replayStatusText");
        var replayStepCounter = document.getElementById("replayStepCounter");
        var overrideUsernameInput = document.getElementById("overrideUsernameInput");
        var overridePasswordModeSelect = document.getElementById("overridePasswordModeSelect");
        var tempPasswordContainer = document.getElementById("tempPasswordContainer");
        var overrideTempPasswordInput = document.getElementById("overrideTempPasswordInput");
        var pauseOnUsernameCheckbox = document.getElementById("pauseOnUsernameCheckbox");
        var replayBanner = document.getElementById("replayBanner");
        var replayBannerText = document.getElementById("replayBannerText");
        var replayBannerMeta = document.getElementById("replayBannerMeta");
        var eventFilterGroup = document.getElementById("eventFilterGroup");
        var timelineList = document.getElementById("timelineList");
        var audioBar = document.getElementById("audioBar");
        var audioPlayer = document.getElementById("audioPlayer");
        var audioTimeLabel = document.getElementById("audioTimeLabel");
        var stepCaption = document.getElementById("stepCaption");
        var prevStepBtn = document.getElementById("prevStepBtn");
        var nextStepBtn = document.getElementById("nextStepBtn");
        var zoomScreenshotBtn = document.getElementById("zoomScreenshotBtn");
        var screenshotContainer = document.getElementById("screenshotContainer");
        var selectorMetaGrid = document.getElementById("selectorMetaGrid");
        var artifactFilename = document.getElementById("artifactFilename");
        var artifactTabGroup = document.getElementById("artifactTabGroup");
        var downloadDomArtifactBtn = document.getElementById("downloadDomArtifactBtn");
        var copyArtifactBtn = document.getElementById("copyArtifactBtn");
        var downloadArtifactBtn = document.getElementById("downloadArtifactBtn");
        var actionBanner = document.getElementById("actionBanner");
        var artifactPreview = document.getElementById("artifactPreview");
        var lightbox = document.getElementById("lightbox");
        var lightboxCaption = document.getElementById("lightboxCaption");
        var lightboxImg = document.getElementById("lightboxImg");
        var lightboxAnnotLayer = document.getElementById("lightboxAnnotLayer");
        var lbToggleAnnotBtn = document.getElementById("lbToggleAnnotBtn");
        var lbPrevBtn = document.getElementById("lbPrevBtn");
        var lbNextBtn = document.getElementById("lbNextBtn");
        var lbCloseBtn = document.getElementById("lbCloseBtn");

        function esc(str) {
          return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
        }

        function fmtMs(ms) {
          var safe = Math.max(0, Math.round(ms || 0));
          var totalSec = Math.floor(safe / 1000);
          var mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
          var secs = String(totalSec % 60).padStart(2, "0");
          var remMs = String(safe % 1000).padStart(3, "0");
          return mins + ":" + secs + "." + remMs;
        }

        function showBanner(msg) {
          actionBanner.textContent = msg;
          actionBanner.hidden = false;
          setTimeout(function () {
            actionBanner.hidden = true;
          }, 2200);
        }

        function triggerDownload(content, mime, filename) {
          var blob = new Blob([content], { type: mime });
          var url = URL.createObjectURL(blob);
          var a = document.createElement("a");
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
        }

        function isSafeDataImage(url) {
          return typeof url === "string" && /^data:image\\/(jpeg|jpg|png|webp);base64,/i.test(url);
        }

        function sanitizeAnnotColor(c) {
          return ALLOWED_ANNOT_COLORS.indexOf(c) >= 0 ? c : "#dc2626";
        }

        function clampPct(v) {
          var n = Number(v);
          if (!isFinite(n)) return 0;
          return Math.min(100, Math.max(0, Math.round(n * 100) / 100));
        }

        function getAllValidAnnotations(evt) {
          if (!evt || !Array.isArray(evt.annotations)) return [];
          return evt.annotations.filter(function (ann) {
            return ann && isFinite(Number(ann.wPct)) && isFinite(Number(ann.hPct)) && Number(ann.wPct) > 0 && Number(ann.hPct) > 0;
          });
        }

        function getShotAnnotations(evt, mode) {
          return getAllValidAnnotations(evt).filter(function (ann) {
            var target = ann.target === "post" ? "post" : "pre";
            return target === mode;
          });
        }

        function renderAnnotBoxesHtml(annList) {
          return annList
            .map(function (ann, idx) {
              var color = sanitizeAnnotColor(ann.color);
              var x = clampPct(ann.xPct);
              var y = clampPct(ann.yPct);
              var w = clampPct(ann.wPct);
              var h = clampPct(ann.hPct);
              var trimmed = ann.label ? String(ann.label).trim() : "";
              var tagText = trimmed ? "#" + (idx + 1) + ": " + trimmed : "#" + (idx + 1);
              var tagCls = y < 7 ? "annot-tag inside-top" : "annot-tag";
              return (
                '<div class="annot-box" style="left:' + x + '%;top:' + y + '%;width:' + w + '%;height:' + h + '%;border-color:' + color + ';">' +
                  '<span class="' + tagCls + '" style="background:' + color + ';">' + esc(tagText) + '</span>' +
                '</div>'
              );
            })
            .join("");
        }

        function getJsErrKindLabel(kind) {
          if (kind === "unhandled-rejection") return "Promise Rejection";
          if (kind === "console-error") return "console.error";
          return "Laufzeitfehler";
        }

        function formatJsErrLoc(err) {
          if (!err) return "";
          var src = err.source ? String(err.source).trim() : "";
          var hasLine = typeof err.lineno === "number";
          var hasCol = typeof err.colno === "number";
          if (src && hasLine) {
            return hasCol ? src + ":" + err.lineno + ":" + err.colno : src + ":" + err.lineno;
          }
          if (src) return src;
          if (hasLine) {
            return hasCol ? "Zeile " + err.lineno + ":" + err.colno : "Zeile " + err.lineno;
          }
          return "";
        }

        function getFilteredEvents() {
          return events.filter(function (evt) {
            if (currentFilter === "click") return evt.eventType === "click";
            if (currentFilter === "input") {
              return evt.eventType === "change" || evt.eventType === "input" || evt.eventType === "submit";
            }
            if (currentFilter === "assertion") {
              return Boolean(evt.expectedAssertion && String(evt.expectedAssertion).trim());
            }
            if (currentFilter === "error") {
              return evt.eventType === "js-error";
            }
            return true;
          });
        }

        function stepResultSummary(stepRes) {
          if (!stepRes) return null;
          if (stepRes.status === "pending") {
            if (replayState && replayState.status !== "idle") {
              return { cls: "pending", text: "Ausstehend", error: null };
            }
            return null;
          }
          if (stepRes.status === "running") {
            return { cls: "running", text: "Läuft...", error: null };
          }
          if (stepRes.status === "passed") {
            var ov = stepRes.overrideUsed ? " · " + stepRes.overrideUsed : "";
            return { cls: "passed", text: "Bestanden · " + stepRes.durationMs + " ms" + ov, error: null };
          }
          if (stepRes.status === "failed") {
            return { cls: "failed", text: "Fehlgeschlagen · " + stepRes.durationMs + " ms", error: stepRes.error || "Fehler" };
          }
          if (stepRes.status === "paused") {
            return { cls: "paused", text: "Pause (manuelle Eingabe)", error: null };
          }
          return null;
        }

        function renderTimeline() {
          var errFilterBtn = eventFilterGroup.querySelector('[data-filter="error"]');
          if (errFilterBtn) {
            var errCount = events.filter(function (e) { return e.eventType === "js-error"; }).length;
            errFilterBtn.textContent = errCount > 0 ? "Fehler (" + errCount + ")" : "Fehler";
          }
          var filtered = getFilteredEvents();
          if (filtered.length === 0) {
            timelineList.innerHTML = '<div style="padding:20px;font-size:13px;color:#64748b;">Keine Events für diesen Filter.</div>';
            return;
          }
          var stepResults = (replayState && replayState.stepResults) || {};
          timelineList.innerHTML = filtered
            .map(function (evt, idx) {
              var isJsErr = evt.eventType === "js-error";
              var err = evt.errorMeta || {};
              var meta = evt.elementMeta || {};
              var label = isJsErr
                ? (err.message || meta.innerText || "JavaScript-Fehler")
                : (meta.dataTestId || meta.ariaLabel || meta.innerText || meta.id || meta.cssSelector || meta.tagName);
              var flags = [];
              if (isSafeDataImage(evt.postScreenshotDataUrl)) {
                flags.push(evt.eventType === "submit" ? "Post-Submit" : "Vor/Nach");
              }
              var annotCount = getAllValidAnnotations(evt).length;
              if (annotCount > 0) {
                flags.push(annotCount === 1 ? "Markierung" : annotCount + " Markierungen");
              }
              if (Array.isArray(evt.redactedShots) && evt.redactedShots.length > 0) {
                flags.push("Bild geschwärzt");
              }
              if (evt.value === "***MASKED***") flags.push("Maskiert");
              if (evt.domSnapshot && evt.domSnapshot.html) flags.push("DOM");
              if (evt.expectedAssertion && String(evt.expectedAssertion).trim()) flags.push("Assertion");
              if (evt.pauseBeforeInput) flags.push("Pause");
              var summary = stepResultSummary(stepResults[evt.eventId]);
              var cls = ["event-row"];
              if (isJsErr) cls.push("is-error");
              if (evt.eventId === selectedEventId) cls.push("selected");
              else if (evt.eventId === activePlaybackEventId) cls.push("playing");

              var headerMeta = isJsErr
                ? '#' + (idx + 1) + ' · ' + esc(fmtMs(evt.timestampMs)) + ' · JS-FEHLER · ' + esc(getJsErrKindLabel(err.kind))
                : '#' + (idx + 1) + ' · ' + esc(fmtMs(evt.timestampMs)) + ' · ' + esc(String(evt.eventType || "").toUpperCase()) + ' · &lt;' + esc(meta.tagName || "el") + '&gt;';
              var errLoc = isJsErr ? formatJsErrLoc(err) : "";

              return (
                '<button type="button" class="' + cls.join(" ") + '" data-event-id="' + esc(evt.eventId) + '">' +
                  '<div class="event-meta-line mono">' +
                    '<span' + (isJsErr ? ' style="color:#b91c1c;font-weight:700;"' : '') + '>' + headerMeta + '</span>' +
                    '<span>' + esc(flags.join(" · ")) + '</span>' +
                  '</div>' +
                  '<div class="event-label"' + (isJsErr ? ' style="color:#991b1b;"' : '') + '>' + esc(label) + '</div>' +
                  (errLoc
                    ? '<div class="event-value mono" style="color:#b91c1c;">Quelle: ' + esc(errLoc) + '</div>'
                    : "") +
                  (evt.value && evt.value !== "***MASKED***"
                    ? '<div class="event-value mono">Wert: ' + esc(evt.value) + '</div>'
                    : "") +
                  (evt.replayValueOverride
                    ? '<div class="event-value mono" style="color:#4338ca;">Replay-Override: ' + esc(evt.replayValueOverride) + '</div>'
                    : "") +
                  (evt.spokenNote
                    ? '<div class="event-value">„' + esc(evt.spokenNote) + '“</div>'
                    : "") +
                  (evt.expectedAssertion
                    ? '<div class="event-value" style="color:#166534;">Erwartet: „' + esc(evt.expectedAssertion) + '“</div>'
                    : "") +
                  (summary
                    ? '<div class="replay-step-line ' + summary.cls + '">' + esc(summary.text) + '</div>'
                    : "") +
                  (summary && summary.error
                    ? '<div class="event-value" style="color:#dc2626;">' + esc(summary.error) + '</div>'
                    : "") +
                '</button>'
              );
            })
            .join("");
        }

        function renderInspector() {
          var idx = events.findIndex(function (e) { return e.eventId === selectedEventId; });
          if (idx < 0 && events.length > 0) idx = 0;
          var evt = idx >= 0 ? events[idx] : null;

          prevStepBtn.disabled = idx <= 0;
          nextStepBtn.disabled = idx < 0 || idx >= events.length - 1;
          lbPrevBtn.disabled = prevStepBtn.disabled;
          lbNextBtn.disabled = nextStepBtn.disabled;

          if (!evt) {
            stepCaption.textContent = "Keine Events vorhanden";
            screenshotContainer.innerHTML = '<div class="screenshot-empty">Keine Events in dieser Aufnahme.</div>';
            selectorMetaGrid.innerHTML = "";
            zoomScreenshotBtn.hidden = true;
            return;
          }

          var isJsErr = evt.eventType === "js-error";
          var err = evt.errorMeta || {};
          var meta = evt.elementMeta || {};
          var label = isJsErr
            ? (err.message || meta.innerText || "JavaScript-Fehler")
            : (meta.dataTestId || meta.ariaLabel || meta.innerText || meta.id || meta.cssSelector || meta.tagName);
          stepCaption.textContent =
            "Schritt " +
            (idx + 1) +
            "/" +
            events.length +
            " · " +
            fmtMs(evt.timestampMs) +
            " · " +
            (isJsErr ? "JS-FEHLER" : String(evt.eventType || "").toUpperCase());

          function resolveActiveShot(targetEvt) {
            var hasPre = isSafeDataImage(targetEvt.screenshotDataUrl);
            var hasPost = isSafeDataImage(targetEvt.postScreenshotDataUrl);
            var defMode = hasPost && (targetEvt.eventType === "submit" || !hasPre) ? "post" : "pre";
            var saved = shotModeByEventId[targetEvt.eventId];
            var mode =
              saved && ((saved === "post" && hasPost) || (saved === "pre" && hasPre))
                ? saved
                : defMode;
            return {
              hasPre: hasPre,
              hasPost: hasPost,
              mode: mode,
              src: mode === "post" ? targetEvt.postScreenshotDataUrl : targetEvt.screenshotDataUrl,
              preLabel: targetEvt.eventType === "js-error"
                ? "Momentaufnahme bei Fehler"
                : targetEvt.eventType === "submit"
                ? "Vor Submit"
                : "Vor Klick",
              postLabel: targetEvt.eventType === "submit" ? "Nach Submit (Ergebnis)" : "Nach Klick (Ergebnis)",
            };
          }

          var shot = resolveActiveShot(evt);
          if (shot.hasPre || shot.hasPost) {
            var modeLabel = shot.mode === "post" ? shot.postLabel : shot.preLabel;
            var shotAnnotations = getShotAnnotations(evt, shot.mode);
            var toggleBtnHtml =
              shotAnnotations.length > 0
                ? '<button type="button" class="btn-secondary" data-toggle-annotations="1">' +
                    (showAnnotations
                      ? "Markierungen ausblenden (" + shotAnnotations.length + ")"
                      : "Markierungen einblenden (" + shotAnnotations.length + ")") +
                  "</button>"
                : "";

            var switchHtml = "";
            if ((shot.hasPre && shot.hasPost) || shot.hasPost || shotAnnotations.length > 0 || isJsErr) {
              var rightParts = "";
              if (shot.hasPre && shot.hasPost) {
                rightParts +=
                  '<div class="segmented" role="group" aria-label="Screenshot-Zeitpunkt">' +
                    '<button type="button" data-shot-mode="pre" class="' + (shot.mode === "pre" ? "active" : "") + '">' + esc(shot.preLabel) + '</button>' +
                    '<button type="button" data-shot-mode="post" class="' + (shot.mode === "post" ? "active" : "") + '">' + esc(shot.postLabel) + '</button>' +
                  '</div>';
              }
              if (toggleBtnHtml) {
                rightParts += toggleBtnHtml;
              }
              switchHtml =
                '<div class="screenshot-switch-bar">' +
                  '<span class="screenshot-mode-label">' + esc(modeLabel) + '</span>' +
                  '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' + rightParts + '</div>' +
                '</div>';
            }

            var boxesHtml = showAnnotations ? renderAnnotBoxesHtml(shotAnnotations) : "";
            screenshotContainer.innerHTML =
              switchHtml +
              '<div class="annot-stage-wrap">' +
                '<div class="annot-stage">' +
                  '<img id="activeScreenshotImg" src="' + esc(shot.src) + '" alt="Screenshot Schritt ' + (idx + 1) + '" />' +
                  '<div class="annot-layer">' + boxesHtml + '</div>' +
                '</div>' +
              '</div>';
            zoomScreenshotBtn.hidden = false;
            var imgEl = document.getElementById("activeScreenshotImg");
            if (imgEl) {
              imgEl.addEventListener("click", openLightbox);
            }
            if (!lightbox.hidden) {
              lightboxImg.src = shot.src;
              lightboxCaption.textContent = stepCaption.textContent + " (" + modeLabel + ") — " + label;
              lightboxAnnotLayer.innerHTML = boxesHtml;
              if (shotAnnotations.length > 0) {
                lbToggleAnnotBtn.hidden = false;
                lbToggleAnnotBtn.textContent = showAnnotations
                  ? "Markierungen ausblenden (" + shotAnnotations.length + ")"
                  : "Markierungen einblenden (" + shotAnnotations.length + ")";
              } else {
                lbToggleAnnotBtn.hidden = true;
              }
            }
          } else {
            screenshotContainer.innerHTML = '<div class="screenshot-empty">Kein Screenshot für diesen Schritt gespeichert.</div>';
            zoomScreenshotBtn.hidden = true;
            if (!lightbox.hidden) {
              closeLightbox();
            }
          }

          if (isJsErr) {
            var errLoc = formatJsErrLoc(err) || "—";
            selectorMetaGrid.innerHTML =
              '<div class="meta-box is-error-box">' +
                '<strong style="color:#991b1b;">JavaScript-Fehlerdetails (' + esc(getJsErrKindLabel(err.kind)) + ')</strong>' +
                '<div><span style="color:#991b1b;">Meldung:</span> <span class="mono" style="color:#7f1d1d;font-weight:600;">' + esc(err.message || meta.innerText || "—") + '</span></div>' +
                '<div><span style="color:#991b1b;">Quelle:</span> <span class="mono">' + esc(errLoc) + '</span></div>' +
                '<div><span style="color:#991b1b;">URL:</span> <span class="mono">' + esc(evt.url || "—") + '</span></div>' +
                (err.stack
                  ? '<div class="mono" style="margin-top:8px;padding:8px 10px;background:#ffffff;border:1px solid #fecaca;border-radius:6px;font-size:11px;max-height:140px;overflow:auto;white-space:pre-wrap;color:#7f1d1d;">' + esc(err.stack) + '</div>'
                  : "") +
              '</div>';
          } else {
            selectorMetaGrid.innerHTML =
              '<div class="meta-box">' +
                '<strong>Selektor-Metadaten</strong>' +
                '<div><span style="color:#64748b;">data-testid:</span> <span class="mono">' + esc(meta.dataTestId || "—") + '</span></div>' +
                '<div><span style="color:#64748b;">aria-label:</span> <span class="mono">' + esc(meta.ariaLabel || "—") + '</span></div>' +
                '<div><span style="color:#64748b;">id / name:</span> <span class="mono">' + esc(meta.id || "—") + ' / ' + esc(meta.name || "—") + '</span></div>' +
                '<div><span style="color:#64748b;">CSS:</span> <span class="mono">' + esc(meta.cssSelector || "—") + '</span></div>' +
              '</div>' +
              '<div class="meta-box">' +
                '<strong>Kontext &amp; HTML-Auszug</strong>' +
                '<div><span style="color:#64748b;">URL:</span> <span class="mono">' + esc(evt.url || "—") + '</span></div>' +
                '<div class="mono" style="margin-top:6px;padding:6px 8px;background:#fff;border:1px solid #e2e8f0;border-radius:6px;font-size:11px;max-height:92px;overflow:auto;">' + esc(meta.outerHTML || "") + '</div>' +
              '</div>';
          }

          if (evt.domSnapshot && typeof evt.domSnapshot.html === "string") {
            var snap = evt.domSnapshot;
            var kb = Math.max(1, Math.round(snap.html.length / 1024));
            var infoParts = [];
            if (snap.nodeCount) infoParts.push(snap.nodeCount + " Elemente");
            infoParts.push(kb + " KB");
            if (snap.truncated) infoParts.push("gekürzt bei 1,5 MB");
            var domBox = document.createElement("div");
            domBox.className = "dom-snapshot-box";
            domBox.innerHTML =
              '<div class="dom-snapshot-head">' +
                '<div><strong>DOM-Abbild zum Fehlerzeitpunkt</strong>' +
                  '<span class="mono" style="margin-left:8px;font-size:11px;color:#64748b;">' + esc(infoParts.join(" · ")) + '</span>' +
                '</div>' +
                '<div class="dom-snapshot-actions">' +
                  '<button type="button" class="btn-secondary" style="padding:4px 9px;font-size:11px;" data-dom-action="copy">DOM kopieren</button>' +
                  '<button type="button" class="btn-secondary" style="padding:4px 9px;font-size:11px;" data-dom-action="download">DOM als .html laden</button>' +
                '</div>' +
              '</div>' +
              '<pre class="dom-snapshot-pre mono"></pre>';
            var preEl = domBox.querySelector(".dom-snapshot-pre");
            if (preEl) {
              var maxPreview = 120000;
              preEl.textContent =
                snap.html.length > maxPreview
                  ? snap.html.slice(0, maxPreview) + "\\n\\n... [Vorschau bei 120.000 Zeichen gekürzt — vollständiges HTML über Kopieren / .html laden]"
                  : snap.html;
            }
            selectorMetaGrid.appendChild(domBox);
          }
        }

        function selectStepByIndex(idx) {
          if (idx < 0 || idx >= events.length) return;
          var evt = events[idx];
          selectedEventId = evt.eventId;
          if (!audioBar.hidden) {
            audioPlayer.currentTime = Math.max(0, (evt.timestampMs || 0) / 1000);
          }
          renderTimeline();
          renderInspector();
        }

        function openLightbox() {
          var evt = events.find(function (e) { return e.eventId === selectedEventId; });
          if (!evt) return;
          var hasPre = isSafeDataImage(evt.screenshotDataUrl);
          var hasPost = isSafeDataImage(evt.postScreenshotDataUrl);
          if (!hasPre && !hasPost) return;
          var defMode = hasPost && (evt.eventType === "submit" || !hasPre) ? "post" : "pre";
          var saved = shotModeByEventId[evt.eventId];
          var mode =
            saved && ((saved === "post" && hasPost) || (saved === "pre" && hasPre))
              ? saved
              : defMode;
          var src = mode === "post" ? evt.postScreenshotDataUrl : evt.screenshotDataUrl;
          var modeLabel =
            mode === "post"
              ? (evt.eventType === "submit" ? "Nach Submit (Ergebnis)" : "Nach Klick (Ergebnis)")
              : (evt.eventType === "js-error"
                  ? "Momentaufnahme bei Fehler"
                  : evt.eventType === "submit"
                  ? "Vor Submit"
                  : "Vor Klick");
          var meta = evt.elementMeta || {};
          var label = evt.eventType === "js-error"
            ? ((evt.errorMeta && evt.errorMeta.message) || meta.innerText || "JS-Fehler")
            : (meta.dataTestId || meta.ariaLabel || meta.innerText || meta.id || meta.cssSelector || meta.tagName);
          var shotAnnotations = getShotAnnotations(evt, mode);
          lightboxImg.src = src;
          lightboxCaption.textContent = stepCaption.textContent + " (" + modeLabel + ") — " + label;
          lightboxAnnotLayer.innerHTML = showAnnotations ? renderAnnotBoxesHtml(shotAnnotations) : "";
          if (shotAnnotations.length > 0) {
            lbToggleAnnotBtn.hidden = false;
            lbToggleAnnotBtn.textContent = showAnnotations
              ? "Markierungen ausblenden (" + shotAnnotations.length + ")"
              : "Markierungen einblenden (" + shotAnnotations.length + ")";
          } else {
            lbToggleAnnotBtn.hidden = true;
          }
          lightbox.hidden = false;
        }

        function closeLightbox() {
          lightbox.hidden = true;
        }

        function renderArtifact() {
          if (currentArtifact === "bug") {
            artifactFilename.textContent = bugReport.filename;
            artifactPreview.textContent = bugReport.markdown;
          } else {
            artifactFilename.textContent = generatedTest.filename;
            artifactPreview.textContent = generatedTest.code;
          }
        }

        function initAudio() {
          if (!session.audioBase64) {
            audioBar.hidden = true;
            return;
          }
          try {
            var clean = String(session.audioBase64).replace(/^data:[^;]+;base64,/, "");
            var bin = atob(clean);
            var bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i += 1) {
              bytes[i] = bin.charCodeAt(i);
            }
            var blob = new Blob([bytes], { type: session.audioMimeType || "audio/webm" });
            audioPlayer.src = URL.createObjectURL(blob);
            audioBar.hidden = false;
            audioTimeLabel.textContent = "00:00.000 / " + fmtMs(session.durationMs || 0);
          } catch (e) {
            audioBar.hidden = true;
          }
        }

        var bridgeState = { connected: false, version: "" };
        var bridgePendingRequests = {};
        var bridgeSeq = 0;

        function setBridgeDisconnectedHint() {
          bridgeState.connected = false;
          bridgeState.version = "";
          bridgeStatusBar.className = "bridge-hint warn";
          if (window.location.protocol === "file:") {
            bridgeStatusText.innerHTML =
              'Extension nicht aktiv auf <code class="mono">file://</code>. Falls RecordAndPlay installiert ist: unter <code class="mono">chrome://extensions</code> → Details <strong>„Zugriff auf Datei-URLs zulassen“</strong> aktivieren und Seite neu laden.';
          } else {
            bridgeStatusText.textContent =
              "Für Live-Replay im Browser wird die installierte Chrome-Extension „RecordAndPlay“ benötigt (alternativ unten Playwright ausführen).";
          }
          recheckBridgeBtn.hidden = false;
        }

        function setBridgeConnectedHint(version) {
          bridgeState.connected = true;
          bridgeState.version = version || "";
          bridgeStatusBar.className = "bridge-hint connected";
          bridgeStatusText.textContent =
            "RecordAndPlay-Extension verbunden" + (version ? " (v" + version + ")" : "") + " — Live-Replay im Browser bereit.";
          recheckBridgeBtn.hidden = true;
        }

        function sendBridgeMessage(type, payload, timeoutMs) {
          return new Promise(function (resolve, reject) {
            bridgeSeq += 1;
            var requestId = "vt_req_" + Date.now() + "_" + bridgeSeq;
            var timer = setTimeout(function () {
              delete bridgePendingRequests[requestId];
              reject(new Error("Keine Antwort von der RecordAndPlay-Extension."));
            }, timeoutMs || 1500);

            bridgePendingRequests[requestId] = function (res) {
              clearTimeout(timer);
              delete bridgePendingRequests[requestId];
              resolve(res);
            };

            window.postMessage(
              {
                source: "voicetest-standalone-review",
                type: type,
                requestId: requestId,
                payload: payload,
              },
              "*"
            );
          });
        }

        function probeExtensionBridge() {
          bridgeStatusBar.className = "bridge-hint";
          bridgeStatusText.textContent = "Prüfe Verbindung zur RecordAndPlay-Chrome-Extension...";
          recheckBridgeBtn.hidden = true;
          sendBridgeMessage("VOICETEST_BRIDGE_PING", null, 700)
            .then(function (msg) {
              setBridgeConnectedHint((msg && msg.version) || "");
            })
            .catch(function () {
              setBridgeDisconnectedHint();
            });
        }

        function renderReplayControls() {
          var status = (replayState && replayState.status) || "idle";
          var isRunning = status === "running";
          var isPaused = status === "paused_manual";
          var isActive = isRunning || isPaused;
          var hasEvents = events.length > 0;

          startReplayBtn.disabled = !hasEvents || isActive;
          focusReplayTabBtn.hidden = !isActive;
          resumeReplayBtn.hidden = !isPaused;
          abortReplayBtn.hidden = !isActive;

          replayStatusBar.className = "replay-status-bar";
          if (status === "idle") {
            replayStatusBar.hidden = true;
            replayStatusText.textContent = "";
            replayStepCounter.textContent = "";
          } else {
            replayStatusBar.hidden = false;
            var total = (replayState && replayState.totalSteps) || events.length || 0;
            var currentStepNum = Math.min(total, Math.max(1, ((replayState && replayState.currentIndex) || 0) + 1));

            if (isRunning) {
              replayStatusBar.classList.add("running");
              replayStatusText.textContent = "Replay läuft im Ziel-Tab (Schritt " + currentStepNum + "/" + total + ")...";
              replayStepCounter.textContent = currentStepNum + " / " + total;
            } else if (isPaused) {
              replayStatusBar.classList.add("paused");
              replayStatusText.textContent =
                "Pausiert: " + ((replayState && replayState.pauseReason) || "Manuelle Eingabe erforderlich") + ". Im Ziel-Tab eingeben und danach „Weiter abspielen“ klicken.";
              replayStepCounter.textContent = "Pause bei Schritt " + currentStepNum + " / " + total;
            } else if (status === "completed") {
              replayStatusBar.classList.add("passed");
              replayStatusText.textContent = "Replay bestanden (" + total + "/" + total + " Schritte erfolgreich).";
              replayStepCounter.textContent = total + " / " + total;
            } else if (status === "failed") {
              replayStatusBar.classList.add("failed");
              replayStatusText.textContent = "Fehlgeschlagen: " + ((replayState && replayState.error) || "Schritt konnte nicht ausgeführt werden.");
              replayStepCounter.textContent = "Fehler bei Schritt " + currentStepNum + " / " + total;
            } else if (status === "aborted") {
              replayStatusBar.classList.add("aborted");
              replayStatusText.textContent = "Replay abgebrochen.";
              replayStepCounter.textContent = "";
            }
          }

          if (replayState && status !== "idle") {
            replayBanner.hidden = false;
            if (status === "completed") {
              replayBanner.className = "replay-banner passed";
              replayBannerText.textContent = "Live-Replay bestanden";
            } else if (status === "failed") {
              replayBanner.className = "replay-banner failed";
              replayBannerText.textContent = "Live-Replay fehlgeschlagen: " + (replayState.error || "Fehler");
            } else {
              replayBanner.className = "replay-banner other";
              replayBannerText.textContent = "Replay-Status: " + status;
            }
            replayBannerMeta.textContent = ((replayState && replayState.totalSteps) || events.length) + " Schritte";
          } else {
            replayBanner.hidden = true;
          }
        }

        window.addEventListener("message", function (event) {
          if (event.source !== window) return;
          var msg = event.data;
          if (!msg || msg.source !== "voicetest-extension-bridge") return;

          if (msg.type === "VOICETEST_BRIDGE_PONG") {
            setBridgeConnectedHint(msg.version || "");
            if (msg.requestId && bridgePendingRequests[msg.requestId]) {
              bridgePendingRequests[msg.requestId](msg);
            }
            return;
          }

          if (msg.type === "VOICETEST_BRIDGE_RESPONSE") {
            if (msg.requestId && bridgePendingRequests[msg.requestId]) {
              bridgePendingRequests[msg.requestId](msg.response);
            }
            return;
          }

          if (msg.type === "REPLAY_STATE_UPDATE" && msg.replayState) {
            replayState = msg.replayState;
            if (
              replayState.status === "completed" ||
              replayState.status === "failed" ||
              replayState.status === "aborted"
            ) {
              overrideTempPasswordInput.value = "";
            }
            renderReplayControls();
            renderTimeline();
          }
        });

        var dateLabel = session.recordedAt ? new Date(session.recordedAt).toLocaleString("de-DE") : "—";
        var startUrlText = session.startUrl || (events[0] && events[0].url) || "—";
        replayStartUrlLabel.textContent = "Start-URL: " + startUrlText;
        var watchPrefix =
          session.captureSource === "watch-auto"
            ? "Auto-Vorfall" + (session.matchedRule ? " (" + session.matchedRule + ")" : "") + " · "
            : session.captureSource === "watch-buffer"
            ? "Watch-Ringpuffer" + (session.matchedRule ? " (" + session.matchedRule + ")" : "") + " · "
            : "";
        sessionMetaLine.textContent =
          watchPrefix + (session.sessionId || "recording") + " · " + events.length + " Events · " + fmtMs(session.durationMs || 0) + " · " + dateLabel + (session.startUrl ? " · " + session.startUrl : "");

        overridePasswordModeSelect.addEventListener("change", function () {
          var isTemp = overridePasswordModeSelect.value === "temporary";
          tempPasswordContainer.hidden = !isTemp;
          if (!isTemp) overrideTempPasswordInput.value = "";
        });

        recheckBridgeBtn.addEventListener("click", probeExtensionBridge);

        startReplayBtn.addEventListener("click", function () {
          if (!events.length) return;
          var passwordMode = overridePasswordModeSelect.value;
          var temporaryPassword = passwordMode === "temporary" ? overrideTempPasswordInput.value : "";
          if (passwordMode === "temporary" && !temporaryPassword) {
            replayStatusBar.hidden = false;
            replayStatusBar.className = "replay-status-bar failed";
            replayStatusText.textContent = "Bitte ein temporäres Passwort eingeben oder auf Pause-Modus umschalten.";
            overrideTempPasswordInput.focus();
            return;
          }

          sendBridgeMessage(
            "VOICETEST_BRIDGE_START_REPLAY",
            {
              bundle: session,
              stepDelayMs: Number(replaySpeedSelect.value || 900),
              timeoutMs: Number(replayTimeoutSelect.value || 5000),
              overrides: {
                usernameOverride: overrideUsernameInput.value.trim(),
                passwordMode: passwordMode,
                temporaryPassword: temporaryPassword,
                pauseOnUsername: Boolean(pauseOnUsernameCheckbox.checked),
              },
            },
            2500
          )
            .then(function (res) {
              setBridgeConnectedHint(bridgeState.version);
              if (!res || !res.ok) {
                replayStatusBar.hidden = false;
                replayStatusBar.className = "replay-status-bar failed";
                replayStatusText.textContent = (res && res.error) || "Replay konnte nicht gestartet werden.";
                return;
              }
              replayState = res.replayState;
              renderReplayControls();
              renderTimeline();
            })
            .catch(function () {
              setBridgeDisconnectedHint();
              replayStatusBar.hidden = false;
              replayStatusBar.className = "replay-status-bar failed";
              replayStatusText.textContent =
                window.location.protocol === "file:"
                  ? "RecordAndPlay-Extension nicht erreichbar. Bitte unter chrome://extensions ‚Zugriff auf Datei-URLs zulassen‘ aktivieren und neu laden."
                  : "RecordAndPlay-Extension nicht gefunden. Bitte prüfe, ob RecordAndPlay in Chrome aktiviert ist.";
            });
        });

        resumeReplayBtn.addEventListener("click", function () {
          sendBridgeMessage("VOICETEST_BRIDGE_RESUME_REPLAY", null, 1500)
            .then(function (res) {
              if (res && res.replayState) {
                replayState = res.replayState;
                renderReplayControls();
                renderTimeline();
              }
            })
            .catch(function () {});
        });

        abortReplayBtn.addEventListener("click", function () {
          sendBridgeMessage("VOICETEST_BRIDGE_ABORT_REPLAY", null, 1500)
            .then(function (res) {
              if (res && res.replayState) {
                replayState = res.replayState;
                renderReplayControls();
                renderTimeline();
              }
            })
            .catch(function () {});
        });

        focusReplayTabBtn.addEventListener("click", function () {
          sendBridgeMessage("VOICETEST_BRIDGE_FOCUS_TAB", null, 1500).catch(function () {});
        });

        screenshotContainer.addEventListener("click", function (event) {
          var toggleBtn = event.target.closest("[data-toggle-annotations]");
          if (toggleBtn) {
            showAnnotations = !showAnnotations;
            renderInspector();
            return;
          }
          var btn = event.target.closest("[data-shot-mode]");
          if (!btn || !selectedEventId) return;
          var mode = btn.getAttribute("data-shot-mode");
          if (mode === "pre" || mode === "post") {
            shotModeByEventId[selectedEventId] = mode;
            renderInspector();
          }
        });

        selectorMetaGrid.addEventListener("click", function (event) {
          var domBtn = event.target.closest("[data-dom-action]");
          if (!domBtn || !selectedEventId) return;
          var evt = events.find(function (e) { return e.eventId === selectedEventId; });
          var html = evt && evt.domSnapshot && evt.domSnapshot.html;
          if (!html) return;
          var action = domBtn.getAttribute("data-dom-action");
          if (action === "copy") {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(html).then(function () {
                showBanner("DOM-Snapshot in die Zwischenablage kopiert.");
              }).catch(function () {
                showBanner("Kopieren blockiert — bitte als .html herunterladen.");
              });
            }
          } else if (action === "download") {
            triggerDownload(html, "text/html;charset=utf-8", "dom-snapshot-" + (evt.eventId || "error") + ".html");
          }
        });

        lbToggleAnnotBtn.addEventListener("click", function () {
          showAnnotations = !showAnnotations;
          renderInspector();
        });

        timelineList.addEventListener("click", function (event) {
          var btn = event.target.closest("[data-event-id]");
          if (!btn) return;
          var id = btn.getAttribute("data-event-id");
          var idx = events.findIndex(function (e) { return e.eventId === id; });
          if (idx >= 0) selectStepByIndex(idx);
        });

        eventFilterGroup.addEventListener("click", function (event) {
          var btn = event.target.closest("[data-filter]");
          if (!btn) return;
          currentFilter = btn.getAttribute("data-filter") || "all";
          Array.prototype.forEach.call(eventFilterGroup.querySelectorAll("button"), function (b) {
            b.classList.toggle("active", b === btn);
          });
          renderTimeline();
        });

        artifactTabGroup.addEventListener("click", function (event) {
          var btn = event.target.closest("[data-artifact]");
          if (!btn) return;
          currentArtifact = btn.getAttribute("data-artifact") || "code";
          Array.prototype.forEach.call(artifactTabGroup.querySelectorAll("button"), function (b) {
            b.classList.toggle("active", b === btn);
          });
          renderArtifact();
        });

        prevStepBtn.addEventListener("click", function () {
          var idx = events.findIndex(function (e) { return e.eventId === selectedEventId; });
          selectStepByIndex(idx - 1);
        });
        nextStepBtn.addEventListener("click", function () {
          var idx = events.findIndex(function (e) { return e.eventId === selectedEventId; });
          selectStepByIndex(idx + 1);
        });
        lbPrevBtn.addEventListener("click", function () {
          var idx = events.findIndex(function (e) { return e.eventId === selectedEventId; });
          selectStepByIndex(idx - 1);
        });
        lbNextBtn.addEventListener("click", function () {
          var idx = events.findIndex(function (e) { return e.eventId === selectedEventId; });
          selectStepByIndex(idx + 1);
        });

        zoomScreenshotBtn.addEventListener("click", openLightbox);
        lbCloseBtn.addEventListener("click", closeLightbox);
        lightbox.addEventListener("click", function (e) {
          if (e.target === lightbox) closeLightbox();
        });

        document.addEventListener("keydown", function (e) {
          if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT")) return;
          if (e.key === "Escape" && !lightbox.hidden) {
            closeLightbox();
            return;
          }
          if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
            var idxPrev = events.findIndex(function (ev) { return ev.eventId === selectedEventId; });
            if (idxPrev > 0) {
              e.preventDefault();
              selectStepByIndex(idxPrev - 1);
            }
          } else if (e.key === "ArrowDown" || e.key === "ArrowRight") {
            var idxNext = events.findIndex(function (ev) { return ev.eventId === selectedEventId; });
            if (idxNext >= 0 && idxNext < events.length - 1) {
              e.preventDefault();
              selectStepByIndex(idxNext + 1);
            }
          }
        });

        audioPlayer.addEventListener("timeupdate", function () {
          var ms = Math.round(audioPlayer.currentTime * 1000);
          audioTimeLabel.textContent = fmtMs(ms) + " / " + fmtMs(session.durationMs || 0);
          var latest = null;
          for (var i = 0; i < events.length; i += 1) {
            if (events[i].timestampMs <= ms + 400) latest = events[i];
            else break;
          }
          var nextId = latest ? latest.eventId : null;
          if (nextId !== activePlaybackEventId) {
            activePlaybackEventId = nextId;
            renderTimeline();
          }
        });

        copyArtifactBtn.addEventListener("click", function () {
          var text = currentArtifact === "bug" ? bugReport.markdown : generatedTest.code;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
              showBanner("In die Zwischenablage kopiert.");
            }).catch(function () {
              showBanner("Kopieren blockiert — bitte über 'Datei laden' herunterladen.");
            });
          }
        });

        downloadArtifactBtn.addEventListener("click", function () {
          if (currentArtifact === "bug") {
            triggerDownload(bugReport.markdown, "text/markdown;charset=utf-8", bugReport.filename);
          } else {
            triggerDownload(generatedTest.code, "text/plain;charset=utf-8", generatedTest.filename);
          }
        });

        function findPrimaryDomSnap() {
          var sel = selectedEventId ? events.find(function (e) { return e.eventId === selectedEventId; }) : null;
          if (sel && sel.domSnapshot && sel.domSnapshot.html) {
            return { html: sel.domSnapshot.html, id: sel.eventId };
          }
          for (var i = events.length - 1; i >= 0; i -= 1) {
            if (events[i] && events[i].domSnapshot && events[i].domSnapshot.html) {
              return { html: events[i].domSnapshot.html, id: events[i].eventId };
            }
          }
          return null;
        }

        if (downloadDomArtifactBtn) {
          var hasAnyDomSnap = Boolean(findPrimaryDomSnap());
          downloadDomArtifactBtn.hidden = !hasAnyDomSnap;
          downloadDomArtifactBtn.addEventListener("click", function () {
            var snap = findPrimaryDomSnap();
            if (!snap) return;
            triggerDownload(snap.html, "text/html;charset=utf-8", "dom-snapshot-" + (snap.id || "session") + ".html");
          });
        }

        topCodeDownloadBtn.addEventListener("click", function () {
          triggerDownload(generatedTest.code, "text/plain;charset=utf-8", generatedTest.filename);
        });

        initAudio();
        renderReplayControls();
        renderTimeline();
        renderInspector();
        renderArtifact();
        probeExtensionBridge();
        setTimeout(function () {
          if (!bridgeState.connected) probeExtensionBridge();
        }, 350);
      })();
    </script>
  </body>
</html>`;
}

export function base64ToBlob(base64, mimeType = "audio/webm") {
  const clean = String(base64 || "").replace(/^data:[^;]+;base64,/, "");
  const binaryStr = atob(clean);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}
