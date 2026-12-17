(() => {
  if (window.__voiceTestContentInitialized) {
    return;
  }
  window.__voiceTestContentInitialized = true;

  let isRecording = false;
  let recordJsErrors = true;
  let watchConfig = {
    enabled: true,
    rules: [],
    bufferSize: 3,
    showInPageToast: true,
  };
  let eventSequence = 0;
  let jsErrorCountInTab = 0;
  let watchToastState = null;
  let watchToastTimerId = null;

  function isStandaloneReviewPage() {
    return Boolean(
      document.querySelector('meta[name="voicetest-review"][content="standalone-v1"]') &&
        document.getElementById("voicetest-export-data")
    );
  }

  function getMatchedWatchRule() {
    if (isRecording || isStandaloneReviewPage()) return null;
    const matcher = globalThis.RecordAndPlayWatchlist;
    if (!matcher || typeof matcher.findMatchingWatchRule !== "function") return null;
    return matcher.findMatchingWatchRule(window.location.href, watchConfig);
  }

  function isWatchedCurrentPage() {
    return Boolean(getMatchedWatchRule());
  }

  function isOverlayEvent(event) {
    try {
      if (typeof event.composedPath === "function") {
        const path = event.composedPath();
        for (const node of path) {
          if (node instanceof Element && node.hasAttribute("data-recordandplay-overlay")) {
            return true;
          }
        }
      }
      if (event.target instanceof Element && event.target.closest("[data-recordandplay-overlay]")) {
        return true;
      }
    } catch {
      // Ignore path inspection errors
    }
    return false;
  }

  function syncJsErrorCaptureBridge() {
    const enabled = Boolean(
      !isStandaloneReviewPage() && ((isRecording && recordJsErrors) || isWatchedCurrentPage())
    );
    try {
      if (document.documentElement) {
        document.documentElement.dataset.recordandplayJsErrors = enabled ? "1" : "0";
      }
    } catch {
      // Ignore DOM dataset errors
    }
    try {
      window.postMessage(
        {
          source: "recordandplay-content",
          type: "SET_JS_ERROR_CAPTURE",
          enabled,
        },
        "*"
      );
    } catch {
      // Ignore postMessage errors
    }
  }

  function syncRecordingFlag(state) {
    const wasRecording = isRecording;
    isRecording = state?.status === "recording" && !isStandaloneReviewPage();
    recordJsErrors = state?.recordJsErrors !== false;
    if (isRecording && !wasRecording) {
      jsErrorCountInTab = 0;
    } else if (!isRecording && wasRecording) {
      jsErrorCountInTab = 0;
    }
    syncJsErrorCaptureBridge();
  }

  function syncWatchConfig(nextConfig) {
    if (nextConfig && typeof nextConfig === "object") {
      watchConfig = {
        enabled: nextConfig.enabled !== false,
        rules: Array.isArray(nextConfig.rules) ? nextConfig.rules : [],
        bufferSize: Number(nextConfig.bufferSize) || 3,
        showInPageToast: nextConfig.showInPageToast !== false,
      };
    }
    syncJsErrorCaptureBridge();
  }

  chrome.storage.local.get(["recordingState", "watchConfig"], (result) => {
    syncWatchConfig(result.watchConfig);
    syncRecordingFlag(result.recordingState);
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    if (changes.watchConfig) {
      syncWatchConfig(changes.watchConfig.newValue);
    }
    if (changes.recordingState) {
      syncRecordingFlag(changes.recordingState.newValue);
    }
  });

  window.addEventListener("popstate", syncJsErrorCaptureBridge);
  window.addEventListener("hashchange", syncJsErrorCaptureBridge);

  function truncate(str, maxLen) {
    if (!str) return "";
    const normalized = String(str).replace(/\s+/g, " ").trim();
    if (normalized.length <= maxLen) return normalized;
    return `${normalized.slice(0, maxLen - 1)}…`;
  }

  function sanitizeOuterHtml(el, isPassword) {
    let html = el.outerHTML || "";
    if (isPassword) {
      html = html.replace(/value\s*=\s*(['"]).*?\1/gi, 'value="***MASKED***"');
    }
    return truncate(html, 300);
  }

  function escapeCssIdent(value) {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
      return CSS.escape(value);
    }
    return String(value).replace(/([^\w-])/g, "\\$1");
  }

  function buildCssSelector(el) {
    if (!(el instanceof Element)) return "";
    const testId =
      el.getAttribute("data-testid") ||
      el.getAttribute("data-test-id") ||
      el.getAttribute("data-test");
    if (testId) {
      return `[data-testid="${testId.replace(/"/g, '\\"')}"]`;
    }
    if (el.id) {
      return `#${escapeCssIdent(el.id)}`;
    }
    const nameAttr = el.getAttribute("name");
    if (nameAttr) {
      const tag = el.tagName.toLowerCase();
      return `${tag}[name="${nameAttr.replace(/"/g, '\\"')}"]`;
    }

    const parts = [];
    let current = el;
    let depth = 0;
    while (current && current.nodeType === Node.ELEMENT_NODE && depth < 5) {
      let part = current.tagName.toLowerCase();
      if (current.id) {
        parts.unshift(`#${escapeCssIdent(current.id)}`);
        break;
      }
      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(
          (child) => child.tagName === current.tagName
        );
        if (siblings.length > 1) {
          const index = siblings.indexOf(current) + 1;
          part += `:nth-of-type(${index})`;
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
    const interactiveAncestor = rawTarget.closest(
      'button, a, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [data-testid], input, select, textarea, label'
    );
    return interactiveAncestor || rawTarget;
  }

  function isPasswordField(el) {
    if (!(el instanceof HTMLInputElement)) return false;
    return (el.type || "").toLowerCase() === "password";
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
      return selected ? `${el.value} (${selected.text})` : el.value ?? "";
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
    const ariaLabel = el.getAttribute("aria-label") || null;
    const placeholder = el.getAttribute("placeholder") || null;
    const role = el.getAttribute("role") || null;
    const rawText =
      el instanceof HTMLInputElement && (el.type === "submit" || el.type === "button")
        ? el.value
        : el.innerText || el.textContent || "";

    return {
      tagName: el.tagName.toLowerCase(),
      id: el.id || null,
      name: el.getAttribute("name") || null,
      dataTestId,
      ariaLabel,
      placeholder,
      role,
      inputType: el instanceof HTMLInputElement ? (el.type || "text").toLowerCase() : null,
      innerText: isPassword ? "" : truncate(rawText, 100),
      cssSelector: buildCssSelector(el),
      outerHTML: sanitizeOuterHtml(el, isPassword),
    };
  }

  let lastPreCaptureSentMs = 0;

  function emitPreCapture() {
    const watched = !isRecording && isWatchedCurrentPage();
    if (!isRecording && !watched) return;
    const now = Date.now();
    if (now - lastPreCaptureSentMs < 220) return;
    lastPreCaptureSentMs = now;
    try {
      chrome.runtime.sendMessage(
        {
          type: isRecording ? "PRE_CAPTURE_SCREENSHOT" : "WATCH_PRE_CAPTURE",
          preCaptureEpochMs: now,
          url: window.location.href,
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } catch {
      // Ignore messaging errors if extension context invalidated
    }
  }

  function isIgnoredClickTarget(target) {
    return (
      (target instanceof HTMLInputElement &&
        !["button", "submit", "reset", "checkbox", "radio"].includes((target.type || "").toLowerCase())) ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    );
  }

  function emitEvent(eventType, targetEl, explicitValue = null) {
    if (!(targetEl instanceof Element)) return;
    if (targetEl.closest("[data-recordandplay-overlay]")) return;

    const matchedRule = !isRecording ? getMatchedWatchRule() : null;
    if (!isRecording && !matchedRule) return;

    eventSequence += 1;
    const eventId = `${isRecording ? "evt" : "wevt"}_${Date.now()}_${eventSequence}_${Math.random().toString(36).slice(2, 7)}`;
    const value = explicitValue !== null ? explicitValue : extractElementValue(targetEl);

    try {
      chrome.runtime.sendMessage(
        {
          type: isRecording ? "RECORD_DOM_EVENT" : "WATCH_BUFFER_EVENT",
          payload: {
            eventId,
            clientEpochMs: Date.now(),
            eventType,
            url: window.location.href,
            matchedRule: matchedRule?.pattern || null,
            value,
            elementMeta: buildElementMeta(targetEl),
          },
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } catch {
      // Ignore messaging errors
    }
  }

  document.addEventListener(
    "pointerdown",
    (event) => {
      if (isOverlayEvent(event)) return;
      if (!isRecording && !isWatchedCurrentPage()) return;
      if (typeof event.button === "number" && event.button !== 0 && event.pointerType === "mouse") {
        return;
      }
      const target = resolveSemanticTarget(event.target);
      if (!target || isIgnoredClickTarget(target)) return;
      emitPreCapture();
    },
    true
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (isOverlayEvent(event)) return;
      if ((!isRecording && !isWatchedCurrentPage()) || event.repeat) return;
      if (event.key === "Enter") {
        emitPreCapture();
        return;
      }
      if (event.key === " " || event.code === "Space") {
        const target = resolveSemanticTarget(event.target);
        if (target && !isIgnoredClickTarget(target)) {
          emitPreCapture();
        }
      }
    },
    true
  );

  document.addEventListener(
    "click",
    (event) => {
      if (isOverlayEvent(event)) return;
      if (!isRecording && !isWatchedCurrentPage()) return;
      const target = resolveSemanticTarget(event.target);
      if (!target || isIgnoredClickTarget(target)) {
        return;
      }

      emitEvent("click", target, null);
    },
    true
  );

  document.addEventListener(
    "change",
    (event) => {
      if (isOverlayEvent(event)) return;
      if (!isRecording && !isWatchedCurrentPage()) return;
      const target = event.target;
      if (
        !(target instanceof HTMLInputElement) &&
        !(target instanceof HTMLSelectElement) &&
        !(target instanceof HTMLTextAreaElement)
      ) {
        return;
      }
      emitEvent("change", target);
    },
    true
  );

  document.addEventListener(
    "submit",
    (event) => {
      if (isOverlayEvent(event)) return;
      if (!isRecording && !isWatchedCurrentPage()) return;
      const form = event.target instanceof HTMLFormElement ? event.target : null;
      if (!form) return;
      emitEvent("submit", form, null);
    },
    true
  );

  function isSensitiveDomField(el) {
    if (el instanceof HTMLInputElement) {
      const type = (el.type || "").toLowerCase();
      if (type === "password") return true;
    }
    const auto = (el.getAttribute("autocomplete") || "").toLowerCase();
    if (auto.includes("password") || auto.startsWith("cc-")) {
      return true;
    }
    if (el.hasAttribute("data-sensitive") || el.hasAttribute("data-mask")) {
      return true;
    }
    return false;
  }

  function captureSanitizedDomSnapshot() {
    try {
      const docEl = document.documentElement;
      if (!docEl) return null;

      const liveFields = Array.from(document.querySelectorAll("input, textarea, select")).filter(
        (el) => !el.closest("[data-recordandplay-overlay]")
      );
      const clone = docEl.cloneNode(true);
      clone.removeAttribute("data-recordandplay-js-errors");
      clone.querySelectorAll("[data-recordandplay-overlay]").forEach((node) => node.remove());

      const cloneFields = Array.from(clone.querySelectorAll("input, textarea, select"));
      const pairCount = Math.min(liveFields.length, cloneFields.length);

      for (let i = 0; i < pairCount; i += 1) {
        const live = liveFields[i];
        const cl = cloneFields[i];
        const sensitive = isSensitiveDomField(live);

        if (live instanceof HTMLInputElement && cl instanceof HTMLInputElement) {
          const type = (live.type || "").toLowerCase();
          if (type === "checkbox" || type === "radio") {
            if (live.checked) cl.setAttribute("checked", "checked");
            else cl.removeAttribute("checked");
          } else if (type !== "file") {
            cl.setAttribute("value", sensitive ? "***MASKED***" : live.value ?? "");
          }
          if (sensitive) {
            cl.setAttribute("data-masked-by", "RecordAndPlay");
          }
        } else if (live instanceof HTMLTextAreaElement && cl instanceof HTMLTextAreaElement) {
          cl.textContent = sensitive ? "***MASKED***" : live.value ?? "";
        } else if (live instanceof HTMLSelectElement && cl instanceof HTMLSelectElement) {
          const liveOpts = live.options;
          const clOpts = cl.options;
          for (let j = 0; j < Math.min(liveOpts.length, clOpts.length); j += 1) {
            if (liveOpts[j].selected) clOpts[j].setAttribute("selected", "selected");
            else clOpts[j].removeAttribute("selected");
          }
        }
      }

      const nodeCount = clone.querySelectorAll("*").length;
      const doctypeStr = document.doctype ? `<!doctype ${document.doctype.name}>\n` : "<!doctype html>\n";
      let html = `${doctypeStr}${clone.outerHTML}`;
      const MAX_CHARS = 1500000;
      let truncated = false;
      if (html.length > MAX_CHARS) {
        html = `${html.slice(0, MAX_CHARS)}\n<!-- [DOM-Snapshot bei 1,5 MB gekürzt] -->`;
        truncated = true;
      }

      return {
        capturedAt: new Date().toISOString(),
        title: document.title || "",
        url: window.location.href,
        nodeCount,
        truncated,
        html,
      };
    } catch {
      return null;
    }
  }

  function removeWatchToast() {
    if (watchToastTimerId) {
      clearTimeout(watchToastTimerId);
      watchToastTimerId = null;
    }
    const existing = document.querySelector("[data-recordandplay-overlay]");
    if (existing) existing.remove();
    watchToastState = null;
  }

  function scheduleWatchToastAutoDismiss() {
    if (watchToastTimerId) {
      clearTimeout(watchToastTimerId);
    }
    watchToastTimerId = setTimeout(() => {
      removeWatchToast();
    }, 22000);
  }

  function formatToastLocation(err) {
    if (!err) return "";
    const src = err.source ? String(err.source).split("/").pop() || err.source : "";
    if (src && typeof err.lineno === "number") {
      return typeof err.colno === "number" ? `${src}:${err.lineno}:${err.colno}` : `${src}:${err.lineno}`;
    }
    return src || "";
  }

  function getToastKindLabel(kind) {
    if (kind === "unhandled-rejection") return "Promise Rejection";
    if (kind === "console-error") return "console.error";
    return "Laufzeitfehler";
  }

  function showWatchErrorToast(info) {
    if (!document.documentElement) return;

    watchToastState = info;
    let host = document.querySelector("[data-recordandplay-overlay]");
    let shadow = host?.shadowRoot;

    if (!host) {
      host = document.createElement("div");
      host.setAttribute("data-recordandplay-overlay", "1");
      host.style.cssText =
        "position:fixed;right:20px;bottom:20px;z-index:2147483647;max-width:380px;width:calc(100vw - 40px);pointer-events:none;";
      shadow = host.attachShadow({ mode: "open" });
      document.documentElement.appendChild(host);
    }

    const err = info.errorMeta || {};
    const kindLabel = getToastKindLabel(err.kind);
    const loc = formatToastLocation(err);
    const count = Number(info.errorCount || 1);
    const stepsCount = Number(info.priorStepCount || 0);
    const titleText =
      count > 1 ? `${count} JavaScript-Fehler erkannt` : "JavaScript-Fehler erkannt";
    const stepText =
      stepsCount === 1
        ? "1 Vorschritt"
        : `${stepsCount} Vorschritte`;
    const metaParts = [stepText];
    if (info.hasDomSnapshot) metaParts.push("DOM-Snapshot gesichert");

    const escToast = (s) =>
      String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
        .toast {
          pointer-events: auto;
          background: #ffffff;
          color: #0f172a;
          border: 1px solid #fecaca;
          border-radius: 12px;
          box-shadow: 0 14px 34px rgba(15, 23, 42, 0.18);
          padding: 13px 15px;
        }
        .head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }
        .head-left {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;
          font-weight: 700;
          color: #991b1b;
        }
        .close-btn {
          background: transparent;
          border: none;
          color: #64748b;
          font-size: 16px;
          line-height: 1;
          padding: 2px 6px;
          border-radius: 6px;
          cursor: pointer;
        }
        .close-btn:hover { background: #f1f5f9; color: #0f172a; }
        .sub {
          margin-top: 6px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 11px;
          color: #b91c1c;
          word-break: break-all;
        }
        .msg {
          margin-top: 4px;
          font-size: 12px;
          line-height: 1.4;
          color: #0f172a;
          display: -webkit-box;
          -webkit-line-clamp: 3;
          -webkit-box-orient: vertical;
          overflow: hidden;
          word-break: break-word;
        }
        .meta {
          margin-top: 8px;
          font-size: 11px;
          color: #64748b;
        }
        .actions {
          margin-top: 11px;
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .btn-primary {
          flex: 1;
          padding: 7px 12px;
          border-radius: 8px;
          border: none;
          background: #4f46e5;
          color: #ffffff;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }
        .btn-primary:hover { background: #4338ca; }
        .btn-secondary {
          padding: 7px 11px;
          border-radius: 8px;
          border: 1px solid #cbd5e1;
          background: #ffffff;
          color: #334155;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }
        .btn-secondary:hover { background: #f8fafc; }
      </style>
      <div class="toast" role="alert" aria-live="polite">
        <div class="head">
          <div class="head-left">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
              <path d="M12 9v4"/>
              <path d="M12 17h.01"/>
            </svg>
            <span>${escToast(titleText)}</span>
          </div>
          <button type="button" class="close-btn" data-toast-action="close" aria-label="Schließen">&times;</button>
        </div>
        <div class="sub">${escToast(kindLabel)}${loc ? ` · ${escToast(loc)}` : ""}</div>
        <div class="msg">${escToast(err.message || "Unbekannter JavaScript-Fehler")}</div>
        <div class="meta">${escToast(metaParts.join(" · "))}</div>
        <div class="actions">
          <button type="button" class="btn-primary" data-toast-action="open">Vorfall öffnen</button>
          <button type="button" class="btn-secondary" data-toast-action="close">Ausblenden</button>
        </div>
      </div>
    `;

    const cardEl = shadow.querySelector(".toast");
    if (cardEl) {
      cardEl.addEventListener("mouseenter", () => {
        if (watchToastTimerId) {
          clearTimeout(watchToastTimerId);
          watchToastTimerId = null;
        }
      });
      cardEl.addEventListener("mouseleave", scheduleWatchToastAutoDismiss);
    }

    shadow.querySelectorAll('[data-toast-action="close"]').forEach((btn) => {
      btn.addEventListener("click", removeWatchToast);
    });
    const openBtn = shadow.querySelector('[data-toast-action="open"]');
    if (openBtn) {
      openBtn.addEventListener("click", () => {
        const targetId = watchToastState?.incidentId;
        removeWatchToast();
        try {
          chrome.runtime.sendMessage(
            { type: "OPEN_WATCH_INCIDENT", incidentId: targetId },
            () => {
              void chrome.runtime.lastError;
            }
          );
        } catch {
          // Ignore messaging errors
        }
      });
    }

    scheduleWatchToastAutoDismiss();
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== "recordandplay-page-monitor" || msg.type !== "PAGE_JS_ERROR") {
      return;
    }
    if (isStandaloneReviewPage()) return;

    const manualActive = Boolean(isRecording && recordJsErrors);
    const matchedRule = !isRecording ? getMatchedWatchRule() : null;
    if (!manualActive && !matchedRule) return;
    if (jsErrorCountInTab >= 50) return;

    const p = msg.payload || {};
    jsErrorCountInTab += 1;
    eventSequence += 1;
    const prefix = manualActive ? "err" : "werr";
    const eventId = `${prefix}_${Date.now()}_${eventSequence}_${Math.random().toString(36).slice(2, 7)}`;
    const errorMeta = {
      kind: p.kind || "runtime-error",
      message: String(p.message || "Unbekannter JavaScript-Fehler"),
      source: p.source || null,
      lineno: typeof p.lineno === "number" ? p.lineno : null,
      colno: typeof p.colno === "number" ? p.colno : null,
      stack: p.stack || null,
    };

    const domSnapshot = captureSanitizedDomSnapshot();

    if (manualActive) {
      try {
        chrome.runtime.sendMessage(
          {
            type: "RECORD_JS_ERROR",
            payload: {
              eventId,
              clientEpochMs: Number(p.clientEpochMs) || Date.now(),
              url: p.url || window.location.href,
              errorMeta,
              domSnapshot,
            },
          },
          () => {
            void chrome.runtime.lastError;
          }
        );
      } catch {
        // Ignore messaging errors if extension context invalidated
      }
      return;
    }

    try {
      chrome.runtime.sendMessage(
        {
          type: "WATCH_JS_ERROR",
          payload: {
            eventId,
            clientEpochMs: Number(p.clientEpochMs) || Date.now(),
            url: p.url || window.location.href,
            matchedRule: matchedRule?.pattern || null,
            errorMeta,
            domSnapshot,
          },
        },
        (res) => {
          void chrome.runtime.lastError;
          if (res?.ok && res.incidentId && res.showInPageToast !== false) {
            showWatchErrorToast({
              incidentId: res.incidentId,
              errorMeta,
              errorCount: res.errorCount || 1,
              priorStepCount: res.priorStepCount || 0,
              hasDomSnapshot: Boolean(res.hasDomSnapshot || domSnapshot),
            });
          }
        }
      );
    } catch {
      // Ignore messaging errors
    }
  });

  // ---------------- Live In-Browser Replay Runner ----------------

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isElementVisible(el) {
    if (!(el instanceof Element)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0 || el.getClientRects().length > 0;
  }

  function isLikelyDynamicId(id) {
    return /\d{4,}|^[0-9a-f]{8}-[0-9a-f]{4}/i.test(id || "");
  }

  function normalizeText(str) {
    return String(str || "").replace(/\s+/g, " ").trim();
  }

  function findElementByMeta(meta = {}) {
    // 1. data-testid variants
    if (meta.dataTestId) {
      const escaped = CSS.escape(meta.dataTestId);
      const found =
        document.querySelector(`[data-testid="${escaped}"]`) ||
        document.querySelector(`[data-test-id="${escaped}"]`) ||
        document.querySelector(`[data-test="${escaped}"]`);
      if (found && isElementVisible(found)) {
        return { element: found, usedLocator: `[data-testid="${meta.dataTestId}"]` };
      }
    }

    // 2. aria-label
    if (meta.ariaLabel) {
      const escaped = CSS.escape(meta.ariaLabel);
      const found = document.querySelector(`[aria-label="${escaped}"]`);
      if (found && isElementVisible(found)) {
        return { element: found, usedLocator: `[aria-label="${meta.ariaLabel}"]` };
      }
    }

    // 3. Role + innerText for buttons and links
    const targetText = normalizeText(meta.innerText);
    if (
      targetText &&
      (meta.tagName === "button" || meta.role === "button" || meta.tagName === "a")
    ) {
      const selector =
        meta.tagName === "a" ? "a" : 'button, [role="button"], input[type="submit"], input[type="button"]';
      const candidates = Array.from(document.querySelectorAll(selector)).filter(isElementVisible);
      const exact = candidates.find((el) => {
        const txt = normalizeText(el.value || el.innerText || el.textContent);
        return txt === targetText;
      });
      if (exact) {
        return { element: exact, usedLocator: `${meta.tagName || "role"}:"${targetText}"` };
      }
      const partial = candidates.find((el) => {
        const txt = normalizeText(el.value || el.innerText || el.textContent).toLowerCase();
        return txt.includes(targetText.toLowerCase());
      });
      if (partial) {
        return { element: partial, usedLocator: `${meta.tagName || "role"}~"${targetText}"` };
      }
    }

    // 4. placeholder
    if (meta.placeholder) {
      const found = document.querySelector(`[placeholder="${CSS.escape(meta.placeholder)}"]`);
      if (found && isElementVisible(found)) {
        return { element: found, usedLocator: `[placeholder="${meta.placeholder}"]` };
      }
    }

    // 5. stable id
    if (meta.id && !isLikelyDynamicId(meta.id)) {
      const found = document.getElementById(meta.id);
      if (found && isElementVisible(found)) {
        return { element: found, usedLocator: `#${meta.id}` };
      }
    }

    // 6. name attribute
    if (meta.name) {
      const tag = meta.tagName || "*";
      const found = document.querySelector(`${tag}[name="${CSS.escape(meta.name)}"]`);
      if (found && isElementVisible(found)) {
        return { element: found, usedLocator: `${tag}[name="${meta.name}"]` };
      }
    }

    // 7. text fallback
    if (targetText && targetText.length <= 60) {
      const all = Array.from(
        document.querySelectorAll("button, a, label, span, div, li, p, h1, h2, h3")
      ).filter(isElementVisible);
      const match = all.find((el) => normalizeText(el.innerText) === targetText);
      if (match) {
        return { element: match, usedLocator: `text="${targetText}"` };
      }
    }

    // 8. cssSelector fallback
    if (meta.cssSelector) {
      try {
        const found = document.querySelector(meta.cssSelector);
        if (found && isElementVisible(found)) {
          return { element: found, usedLocator: meta.cssSelector };
        }
      } catch {
        // Invalid selector fallback ignored
      }
    }

    return null;
  }

  async function waitForElement(meta, timeoutMs = 6000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() <= deadline) {
      const res = findElementByMeta(meta);
      if (res) return res;
      await sleep(120);
    }
    return null;
  }

  function highlightElement(el, color = "#4f46e5", persistUntilBlur = false) {
    const prevOutline = el.style.outline;
    const prevOffset = el.style.outlineOffset;
    el.style.outline = `3px solid ${color}`;
    el.style.outlineOffset = "2px";

    const cleanup = () => {
      el.style.outline = prevOutline;
      el.style.outlineOffset = prevOffset;
    };

    if (persistUntilBlur) {
      el.addEventListener("input", cleanup, { once: true });
      el.addEventListener("blur", cleanup, { once: true });
      setTimeout(cleanup, 30000);
    } else {
      setTimeout(cleanup, 750);
    }
  }

  function setNativeValue(el, value) {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (descriptor && typeof descriptor.set === "function") {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  async function waitForVisibleText(expectedText, timeoutMs = 6000) {
    const needle = normalizeText(expectedText);
    if (!needle) return true;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() <= deadline) {
      const bodyText = normalizeText(document.body?.innerText || "");
      if (bodyText.toLowerCase().includes(needle.toLowerCase())) {
        return true;
      }
      await sleep(150);
    }
    return false;
  }

  async function executeReplayStep(stepPayload) {
    const {
      event,
      effectiveValue,
      pauseOnly,
      assertions = [],
      timeoutMs = 6000,
    } = stepPayload;

    const match = await waitForElement(event.elementMeta || {}, timeoutMs);
    if (!match) {
      return {
        ok: false,
        error: `Element nicht gefunden nach ${timeoutMs} ms (${event.elementMeta?.cssSelector || event.elementMeta?.tagName || "unbekannt"}).`,
      };
    }

    const { element, usedLocator } = match;
    element.scrollIntoView({ behavior: "smooth", block: "center" });

    if (pauseOnly) {
      highlightElement(element, "#d97706", true);
      if (typeof element.focus === "function") {
        element.focus();
      }
      return { ok: true, paused: true, usedLocator };
    }

    highlightElement(element, "#4f46e5", false);

    if (event.eventType === "click") {
      if (typeof element.focus === "function") element.focus();
      element.click();
    } else if (event.eventType === "change" || event.eventType === "input") {
      const meta = event.elementMeta || {};
      if (element instanceof HTMLSelectElement) {
        const rawVal = String(effectiveValue ?? "").split(" (")[0];
        const optionMatch = Array.from(element.options).find(
          (opt) => opt.value === rawVal || normalizeText(opt.text) === normalizeText(rawVal)
        );
        if (optionMatch) {
          element.value = optionMatch.value;
          element.dispatchEvent(new Event("change", { bubbles: true }));
        } else {
          return {
            ok: false,
            usedLocator,
            error: `Select-Option '${rawVal}' nicht vorhanden.`,
          };
        }
      } else if (
        element instanceof HTMLInputElement &&
        (meta.inputType === "checkbox" || meta.inputType === "radio")
      ) {
        const shouldCheck = effectiveValue !== "unchecked";
        if (element.checked !== shouldCheck) {
          element.click();
        }
      } else if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
        if (typeof element.focus === "function") element.focus();
        setNativeValue(element, String(effectiveValue ?? ""));
      }
    } else if (event.eventType === "submit") {
      if (element instanceof HTMLFormElement) {
        if (typeof element.requestSubmit === "function") {
          element.requestSubmit();
        } else {
          element.submit();
        }
      }
    }

    for (const assertionText of assertions) {
      const found = await waitForVisibleText(assertionText, timeoutMs);
      if (!found) {
        return {
          ok: false,
          usedLocator,
          error: `Assertion fehlgeschlagen: Text "${assertionText}" wurde innerhalb von ${timeoutMs} ms nicht sichtbar.`,
        };
      }
    }

    return { ok: true, paused: false, usedLocator };
  }

  if (isStandaloneReviewPage()) {
    const postToStandalonePage = (type, payload = {}) => {
      window.postMessage(
        {
          source: "voicetest-extension-bridge",
          type,
          ...payload,
        },
        "*"
      );
    };

    window.addEventListener("message", (event) => {
      if (event.source !== window) return;
      const msg = event.data;
      if (!msg || msg.source !== "voicetest-standalone-review") return;
      const requestId = msg.requestId || null;

      if (msg.type === "VOICETEST_BRIDGE_PING") {
        let version = "";
        try {
          version = chrome.runtime.getManifest()?.version || "";
        } catch {
          version = "";
        }
        postToStandalonePage("VOICETEST_BRIDGE_PONG", { requestId, version });
        return;
      }

      const forwardAction = (runtimeMessage) => {
        try {
          chrome.runtime.sendMessage(runtimeMessage, (res) => {
            const errMsg = chrome.runtime.lastError?.message;
            postToStandalonePage("VOICETEST_BRIDGE_RESPONSE", {
              requestId,
              response: errMsg ? { ok: false, error: errMsg } : res,
            });
          });
        } catch (err) {
          postToStandalonePage("VOICETEST_BRIDGE_RESPONSE", {
            requestId,
            response: { ok: false, error: err?.message || "Extension nicht erreichbar." },
          });
        }
      };

      if (msg.type === "VOICETEST_BRIDGE_START_REPLAY") {
        forwardAction({ type: "START_REPLAY", payload: msg.payload });
      } else if (msg.type === "VOICETEST_BRIDGE_RESUME_REPLAY") {
        forwardAction({ type: "RESUME_REPLAY" });
      } else if (msg.type === "VOICETEST_BRIDGE_ABORT_REPLAY") {
        forwardAction({ type: "ABORT_REPLAY" });
      } else if (msg.type === "VOICETEST_BRIDGE_FOCUS_TAB") {
        forwardAction({ type: "FOCUS_REPLAY_TAB" });
      }
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "WATCH_URL_CHANGED") {
      syncJsErrorCaptureBridge();
      return false;
    }

    if (message?.type === "CAPTURE_DOM_SNAPSHOT") {
      sendResponse({ ok: true, domSnapshot: captureSanitizedDomSnapshot() });
      return false;
    }

    if (message?.type === "REPLAY_STATE_UPDATE" && isStandaloneReviewPage()) {
      window.postMessage(
        {
          source: "voicetest-extension-bridge",
          type: "REPLAY_STATE_UPDATE",
          replayState: message.replayState,
        },
        "*"
      );
      return false;
    }

    if (message?.type === "REPLAY_PING") {
      sendResponse({ ok: true, url: window.location.href });
      return false;
    }

    if (message?.type === "REPLAY_VERIFY_ASSERTIONS") {
      const { assertions = [], timeoutMs = 6000 } = message.payload || {};
      (async () => {
        for (const text of assertions) {
          const found = await waitForVisibleText(text, timeoutMs);
          if (!found) {
            return {
              ok: false,
              error: `Assertion fehlgeschlagen: Text "${text}" nicht sichtbar.`,
            };
          }
        }
        return { ok: true };
      })()
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (message?.type === "REPLAY_EXECUTE_STEP") {
      executeReplayStep(message.payload)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err?.message || "Replay-Schrittfehler." }));
      return true;
    }

    return false;
  });
})();
