/**
 * Generates a self-contained, Shadow-DOM-isolated walkthrough recorder script
 * for iPadOS Safari (Apple Shortcuts "Run JavaScript on Web Page" and Bookmarklets).
 *
 * Avoids `//` single-line comments so the output remains valid inside minified
 * or single-line `javascript:` bookmarklet URLs.
 */
export function buildIpadRecorderInlineScript(): string {
  const fnBody = `(() => {
  const HOST_ID = "voicetest-ipad-recorder-host";
  const STORAGE_KEY = "__voicetest_ipad_session__";

  const existingHost = document.getElementById(HOST_ID);
  if (existingHost && window.__voiceTestIpadApi) {
    window.__voiceTestIpadApi.show();
    try {
      if (typeof completion === "function") completion("VoiceTest Recorder geöffnet");
    } catch {}
    return;
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function formatMs(ms) {
    const safe = Math.max(0, Math.round(ms || 0));
    const totalSec = Math.floor(safe / 1000);
    const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
    const secs = String(totalSec % 60).padStart(2, "0");
    const remMs = String(safe % 1000).padStart(3, "0");
    return mins + ":" + secs + "." + remMs;
  }

  function formatTimer(ms) {
    const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
    const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
    const secs = String(totalSec % 60).padStart(2, "0");
    return mins + ":" + secs;
  }

  function truncate(str, maxLen) {
    if (!str) return "";
    const normalized = String(str).replace(/\\s+/g, " ").trim();
    if (normalized.length <= maxLen) return normalized;
    return normalized.slice(0, maxLen - 1) + "…";
  }

  function escapeCssIdent(value) {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
      return CSS.escape(value);
    }
    return String(value).replace(/([^\\w-])/g, "\\\\$1");
  }

  function isLikelyDynamicId(id) {
    return /\\d{4,}|^[0-9a-f]{8}-[0-9a-f]{4}/i.test(id || "");
  }

  function isPasswordField(el) {
    return el instanceof HTMLInputElement && (el.type || "").toLowerCase() === "password";
  }

  function sanitizeOuterHtml(el, isPassword) {
    let html = el.outerHTML || "";
    if (isPassword) {
      html = html.replace(/value\\s*=\\s*(['"]).*?\\1/gi, 'value="***MASKED***"');
    }
    return truncate(html, 300);
  }

  function buildCssSelector(el) {
    if (!(el instanceof Element)) return "";
    const testId =
      el.getAttribute("data-testid") ||
      el.getAttribute("data-test-id") ||
      el.getAttribute("data-test");
    if (testId) {
      return '[data-testid="' + testId.replace(/"/g, '\\\\"') + '"]';
    }
    if (el.id) {
      return "#" + escapeCssIdent(el.id);
    }
    const nameAttr = el.getAttribute("name");
    if (nameAttr) {
      return el.tagName.toLowerCase() + '[name="' + nameAttr.replace(/"/g, '\\\\"') + '"]';
    }
    const parts = [];
    let current = el;
    let depth = 0;
    while (current && current.nodeType === Node.ELEMENT_NODE && depth < 5) {
      let part = current.tagName.toLowerCase();
      if (current.id) {
        parts.unshift("#" + escapeCssIdent(current.id));
        break;
      }
      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(
          (child) => child.tagName === current.tagName
        );
        if (siblings.length > 1) {
          part += ":nth-of-type(" + (siblings.indexOf(current) + 1) + ")";
        }
      }
      parts.unshift(part);
      current = parent;
      depth += 1;
    }
    return parts.join(" > ");
  }

  function resolveSemanticTarget(rawTarget) {
    if (!(rawTarget instanceof Element)) return null;
    return (
      rawTarget.closest(
        'button, a, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [data-testid], input, select, textarea, label'
      ) || rawTarget
    );
  }

  function extractElementValue(el) {
    if (el instanceof HTMLInputElement) {
      if (isPasswordField(el)) return "***MASKED***";
      const type = (el.type || "").toLowerCase();
      if (type === "checkbox" || type === "radio") {
        return el.checked ? el.value || "checked" : "unchecked";
      }
      return el.value ?? "";
    }
    if (el instanceof HTMLTextAreaElement) {
      return el.value ?? "";
    }
    if (el instanceof HTMLSelectElement) {
      const selected = el.options[el.selectedIndex];
      return selected ? el.value + " (" + selected.text + ")" : el.value ?? "";
    }
    return null;
  }

  function buildElementMeta(el) {
    const isPassword = isPasswordField(el);
    const dataTestId =
      el.getAttribute("data-testid") ||
      el.getAttribute("data-test-id") ||
      el.getAttribute("data-test") ||
      null;
    const rawText =
      el instanceof HTMLInputElement && (el.type === "submit" || el.type === "button")
        ? el.value
        : el.innerText || el.textContent || "";

    return {
      tagName: el.tagName.toLowerCase(),
      id: el.id || null,
      name: el.getAttribute("name") || null,
      dataTestId,
      ariaLabel: el.getAttribute("aria-label") || null,
      placeholder: el.getAttribute("placeholder") || null,
      role: el.getAttribute("role") || null,
      inputType: el instanceof HTMLInputElement ? (el.type || "text").toLowerCase() : null,
      innerText: isPassword ? "" : truncate(rawText, 100),
      cssSelector: buildCssSelector(el),
      outerHTML: sanitizeOuterHtml(el, isPassword),
    };
  }

  function escapeSingleQuote(val) {
    return String(val || "").replace(/\\\\/g, "\\\\\\\\").replace(/'/g, "\\\\'");
  }

  function escapeDoubleQuote(val) {
    return String(val || "").replace(/\\\\/g, "\\\\\\\\").replace(/"/g, '\\\\"');
  }

  function sanitizeIdentifier(raw) {
    const cleaned = String(raw || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
    return cleaned || "ipad_walkthrough";
  }

  function getPlaywrightTsLocator(meta) {
    const m = meta || {};
    if (m.dataTestId) {
      return "page.getByTestId('" + escapeSingleQuote(m.dataTestId) + "')";
    }
    if (m.ariaLabel) {
      return "page.getByLabel('" + escapeSingleQuote(m.ariaLabel) + "')";
    }
    if ((m.tagName === "button" || m.role === "button") && m.innerText && m.innerText.length <= 60) {
      return "page.getByRole('button', { name: '" + escapeSingleQuote(m.innerText) + "' })";
    }
    if (m.tagName === "a" && m.innerText && m.innerText.length <= 60) {
      return "page.getByRole('link', { name: '" + escapeSingleQuote(m.innerText) + "' })";
    }
    if (m.placeholder) {
      return "page.getByPlaceholder('" + escapeSingleQuote(m.placeholder) + "')";
    }
    if (m.id && !isLikelyDynamicId(m.id)) {
      return "page.locator('#" + escapeSingleQuote(m.id) + "')";
    }
    if (m.name) {
      return "page.locator('" + m.tagName + '[name="' + escapeDoubleQuote(m.name) + '"]' + "')";
    }
    if (m.innerText && m.innerText.length <= 50) {
      return "page.getByText('" + escapeSingleQuote(m.innerText) + "').first()";
    }
    return "page.locator('" + escapeSingleQuote(m.cssSelector || m.tagName || "body") + "')";
  }

  function generatePlaywrightTs(session) {
    const slug = sanitizeIdentifier(session.sessionId || "ipad_walkthrough");
    const events = session.events || [];
    const startUrl = session.startUrl || (events[0] && events[0].url) || window.location.href;
    const lines = [
      "import { test, expect } from '@playwright/test';",
      "",
      "test('" + escapeSingleQuote("iPad Walkthrough " + (session.sessionId || "")) + "', async ({ page }) => {",
      "  await page.goto('" + escapeSingleQuote(startUrl) + "');",
    ];
    let lastUrl = startUrl;

    for (let i = 0; i < events.length; i += 1) {
      const evt = events[i];
      const meta = evt.elementMeta || {};
      lines.push("");
      lines.push(
        "  // [" + formatMs(evt.timestampMs) + "] " + String(evt.eventType || "event").toUpperCase() + " (" + (meta.tagName || "element") + ")"
      );
      if (evt.url && evt.url !== lastUrl) {
        lines.push("  await expect(page).toHaveURL('" + escapeSingleQuote(evt.url) + "');");
        lastUrl = evt.url;
      }
      const locator = getPlaywrightTsLocator(meta);
      const val = evt.value ?? "";
      if (evt.eventType === "click") {
        lines.push("  await " + locator + ".click();");
      } else if (evt.eventType === "change" || evt.eventType === "input") {
        if (meta.tagName === "select") {
          lines.push("  await " + locator + ".selectOption('" + escapeSingleQuote(String(val).split(" (")[0]) + "');");
        } else if (meta.inputType === "checkbox" || meta.inputType === "radio") {
          lines.push(val !== "unchecked" ? "  await " + locator + ".check();" : "  await " + locator + ".uncheck();");
        } else if (val === "***MASKED***") {
          lines.push("  await " + locator + ".fill(process.env.TEST_PASSWORD ?? 'CHANGE_ME'); // Passwort maskiert");
        } else {
          lines.push("  await " + locator + ".fill('" + escapeSingleQuote(val) + "');");
        }
      } else if (evt.eventType === "submit") {
        lines.push("  await " + locator + ".evaluate((form) => (form as HTMLFormElement).requestSubmit());");
      }
      if (evt.expectedAssertion && String(evt.expectedAssertion).trim()) {
        lines.push(
          "  await expect(page.getByText('" + escapeSingleQuote(String(evt.expectedAssertion).trim()) + "')).toBeVisible();"
        );
      }
    }

    lines.push("});");
    return {
      filename: "test_" + slug + ".spec.ts",
      code: lines.join("\\n"),
    };
  }

  function loadStoredState() {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.events)) {
          return parsed;
        }
      }
    } catch {}
    return {
      status: "idle",
      sessionId: null,
      recordedAt: null,
      startedAtEpochMs: null,
      durationMs: 0,
      startUrl: window.location.href,
      position: "bottom",
      minimized: false,
      events: [],
    };
  }

  let state = loadStoredState();
  let eventSeq = state.events.length;
  let timerId = null;

  function saveState() {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText =
    "position:fixed;z-index:2147483647;left:12px;right:12px;max-width:680px;margin:0 auto;pointer-events:auto;";
  const shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = \`
    <style>
      :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      .panel {
        background: #ffffff;
        color: #0f172a;
        border: 1px solid #cbd5e1;
        border-radius: 14px;
        box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
        padding: 12px 14px;
      }
      .panel.recording {
        background: #fef2f2;
        border-color: #fecaca;
      }
      .top-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .brand-wrap {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .title { font-size: 14px; font-weight: 700; color: #0f172a; }
      .status { font-size: 12px; font-weight: 700; color: #475569; }
      .status.recording { color: #dc2626; }
      .status.done { color: #16a34a; }
      .meta-row {
        margin-top: 6px;
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        font-size: 12px;
        color: #475569;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-variant-numeric: tabular-nums;
      }
      .actions-row {
        margin-top: 10px;
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .tool-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      button {
        min-height: 44px;
        padding: 8px 14px;
        border-radius: 9px;
        border: 1px solid transparent;
        font-size: 13px;
        font-weight: 600;
        font-family: inherit;
        cursor: pointer;
        white-space: nowrap;
        touch-action: manipulation;
      }
      .btn-sm {
        min-height: 36px;
        padding: 6px 10px;
        font-size: 12px;
      }
      .btn-primary { background: #4f46e5; color: #ffffff; }
      .btn-danger { background: #dc2626; color: #ffffff; }
      .btn-secondary { background: #ffffff; color: #0f172a; border-color: #cbd5e1; }
      .btn-ghost { background: transparent; color: #475569; border-color: #e2e8f0; }
      input[type="text"], textarea {
        flex: 1;
        min-width: 170px;
        min-height: 44px;
        padding: 8px 10px;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        font-size: 14px;
        color: #0f172a;
        background: #ffffff;
        font-family: inherit;
      }
      .mini-chip {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        background: #0f172a;
        color: #ffffff;
        border-radius: 12px;
        padding: 10px 14px;
        min-height: 44px;
        font-size: 13px;
        font-weight: 600;
        box-shadow: 0 10px 25px rgba(15, 23, 42, 0.25);
        cursor: pointer;
      }
      .mini-chip.recording { background: #dc2626; }
      .feedback {
        margin-top: 8px;
        font-size: 12px;
        color: #166534;
        font-weight: 600;
      }
      .copy-fallback {
        margin-top: 10px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .copy-fallback textarea {
        width: 100%;
        min-height: 110px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
      }
    </style>
    <div id="miniBar" hidden>
      <button id="expandBtn" type="button" class="mini-chip">VoiceTest iPad</button>
    </div>
    <div id="fullPanel" class="panel">
      <div class="top-row">
        <div class="brand-wrap">
          <span class="title">VoiceTest iPad</span>
          <span id="statusLabel" class="status">Bereit</span>
        </div>
        <div class="tool-row">
          <button id="posBtn" type="button" class="btn-ghost btn-sm">Oben</button>
          <button id="minBtn" type="button" class="btn-ghost btn-sm">Minimieren</button>
          <button id="closeBtn" type="button" class="btn-ghost btn-sm">Schließen</button>
        </div>
      </div>

      <div class="meta-row">
        <span id="timerLabel">00:00</span>
        <span>·</span>
        <span id="countLabel">0 Events</span>
        <span id="lastStepLabel"></span>
      </div>

      <div id="idleActions" class="actions-row">
        <button id="startBtn" type="button" class="btn-primary">Aufnahme starten</button>
      </div>

      <div id="recordingActions" hidden>
        <div class="actions-row">
          <input id="assertionInput" type="text" placeholder="Optional: Erwarteter Text (Assertion)" />
          <button id="addAssertionBtn" type="button" class="btn-secondary">+ Assertion</button>
          <button id="stopBtn" type="button" class="btn-danger">Aufnahme stoppen</button>
        </div>
      </div>

      <div id="exportActions" hidden>
        <div class="actions-row">
          <button id="dlTsBtn" type="button" class="btn-primary">Playwright (.spec.ts)</button>
          <button id="dlJsonBtn" type="button" class="btn-secondary">session.json</button>
          <button id="copyTsBtn" type="button" class="btn-secondary">TS kopieren</button>
          <button id="copyJsonBtn" type="button" class="btn-secondary">JSON kopieren</button>
          <button id="shareBtn" type="button" class="btn-secondary" hidden>Teilen / AirDrop</button>
          <button id="newBtn" type="button" class="btn-ghost">Neue Aufnahme</button>
        </div>
      </div>

      <div id="feedbackLine" class="feedback" hidden></div>

      <div id="fallbackBox" class="copy-fallback" hidden>
        <div style="font-size: 12px; font-weight: 600; color: #334155;">
          Inhalt zum Kopieren (Textfeld gedrückt halten → Alles auswählen → Kopieren):
        </div>
        <textarea id="fallbackTextarea" readonly></textarea>
      </div>
    </div>
  \`;

  document.documentElement.appendChild(host);

  const miniBar = shadow.getElementById("miniBar");
  const expandBtn = shadow.getElementById("expandBtn");
  const fullPanel = shadow.getElementById("fullPanel");
  const statusLabel = shadow.getElementById("statusLabel");
  const posBtn = shadow.getElementById("posBtn");
  const minBtn = shadow.getElementById("minBtn");
  const closeBtn = shadow.getElementById("closeBtn");
  const timerLabel = shadow.getElementById("timerLabel");
  const countLabel = shadow.getElementById("countLabel");
  const lastStepLabel = shadow.getElementById("lastStepLabel");

  const idleActions = shadow.getElementById("idleActions");
  const startBtn = shadow.getElementById("startBtn");
  const recordingActions = shadow.getElementById("recordingActions");
  const assertionInput = shadow.getElementById("assertionInput");
  const addAssertionBtn = shadow.getElementById("addAssertionBtn");
  const stopBtn = shadow.getElementById("stopBtn");
  const exportActions = shadow.getElementById("exportActions");
  const dlTsBtn = shadow.getElementById("dlTsBtn");
  const dlJsonBtn = shadow.getElementById("dlJsonBtn");
  const copyTsBtn = shadow.getElementById("copyTsBtn");
  const copyJsonBtn = shadow.getElementById("copyJsonBtn");
  const shareBtn = shadow.getElementById("shareBtn");
  const newBtn = shadow.getElementById("newBtn");
  const feedbackLine = shadow.getElementById("feedbackLine");
  const fallbackBox = shadow.getElementById("fallbackBox");
  const fallbackTextarea = shadow.getElementById("fallbackTextarea");

  if (typeof navigator.share === "function") {
    shareBtn.hidden = false;
  }

  function showFeedback(msg) {
    feedbackLine.textContent = msg;
    feedbackLine.hidden = false;
  }

  function applyPosition() {
    if (state.position === "top") {
      host.style.top = "max(12px, env(safe-area-inset-top))";
      host.style.bottom = "auto";
      posBtn.textContent = "Unten";
    } else {
      host.style.top = "auto";
      host.style.bottom = "max(12px, env(safe-area-inset-bottom))";
      posBtn.textContent = "Oben";
    }
  }

  function updateMetrics() {
    const elapsed =
      state.status === "recording" && state.startedAtEpochMs
        ? Date.now() - state.startedAtEpochMs
        : state.durationMs || 0;
    timerLabel.textContent = formatTimer(elapsed);
    countLabel.textContent = state.events.length + " Events";
    const last = state.events[state.events.length - 1];
    if (last) {
      const m = last.elementMeta || {};
      lastStepLabel.textContent = "· Letzter: " + String(last.eventType || "").toUpperCase() + " <" + (m.tagName || "el") + ">";
    } else {
      lastStepLabel.textContent = "";
    }
    if (state.minimized) {
      expandBtn.textContent =
        state.status === "recording"
          ? "REC · " + formatTimer(elapsed) + " · " + state.events.length
          : "VoiceTest iPad (" + state.events.length + ")";
    }
  }

  function render() {
    applyPosition();
    miniBar.hidden = !state.minimized;
    fullPanel.hidden = Boolean(state.minimized);
    expandBtn.className = state.status === "recording" ? "mini-chip recording" : "mini-chip";
    fullPanel.className = state.status === "recording" ? "panel recording" : "panel";
    statusLabel.className =
      state.status === "recording"
        ? "status recording"
        : state.status === "stopped"
        ? "status done"
        : "status";

    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }

    if (state.status === "recording") {
      statusLabel.textContent = "Aufnahme läuft";
      idleActions.hidden = true;
      recordingActions.hidden = false;
      exportActions.hidden = true;
      timerId = setInterval(updateMetrics, 500);
    } else if (state.status === "stopped") {
      statusLabel.textContent = "Aufnahme bereit";
      idleActions.hidden = true;
      recordingActions.hidden = true;
      exportActions.hidden = false;
    } else {
      statusLabel.textContent = "Bereit";
      idleActions.hidden = false;
      recordingActions.hidden = true;
      exportActions.hidden = true;
    }

    updateMetrics();
  }

  function buildSessionBundle() {
    return {
      sessionId: state.sessionId || "ipad_walkthrough",
      recordedAt: state.recordedAt || nowIso(),
      startUrl: state.startUrl || window.location.href,
      durationMs: state.durationMs || 0,
      audioMimeType: "audio/webm",
      audioBase64: "",
      events: state.events || [],
    };
  }

  function downloadFile(content, mime, filename) {
    try {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      showFeedback(filename + " heruntergeladen.");
    } catch {
      fallbackTextarea.value = content;
      fallbackBox.hidden = false;
      showFeedback("Direkter Download blockiert — bitte unten aus dem Textfeld kopieren.");
    }
  }

  async function copyContent(content, label) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(content);
        fallbackBox.hidden = true;
        showFeedback(label + " in die Zwischenablage kopiert.");
        return;
      }
    } catch {}
    fallbackTextarea.value = content;
    fallbackBox.hidden = false;
    fallbackTextarea.focus();
    fallbackTextarea.select();
    showFeedback("Textfeld geöffnet — bitte dort „Kopieren“ wählen.");
  }

  function isOwnHostEvent(event) {
    if (event.target === host || host.contains(event.target)) return true;
    if (typeof event.composedPath === "function") {
      return event.composedPath().indexOf(host) >= 0;
    }
    return false;
  }

  function recordEvent(eventType, targetEl) {
    if (state.status !== "recording" || !(targetEl instanceof Element)) return;
    eventSeq += 1;
    const record = {
      eventId: "evt_" + Date.now() + "_" + eventSeq,
      timestampMs: Math.max(0, Date.now() - (state.startedAtEpochMs || Date.now())),
      eventType,
      url: window.location.href,
      value: extractElementValue(targetEl),
      elementMeta: buildElementMeta(targetEl),
      screenshotDataUrl: null,
    };
    state.events.push(record);
    saveState();
    updateMetrics();
  }

  function onDocClick(event) {
    if (state.status !== "recording" || isOwnHostEvent(event)) return;
    const target = resolveSemanticTarget(event.target);
    if (!target) return;
    if (
      (target instanceof HTMLInputElement &&
        ["button", "submit", "reset", "checkbox", "radio"].indexOf((target.type || "").toLowerCase()) === -1) ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    ) {
      return;
    }
    recordEvent("click", target);
  }

  function onDocChange(event) {
    if (state.status !== "recording" || isOwnHostEvent(event)) return;
    const target = event.target;
    if (
      !(target instanceof HTMLInputElement) &&
      !(target instanceof HTMLSelectElement) &&
      !(target instanceof HTMLTextAreaElement)
    ) {
      return;
    }
    recordEvent("change", target);
  }

  function onDocSubmit(event) {
    if (state.status !== "recording" || isOwnHostEvent(event)) return;
    if (event.target instanceof HTMLFormElement) {
      recordEvent("submit", event.target);
    }
  }

  document.addEventListener("click", onDocClick, true);
  document.addEventListener("change", onDocChange, true);
  document.addEventListener("submit", onDocSubmit, true);

  startBtn.addEventListener("click", () => {
    const id = "ipad_" + nowIso().replace(/[:.]/g, "-");
    state = {
      status: "recording",
      sessionId: id,
      recordedAt: nowIso(),
      startedAtEpochMs: Date.now(),
      durationMs: 0,
      startUrl: window.location.href,
      position: state.position || "bottom",
      minimized: false,
      events: [],
    };
    eventSeq = 0;
    fallbackBox.hidden = true;
    feedbackLine.hidden = true;
    saveState();
    render();
  });

  addAssertionBtn.addEventListener("click", () => {
    const text = assertionInput.value.trim();
    if (!text) return;
    const last = state.events[state.events.length - 1];
    if (!last) {
      showFeedback("Bitte zuerst einen Schritt auf der Seite antippen.");
      return;
    }
    last.expectedAssertion = text;
    assertionInput.value = "";
    saveState();
    showFeedback('Assertion „' + text + '“ an letzten Schritt angehängt.');
  });

  stopBtn.addEventListener("click", () => {
    state.status = "stopped";
    state.durationMs = Math.max(0, Date.now() - (state.startedAtEpochMs || Date.now()));
    saveState();
    render();
    showFeedback("Aufnahme beendet (" + state.events.length + " Schritte). Jetzt exportieren.");
  });

  dlTsBtn.addEventListener("click", () => {
    const bundle = buildSessionBundle();
    const res = generatePlaywrightTs(bundle);
    downloadFile(res.code, "text/plain;charset=utf-8", res.filename);
  });

  dlJsonBtn.addEventListener("click", () => {
    const bundle = buildSessionBundle();
    downloadFile(
      JSON.stringify(bundle, null, 2),
      "application/json",
      "session-" + bundle.sessionId + ".json"
    );
  });

  copyTsBtn.addEventListener("click", () => {
    const res = generatePlaywrightTs(buildSessionBundle());
    void copyContent(res.code, "Playwright-Code");
  });

  copyJsonBtn.addEventListener("click", () => {
    const json = JSON.stringify(buildSessionBundle(), null, 2);
    void copyContent(json, "session.json");
  });

  shareBtn.addEventListener("click", async () => {
    const bundle = buildSessionBundle();
    const ts = generatePlaywrightTs(bundle);
    const jsonText = JSON.stringify(bundle, null, 2);
    try {
      const files = [
        new File([ts.code], ts.filename, { type: "text/plain" }),
        new File([jsonText], "session-" + bundle.sessionId + ".json", { type: "application/json" }),
      ];
      if (navigator.canShare && navigator.canShare({ files })) {
        await navigator.share({ files, title: "VoiceTest " + bundle.sessionId });
        showFeedback("Über iPadOS Teilen-Menü gesendet.");
        return;
      }
    } catch {}
    try {
      await navigator.share({ title: ts.filename, text: ts.code });
    } catch {}
  });

  newBtn.addEventListener("click", () => {
    state = {
      status: "idle",
      sessionId: null,
      recordedAt: null,
      startedAtEpochMs: null,
      durationMs: 0,
      startUrl: window.location.href,
      position: state.position || "bottom",
      minimized: false,
      events: [],
    };
    fallbackBox.hidden = true;
    feedbackLine.hidden = true;
    saveState();
    render();
  });

  posBtn.addEventListener("click", () => {
    state.position = state.position === "top" ? "bottom" : "top";
    saveState();
    applyPosition();
  });

  minBtn.addEventListener("click", () => {
    state.minimized = true;
    saveState();
    render();
  });

  expandBtn.addEventListener("click", () => {
    state.minimized = false;
    saveState();
    render();
  });

  closeBtn.addEventListener("click", () => {
    document.removeEventListener("click", onDocClick, true);
    document.removeEventListener("change", onDocChange, true);
    document.removeEventListener("submit", onDocSubmit, true);
    if (timerId) clearInterval(timerId);
    delete window.__voiceTestIpadApi;
    host.remove();
  });

  window.__voiceTestIpadApi = {
    show: () => {
      host.hidden = false;
      state.minimized = false;
      render();
    },
  };

  render();
  try {
    if (typeof completion === "function") completion("VoiceTest iPad Recorder gestartet");
  } catch {}
})();`;

  return fnBody.trim();
}

export function buildIpadBookmarkletUrl(): string {
  return `javascript:${encodeURIComponent(buildIpadRecorderInlineScript())}`;
}
