(() => {
  if (window.__recordAndPlayPageMonitor) {
    return;
  }
  window.__recordAndPlayPageMonitor = true;

  let captureEnabled = null;
  const recentKeys = new Map();
  const DEDUP_WINDOW_MS = 1200;

  function isCaptureActive() {
    if (captureEnabled !== null) {
      return captureEnabled;
    }
    try {
      return document.documentElement?.dataset?.recordandplayJsErrors === "1";
    } catch {
      return false;
    }
  }

  function truncate(str, maxLen) {
    if (!str) return "";
    const text = String(str).trim();
    if (text.length <= maxLen) return text;
    return `${text.slice(0, maxLen - 1)}…`;
  }

  function serializeArg(value) {
    if (value instanceof Error) {
      return value.message ? `${value.name || "Error"}: ${value.message}` : String(value);
    }
    if (typeof value === "string") return value;
    if (
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null ||
      value === undefined
    ) {
      return String(value);
    }
    try {
      return JSON.stringify(value);
    } catch {
      try {
        return Object.prototype.toString.call(value);
      } catch {
        return "[Unserialisierbar]";
      }
    }
  }

  function emitError(kind, message, source, lineno, colno, stack) {
    if (!isCaptureActive()) return;

    const cleanMsg = truncate(message || "Unbekannter JavaScript-Fehler", 500);
    if (!cleanMsg) return;

    const now = Date.now();
    const dedupKey = `${kind}|${cleanMsg}`;
    const lastAt = recentKeys.get(dedupKey);
    if (lastAt && now - lastAt < DEDUP_WINDOW_MS) {
      return;
    }
    recentKeys.set(dedupKey, now);
    if (recentKeys.size > 40) {
      for (const [k, ts] of recentKeys.entries()) {
        if (now - ts > 10000) recentKeys.delete(k);
      }
    }

    try {
      window.postMessage(
        {
          source: "recordandplay-page-monitor",
          type: "PAGE_JS_ERROR",
          payload: {
            kind,
            message: cleanMsg,
            source: truncate(source || "", 260) || null,
            lineno: typeof lineno === "number" && Number.isFinite(lineno) ? lineno : null,
            colno: typeof colno === "number" && Number.isFinite(colno) ? colno : null,
            stack: truncate(stack || "", 2000) || null,
            url: window.location.href,
            clientEpochMs: now,
          },
        },
        "*"
      );
    } catch {
      // Ignore postMessage failures on restricted contexts
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== "recordandplay-content") return;
    if (msg.type === "SET_JS_ERROR_CAPTURE") {
      captureEnabled = Boolean(msg.enabled);
    }
  });

  window.addEventListener(
    "error",
    (event) => {
      if (!isCaptureActive()) return;
      const isJsErrorEvent =
        (typeof ErrorEvent !== "undefined" && event instanceof ErrorEvent) ||
        Boolean(event?.error) ||
        Boolean(event?.message);
      if (!isJsErrorEvent) return;

      const errObj = event.error;
      const msg =
        event.message ||
        (errObj instanceof Error ? `${errObj.name}: ${errObj.message}` : serializeArg(errObj));
      const stack = errObj instanceof Error && errObj.stack ? errObj.stack : "";
      emitError(
        "runtime-error",
        msg,
        event.filename || "",
        typeof event.lineno === "number" ? event.lineno : null,
        typeof event.colno === "number" ? event.colno : null,
        stack
      );
    },
    true
  );

  window.addEventListener("unhandledrejection", (event) => {
    if (!isCaptureActive()) return;
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? `${reason.name || "Error"}: ${reason.message}`
        : `Unhandled Promise Rejection: ${serializeArg(reason)}`;
    const stack = reason instanceof Error && reason.stack ? reason.stack : "";
    emitError("unhandled-rejection", msg, "", null, null, stack);
  });

  const origConsoleError = console.error;
  console.error = function (...args) {
    try {
      origConsoleError.apply(console, args);
    } finally {
      if (isCaptureActive() && args.length > 0) {
        const message = args.map((arg) => serializeArg(arg)).join(" ");
        const firstErr = args.find((arg) => arg instanceof Error);
        const stack = firstErr?.stack || "";
        emitError("console-error", message, "", null, null, stack);
      }
    }
  };
})();
