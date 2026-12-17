importScripts("watchlist-matcher.js");

const OFFSCREEN_DOCUMENT_PATH = "offscreen.html";
const DEFAULT_BACKEND_URL = "http://localhost:3000";
const MIN_CAPTURE_INTERVAL_MS = 520;
const POST_CAPTURE_DELAY_MS = 600;
const MAX_JS_ERRORS_PER_SESSION = 50;
const MIN_JS_ERROR_SCREENSHOT_INTERVAL_MS = 2000;
const MAX_WATCH_BUFFER_STEPS = 3;
const WATCH_INCIDENT_BURST_MS = 2500;
const MAX_WATCH_INCIDENTS = 6;
const WATCH_JS_ERROR_SCREENSHOT_COOLDOWN_MS = 1200;

let inMemoryLastBundle = null;
let lastCaptureEpochMs = 0;
let lastJsErrorShotEpochMs = 0;
let jsErrorCountInSession = 0;
let captureQueuePromise = Promise.resolve();
let stateWriteChain = Promise.resolve();
let watchWriteChain = Promise.resolve();
let isRecordingFast = null;
let preCaptureSlot = null;
let pendingPostCapture = null;
const pendingScreenshotAttachments = new Set();
let cachedWatchConfig = null;
const watchTabBuffers = new Map();

function getDefaultState() {
  return {
    status: "idle", // idle | recording | uploading | stopped | done
    sessionId: null,
    startedAtEpochMs: null,
    startUrl: null,
    backendUrl: DEFAULT_BACKEND_URL,
    recordAudio: false,
    recordJsErrors: true,
    micGranted: false,
    events: [],
    lastBundleMeta: null,
    hasBufferedBundle: false,
  };
}

function getDefaultWatchConfig() {
  return {
    enabled: true,
    showInPageToast: true,
    rules: [],
  };
}

function normalizeWatchConfig(raw) {
  const matcher = globalThis.RecordAndPlayWatchlist;
  const base = getDefaultWatchConfig();
  const input = raw && typeof raw === "object" ? raw : {};
  const seen = new Set();
  const rules = [];
  if (Array.isArray(input.rules)) {
    for (const item of input.rules) {
      const patternRaw = typeof item === "string" ? item : item?.pattern;
      const pattern = matcher
        ? matcher.normalizeWatchPattern(patternRaw)
        : String(patternRaw || "").trim();
      if (!pattern || seen.has(pattern.toLowerCase())) continue;
      seen.add(pattern.toLowerCase());
      rules.push({
        id:
          (typeof item === "object" && item?.id) ||
          `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        pattern,
        enabled: typeof item === "object" && typeof item?.enabled === "boolean" ? item.enabled : true,
        createdAt: (typeof item === "object" && item?.createdAt) || new Date().toISOString(),
      });
    }
  }
  return {
    enabled: typeof input.enabled === "boolean" ? input.enabled : base.enabled,
    showInPageToast:
      typeof input.showInPageToast === "boolean" ? input.showInPageToast : base.showInPageToast,
    rules,
  };
}

async function readWatchConfig() {
  const res = await chrome.storage.local.get(["watchConfig"]);
  const normalized = normalizeWatchConfig(res.watchConfig);
  cachedWatchConfig = normalized;
  return normalized;
}

async function writeWatchConfig(nextRaw) {
  const normalized = normalizeWatchConfig(nextRaw);
  cachedWatchConfig = normalized;
  await chrome.storage.local.set({ watchConfig: normalized });
  return normalized;
}

function getMatchedWatchRuleForUrl(url, watchConfig) {
  if (!watchConfig?.enabled || !url || !/^https?:/i.test(url)) return null;
  const matcher = globalThis.RecordAndPlayWatchlist;
  if (!matcher) return null;
  return matcher.findMatchingWatchRule(url, watchConfig);
}

async function readWatchIncidents() {
  const res = await chrome.storage.local.get(["watchIncidents"]);
  return Array.isArray(res.watchIncidents) ? res.watchIncidents : [];
}

async function writeWatchIncidents(incidents) {
  const trimmed = (Array.isArray(incidents) ? incidents : []).slice(0, MAX_WATCH_INCIDENTS);
  try {
    await chrome.storage.local.set({ watchIncidents: trimmed });
    return trimmed;
  } catch {
    // Quota fallback: keep fewer incidents or strip large DOM snapshots from older ones
    const shrunk = trimmed.slice(0, 3).map((inc, idx) =>
      idx === 0
        ? inc
        : {
            ...inc,
            events: (inc.events || []).map((evt) => ({
              ...evt,
              domSnapshot: null,
              screenshotDataUrl: null,
            })),
          }
    );
    try {
      await chrome.storage.local.set({ watchIncidents: shrunk });
      return shrunk;
    } catch {
      const latestOnly = trimmed.slice(0, 1);
      try {
        await chrome.storage.local.set({ watchIncidents: latestOnly });
        return latestOnly;
      } catch {
        return trimmed;
      }
    }
  }
}

function summarizeWatchIncident(inc) {
  const events = Array.isArray(inc?.events) ? inc.events : [];
  const errorEvents = events.filter((e) => e.eventType === "js-error");
  const lastError = errorEvents[errorEvents.length - 1] || null;
  const priorStepCount = events.filter((e) => e.eventType !== "js-error").length;
  const hasDomSnapshot = events.some((e) => Boolean(e.domSnapshot?.html));
  return {
    sessionId: inc.sessionId,
    recordedAt: inc.recordedAt,
    startUrl: inc.startUrl,
    matchedRule: inc.matchedRule || null,
    priorStepCount,
    errorCount: errorEvents.length,
    hasDomSnapshot,
    headline: lastError?.errorMeta?.message || "JavaScript-Fehler",
    errorKind: lastError?.errorMeta?.kind || "runtime-error",
  };
}

function getOrCreateWatchTabBuffer(tabId) {
  let buf = watchTabBuffers.get(tabId);
  if (!buf) {
    buf = {
      steps: [],
      pendingPromises: new Set(),
      preCaptureSlot: null,
      activeIncidentId: null,
      lastErrorEpochMs: 0,
      lastErrorShotEpochMs: 0,
    };
    watchTabBuffers.set(tabId, buf);
  }
  return buf;
}

async function ensureWatchScriptsOnTab(tabId, url) {
  if (tabId == null || !url || !/^https?:/i.test(url)) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["page-error-monitor.js"],
      world: "MAIN",
    });
  } catch {
    // Ignore restricted pages
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["watchlist-matcher.js", "content.js"],
    });
  } catch {
    // Ignore restricted pages
  }
}

async function syncBadgeForActiveTab(activeUrlOverride = null, activeTabIdOverride = null) {
  if (!chrome.action) return;
  try {
    const watchConfig = cachedWatchConfig || (await readWatchConfig());
    let targetUrl = activeUrlOverride;
    let targetTabId = activeTabIdOverride;
    if (!targetUrl || targetTabId == null) {
      const activeTab = await getActiveTab();
      if (!targetUrl) targetUrl = activeTab?.url || "";
      if (targetTabId == null) targetTabId = activeTab?.id ?? null;
    }
    if (getMatchedWatchRuleForUrl(targetUrl, watchConfig)) {
      const buf = targetTabId != null ? watchTabBuffers.get(targetTabId) : null;
      const stepCount = Math.min(MAX_WATCH_BUFFER_STEPS, buf?.steps?.length || 0);
      void chrome.action.setBadgeText({ text: stepCount > 0 ? `M:${stepCount}` : "MON" });
      void chrome.action.setBadgeBackgroundColor({ color: "#0284C7" });
      void chrome.action.setTitle?.({
        title: `RecordAndPlay — Überwacht (${stepCount}/${MAX_WATCH_BUFFER_STEPS} Schritte im Ringpuffer)`,
      });
    } else {
      void chrome.action.setBadgeText({ text: "" });
      void chrome.action.setTitle?.({ title: "RecordAndPlay" });
    }
  } catch {
    // Ignore badge errors
  }
}

function syncActionBadge(status, activeUrlOverride = null, activeTabIdOverride = null) {
  if (!chrome.action) return;
  try {
    if (status === "recording") {
      void chrome.action.setBadgeText({ text: "REC" });
      void chrome.action.setBadgeBackgroundColor({ color: "#DC2626" });
      void chrome.action.setTitle?.({ title: "RecordAndPlay — Aufnahme läuft" });
    } else {
      void syncBadgeForActiveTab(activeUrlOverride, activeTabIdOverride);
    }
  } catch {
    // Ignore badge API errors
  }
}

chrome.runtime.onStartup?.addListener(() => {
  Promise.all([readState(), readWatchConfig()])
    .then(([s]) => syncActionBadge(s.status))
    .catch(() => {});
});

chrome.runtime.onInstalled?.addListener((details) => {
  Promise.all([readState(), readWatchConfig()])
    .then(([s]) => syncActionBadge(s.status))
    .catch(() => {});
  if (details?.reason === "install") {
    chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html"), active: true }).catch(() => {});
  }
});

chrome.tabs?.onRemoved.addListener((tabId) => {
  watchTabBuffers.delete(tabId);
});

chrome.tabs?.onActivated.addListener(({ tabId }) => {
  if (isRecordingFast === true) return;
  chrome.tabs
    .get(tabId)
    .then((tab) => syncActionBadge("idle", tab?.url || "", tab?.id ?? tabId))
    .catch(() => {});
});

chrome.tabs?.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url && changeInfo.status !== "complete") return;
  const url = tab?.url || changeInfo.url || "";
  (async () => {
    const watchConfig = cachedWatchConfig || (await readWatchConfig());
    const matched = getMatchedWatchRuleForUrl(url, watchConfig);
    if (!matched) {
      watchTabBuffers.delete(tabId);
    } else if (changeInfo.status === "complete") {
      await ensureWatchScriptsOnTab(tabId, url);
    }
    chrome.tabs.sendMessage(tabId, { type: "WATCH_URL_CHANGED", url }).catch(() => {});
    if (tab?.active && isRecordingFast !== true) {
      syncActionBadge("idle", url, tabId);
    }
  })().catch(() => {});
});

async function readState() {
  const result = await chrome.storage.local.get(["recordingState"]);
  const merged = { ...getDefaultState(), ...(result.recordingState || {}) };
  isRecordingFast = merged.status === "recording";
  return merged;
}

function mutateState(mutator) {
  stateWriteChain = stateWriteChain.then(async () => {
    const current = await readState();
    const next = await mutator(current);
    await chrome.storage.local.set({ recordingState: next });
    return next;
  });
  return stateWriteChain;
}

async function hasOffscreenDocument() {
  if (typeof chrome.runtime.getContexts === "function") {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [chrome.runtime.getURL(OFFSCREEN_DOCUMENT_PATH)],
    });
    return contexts.length > 0;
  }
  return false;
}

async function ensureOffscreenDocument() {
  const exists = await hasOffscreenDocument();
  if (exists) return;

  try {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_DOCUMENT_PATH,
      reasons: ["USER_MEDIA"],
      justification: "Mikrofon-Audioaufnahme während eines Browser-Walkthroughs",
    });
  } catch (err) {
    if (!String(err?.message || "").includes("Only a single offscreen")) {
      throw err;
    }
  }
}

async function closeOffscreenDocumentIfExists() {
  try {
    const exists = await hasOffscreenDocument();
    if (exists) {
      await chrome.offscreen.closeDocument();
    }
  } catch {
    // Ignore if already closed
  }
}

function sendToOffscreen(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ ...message, target: "offscreen" }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function captureVisibleTabRateLimited(windowId) {
  const captureTask = captureQueuePromise.then(async () => {
    const elapsed = Date.now() - lastCaptureEpochMs;
    if (elapsed < MIN_CAPTURE_INTERVAL_MS) {
      await sleep(MIN_CAPTURE_INTERVAL_MS - elapsed);
    }
    lastCaptureEpochMs = Date.now();

    try {
      const dataUrl = await chrome.tabs.captureVisibleTab(windowId ?? null, {
        format: "jpeg",
        quality: 60,
      });
      return dataUrl || null;
    } catch {
      return null;
    }
  });

  captureQueuePromise = captureTask.then(
    () => undefined,
    () => undefined
  );

  return captureTask;
}

function resolveScreenshotPromiseForEvent(eventType, tabId, windowId) {
  if (isRecordingFast === false) {
    return null;
  }

  const now = Date.now();
  const matchesPreCapture =
    preCaptureSlot &&
    tabId != null &&
    preCaptureSlot.tabId === tabId &&
    now - preCaptureSlot.startedAtEpochMs <= 1800;

  if (eventType === "click") {
    if (matchesPreCapture && !preCaptureSlot.usedByClick) {
      preCaptureSlot.usedByClick = true;
      preCaptureSlot.clickConsumedAtMs = now;
      return preCaptureSlot.promise;
    }
    return captureVisibleTabRateLimited(windowId);
  }

  if (eventType === "submit") {
    if (
      matchesPreCapture &&
      (!preCaptureSlot.usedByClick ||
        (preCaptureSlot.clickConsumedAtMs > 0 && now - preCaptureSlot.clickConsumedAtMs <= 350))
    ) {
      preCaptureSlot.usedByClick = true;
      if (!preCaptureSlot.clickConsumedAtMs) {
        preCaptureSlot.clickConsumedAtMs = now;
      }
      return preCaptureSlot.promise;
    }
    return captureVisibleTabRateLimited(windowId);
  }

  if (eventType === "change") {
    if (matchesPreCapture && now - preCaptureSlot.startedAtEpochMs <= 350) {
      // Blur caused by pressing a button/link: share pre-capture without consuming it for the upcoming click
      return preCaptureSlot.promise;
    }
    return captureVisibleTabRateLimited(windowId);
  }

  return captureVisibleTabRateLimited(windowId);
}

function cancelPendingPostCapture() {
  if (!pendingPostCapture) return;
  clearTimeout(pendingPostCapture.timerId);
  pendingPostCapture = null;
}

function isButtonOrSubmitMeta(meta = {}) {
  const tag = String(meta.tagName || "").toLowerCase();
  const role = String(meta.role || "").toLowerCase();
  const inputType = String(meta.inputType || "").toLowerCase();
  return (
    tag === "button" ||
    role === "button" ||
    (tag === "input" && (inputType === "submit" || inputType === "button" || inputType === "reset"))
  );
}

function attachEventScreenshotField(eventId, fieldName, dataUrl) {
  if (!dataUrl) return Promise.resolve();
  return mutateState((state) => {
    if (state.status !== "recording") return state;
    const idx = state.events.findIndex((evt) => evt.eventId === eventId);
    if (idx >= 0) {
      state.events[idx] = {
        ...state.events[idx],
        [fieldName]: dataUrl,
      };
    }
    return state;
  });
}

function schedulePostActionCapture(eventId, tabId, windowId) {
  cancelPendingPostCapture();

  const executeCapture = () => {
    if (pendingPostCapture?.eventId === eventId) {
      pendingPostCapture = null;
    }
    const attachPromise = (async () => {
      const dataUrl = await captureVisibleTabRateLimited(windowId);
      if (!dataUrl) return;
      await attachEventScreenshotField(eventId, "postScreenshotDataUrl", dataUrl);
    })()
      .catch(() => {})
      .finally(() => {
        pendingScreenshotAttachments.delete(attachPromise);
      });
    pendingScreenshotAttachments.add(attachPromise);
    return attachPromise;
  };

  const timerId = setTimeout(() => {
    if (isRecordingFast === false) {
      if (pendingPostCapture?.eventId === eventId) {
        pendingPostCapture = null;
      }
      return;
    }
    void executeCapture();
  }, POST_CAPTURE_DELAY_MS);

  pendingPostCapture = {
    timerId,
    eventId,
    tabId,
    windowId,
    flushNow: executeCapture,
  };
}

function sanitizeStateForUi(state) {
  return {
    ...state,
    lastBundle: state.lastBundleMeta,
    hasBufferedBundle: Boolean(inMemoryLastBundle || state.lastBundleMeta),
  };
}

async function handleStartRecording(options = {}) {
  const current = await readState();
  if (current.status === "recording") {
    syncActionBadge("recording");
    return { ok: true, state: sanitizeStateForUi(current) };
  }

  const useAudio =
    typeof options?.recordAudio === "boolean"
      ? options.recordAudio
      : Boolean(current.recordAudio);
  const useJsErrors =
    typeof options?.recordJsErrors === "boolean"
      ? options.recordJsErrors
      : current.recordJsErrors !== false;

  if (useAudio) {
    await ensureOffscreenDocument();
    const audioStart = await sendToOffscreen({ type: "OFFSCREEN_START_RECORDING" });
    if (!audioStart?.ok) {
      await closeOffscreenDocumentIfExists();
      return { ok: false, error: audioStart?.error || "Mikrofonaufnahme fehlgeschlagen." };
    }
  }

  const activeTab = await getActiveTab();
  const sessionId = `rec_${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const startedAtEpochMs = Date.now();
  const startUrl = activeTab?.url || "";

  inMemoryLastBundle = null;
  preCaptureSlot = null;
  lastJsErrorShotEpochMs = 0;
  jsErrorCountInSession = 0;
  cancelPendingPostCapture();
  isRecordingFast = true;

  const nextState = await mutateState((state) => ({
    ...state,
    status: "recording",
    sessionId,
    startedAtEpochMs,
    startUrl,
    backendUrl: options?.backendUrl || state.backendUrl || DEFAULT_BACKEND_URL,
    recordAudio: useAudio,
    recordJsErrors: useJsErrors,
    micGranted: useAudio ? true : state.micGranted,
    events: [],
    lastBundleMeta: null,
    hasBufferedBundle: false,
  }));

  syncActionBadge("recording");

  // Ensure content & MAIN-world error monitor scripts are active in the current tab even if opened before extension reload
  if (activeTab?.id && activeTab.url && /^https?:/i.test(activeTab.url)) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        files: ["page-error-monitor.js"],
        world: "MAIN",
      });
    } catch {
      // Already injected or restricted page
    }
    try {
      await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        files: ["content.js"],
      });
    } catch {
      // Already injected or restricted page
    }
  }

  return { ok: true, state: sanitizeStateForUi(nextState) };
}

async function handleStopRecording() {
  const current = await readState();
  if (current.status !== "recording") {
    isRecordingFast = false;
    preCaptureSlot = null;
    cancelPendingPostCapture();
    syncActionBadge(current.status);
    return { ok: false, error: "Aktuell läuft keine Aufnahme." };
  }

  if (pendingPostCapture) {
    const pending = pendingPostCapture;
    clearTimeout(pending.timerId);
    pendingPostCapture = null;
    pending.flushNow();
  }

  isRecordingFast = false;
  preCaptureSlot = null;

  // Wait briefly for in-flight screenshot captures and state attachments before sealing bundle
  await Promise.race([
    Promise.allSettled([
      captureQueuePromise,
      ...Array.from(pendingScreenshotAttachments),
    ]),
    sleep(2200),
  ]);

  let audioResult = { mimeType: "audio/webm", audioBase64: "", sizeBytes: 0 };
  if (current.recordAudio || (await hasOffscreenDocument())) {
    try {
      const res = await sendToOffscreen({ type: "OFFSCREEN_STOP_RECORDING" });
      if (res?.ok) {
        audioResult = res;
      }
    } catch {
      // Ignore if offscreen already closed
    } finally {
      await closeOffscreenDocumentIfExists();
    }
  }

  const latestState = await readState();
  const durationMs = Math.max(0, Date.now() - (latestState.startedAtEpochMs || Date.now()));

  const bundle = {
    sessionId: latestState.sessionId,
    recordedAt: new Date(latestState.startedAtEpochMs || Date.now()).toISOString(),
    startUrl: latestState.startUrl,
    durationMs,
    audioMimeType: audioResult.mimeType || "audio/webm",
    audioBase64: audioResult.audioBase64 || "",
    events: latestState.events || [],
  };

  inMemoryLastBundle = bundle;

  // Store lightweight metadata in storage.local (full audio + screenshots live in inMemoryLastBundle,
  // and if small enough we also keep a backup copy in storage.local).
  const nextState = await mutateState((state) => ({
    ...state,
    status: "stopped",
    lastBundleMeta: {
      sessionId: bundle.sessionId,
      recordedAt: bundle.recordedAt,
      startUrl: bundle.startUrl,
      durationMs: bundle.durationMs,
      hasAudio: Boolean(bundle.audioBase64 && bundle.audioBase64.length > 0),
      events: bundle.events.map(
        ({ screenshotDataUrl: _omit, postScreenshotDataUrl: _omitPost, ...rest }) => rest
      ),
    },
    hasBufferedBundle: true,
  }));

  try {
    await chrome.storage.local.set({ lastFullBundle: bundle });
  } catch {
    // Ignore storage quota overflow if long audio/many screenshots; inMemoryLastBundle remains available
  }

  syncActionBadge("stopped");
  return { ok: true, bundle, state: sanitizeStateForUi(nextState) };
}

async function getBufferedBundle() {
  if (inMemoryLastBundle) return inMemoryLastBundle;
  const stored = await chrome.storage.local.get(["lastFullBundle"]);
  return stored.lastFullBundle || null;
}

async function handleUploadLastSession(backendUrlOverride) {
  const bundle = await getBufferedBundle();
  if (!bundle) {
    return { ok: false, error: "Keine aufgezeichnete Session im Speicher vorhanden." };
  }

  const current = await readState();
  const baseUrl = (backendUrlOverride || current.backendUrl || DEFAULT_BACKEND_URL).replace(/\/+$/, "");

  await mutateState((state) => ({
    ...state,
    status: "uploading",
    backendUrl: baseUrl,
  }));

  try {
    const response = await fetch(`${baseUrl}/api/generate-test`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(bundle),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`HTTP ${response.status}: ${text || response.statusText}`);
    }

    const result = await response.json();
    const doneState = await mutateState((state) => ({
      ...state,
      status: "done",
      hasBufferedBundle: true,
    }));

    return { ok: true, result, state: sanitizeStateForUi(doneState) };
  } catch (err) {
    const stoppedState = await mutateState((state) => ({
      ...state,
      status: "stopped",
      hasBufferedBundle: true,
    }));
    return {
      ok: false,
      error: err?.message || "Verbindung zum Test-Studio fehlgeschlagen.",
      state: sanitizeStateForUi(stoppedState),
    };
  }
}

// ---------------- Live Browser Replay Orchestration ----------------

let replayState = {
  status: "idle", // idle | running | paused_manual | completed | failed | aborted
  tabId: null,
  currentIndex: -1,
  totalSteps: 0,
  pauseReason: null,
  pauseEventId: null,
  stepDelayMs: 900,
  timeoutMs: 6000,
  stepResults: {},
  error: null,
};

let replayRuntime = {
  runToken: 0,
  bundle: null,
  overrides: null,
  pauseResolver: null,
  originTabId: null,
};

function broadcastReplayState() {
  chrome.runtime
    .sendMessage({
      type: "REPLAY_STATE_UPDATE",
      replayState,
    })
    .catch(() => {
      // Review tab might not be listening at the moment
    });
  if (replayRuntime.originTabId != null) {
    chrome.tabs
      .sendMessage(replayRuntime.originTabId, {
        type: "REPLAY_STATE_UPDATE",
        replayState,
      })
      .catch(() => {
        // Standalone review HTML tab might have been closed
      });
  }
}

function isUsernameField(meta = {}) {
  if (meta.inputType === "password") return false;
  if (meta.inputType === "email") return true;
  const hay = [meta.id, meta.name, meta.dataTestId, meta.ariaLabel, meta.placeholder]
    .filter(Boolean)
    .join(" ");
  return /(user|username|benutzer|login|e-?mail|account)/i.test(hay);
}

function collectEventAssertions(_bundle, evt) {
  const assertions = [];
  if (evt.expectedAssertion?.trim()) {
    assertions.push(evt.expectedAssertion.trim());
  }
  return assertions;
}

function resolveReplayStepInput(evt, overrides = {}) {
  const meta = evt.elementMeta || {};
  const isPassword = evt.value === "***MASKED***" || meta.inputType === "password";
  const isInputAction = evt.eventType === "change" || evt.eventType === "input";
  const isUsername = !isPassword && isInputAction && isUsernameField(meta);

  if (isPassword) {
    if (overrides.passwordMode === "temporary" && overrides.temporaryPassword) {
      return {
        effectiveValue: overrides.temporaryPassword,
        pauseOnly: false,
        pauseReason: null,
        overrideUsed: "Temporäres Passwort",
      };
    }
    return {
      effectiveValue: null,
      pauseOnly: true,
      pauseReason: "Passwort manuell im Ziel-Tab eingeben",
      overrideUsed: "Manuelle Eingabe (Pause)",
    };
  }

  if (isUsername && overrides.pauseOnUsername) {
    return {
      effectiveValue: null,
      pauseOnly: true,
      pauseReason: "Benutzername manuell im Ziel-Tab eingeben",
      overrideUsed: "Manuelle Eingabe (Pause)",
    };
  }

  if (evt.pauseBeforeInput && isInputAction) {
    return {
      effectiveValue: null,
      pauseOnly: true,
      pauseReason: "Manuelle Eingabe für diesen Schritt angefordert",
      overrideUsed: "Schritt-Pause",
    };
  }

  if (isInputAction && evt.replayValueOverride != null && String(evt.replayValueOverride).trim() !== "") {
    return {
      effectiveValue: String(evt.replayValueOverride),
      pauseOnly: false,
      pauseReason: null,
      overrideUsed: "Schritt-Override",
    };
  }

  if (isUsername && overrides.usernameOverride && String(overrides.usernameOverride).trim() !== "") {
    return {
      effectiveValue: String(overrides.usernameOverride).trim(),
      pauseOnly: false,
      pauseReason: null,
      overrideUsed: "Anderes Benutzerkonto",
    };
  }

  return {
    effectiveValue: evt.value,
    pauseOnly: false,
    pauseReason: null,
    overrideUsed: null,
  };
}

function waitForTabComplete(tabId, maxWaitMs = 15000) {
  return new Promise((resolve) => {
    let settled = false;
    let timerId = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (timerId) clearTimeout(timerId);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };

    const onUpdated = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === "complete") {
        finish();
      }
    };

    chrome.tabs.onUpdated.addListener(onUpdated);
    timerId = setTimeout(finish, maxWaitMs);

    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        finish();
        return;
      }
      if (tab.status === "complete") {
        finish();
      }
    });
  });
}

function sendTabMessage(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

async function ensureReplayContentScript(tabId) {
  try {
    const pong = await sendTabMessage(tabId, { type: "REPLAY_PING" });
    if (pong?.ok) return;
  } catch {
    // Inject content script below
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"],
  });
  await sleep(150);
}

async function runReplayLoop(runToken) {
  const bundle = replayRuntime.bundle;
  const overrides = replayRuntime.overrides || {};
  const events = bundle?.events || [];

  try {
    await waitForTabComplete(replayState.tabId, 15000);
    if (replayRuntime.runToken !== runToken) return;
    await sleep(300);
    await ensureReplayContentScript(replayState.tabId);

    for (let idx = 0; idx < events.length; idx += 1) {
      if (replayRuntime.runToken !== runToken) return;

      const evt = events[idx];
      if (evt.eventType === "js-error") {
        replayState = {
          ...replayState,
          status: "running",
          currentIndex: idx,
          pauseReason: null,
          pauseEventId: null,
          stepResults: {
            ...replayState.stepResults,
            [evt.eventId]: {
              status: "passed",
              durationMs: 0,
              usedLocator: null,
              error: null,
              overrideUsed: "JS-Fehler (übersprungen)",
            },
          },
        };
        broadcastReplayState();
        continue;
      }

      const stepStartMs = Date.now();
      const assertions = collectEventAssertions(bundle, evt);
      const resolution = resolveReplayStepInput(evt, overrides);

      replayState = {
        ...replayState,
        status: "running",
        currentIndex: idx,
        pauseReason: null,
        pauseEventId: null,
        stepResults: {
          ...replayState.stepResults,
          [evt.eventId]: {
            status: "running",
            durationMs: 0,
            usedLocator: null,
            error: null,
            overrideUsed: resolution.overrideUsed,
          },
        },
      };
      broadcastReplayState();

      await ensureReplayContentScript(replayState.tabId);
      if (replayRuntime.runToken !== runToken) return;

      let stepRes;
      try {
        stepRes = await sendTabMessage(replayState.tabId, {
          type: "REPLAY_EXECUTE_STEP",
          payload: {
            event: evt,
            effectiveValue: resolution.effectiveValue,
            pauseOnly: resolution.pauseOnly,
            assertions: resolution.pauseOnly ? [] : assertions,
            timeoutMs: replayState.timeoutMs,
          },
        });
      } catch {
        // Tab likely navigated mid-message; wait for load and retry once
        await waitForTabComplete(replayState.tabId, 12000);
        if (replayRuntime.runToken !== runToken) return;
        await ensureReplayContentScript(replayState.tabId);
        stepRes = await sendTabMessage(replayState.tabId, {
          type: "REPLAY_EXECUTE_STEP",
          payload: {
            event: evt,
            effectiveValue: resolution.effectiveValue,
            pauseOnly: resolution.pauseOnly,
            assertions: resolution.pauseOnly ? [] : assertions,
            timeoutMs: replayState.timeoutMs,
          },
        });
      }

      if (replayRuntime.runToken !== runToken) return;

      if (!stepRes?.ok) {
        replayState = {
          ...replayState,
          status: "failed",
          error: stepRes?.error || "Schritt fehlgeschlagen.",
          stepResults: {
            ...replayState.stepResults,
            [evt.eventId]: {
              status: "failed",
              durationMs: Date.now() - stepStartMs,
              usedLocator: stepRes?.usedLocator || null,
              error: stepRes?.error || "Schritt fehlgeschlagen.",
              overrideUsed: resolution.overrideUsed,
            },
          },
        };
        broadcastReplayState();
        replayRuntime.overrides = null;
        return;
      }

      if (stepRes.paused) {
        replayState = {
          ...replayState,
          status: "paused_manual",
          pauseReason: resolution.pauseReason || "Manuelle Eingabe im Ziel-Tab erforderlich",
          pauseEventId: evt.eventId,
          stepResults: {
            ...replayState.stepResults,
            [evt.eventId]: {
              status: "paused",
              durationMs: Date.now() - stepStartMs,
              usedLocator: stepRes.usedLocator || null,
              error: null,
              overrideUsed: resolution.overrideUsed,
            },
          },
        };
        broadcastReplayState();

        // Switch focus to target tab so user can type password immediately
        chrome.tabs.update(replayState.tabId, { active: true }).catch(() => {});

        const resumeAction = await new Promise((resolve) => {
          replayRuntime.pauseResolver = resolve;
        });
        replayRuntime.pauseResolver = null;

        if (replayRuntime.runToken !== runToken || resumeAction === "abort") {
          return;
        }

        // Verify any assertions attached to the paused step after manual input
        if (assertions.length > 0) {
          await ensureReplayContentScript(replayState.tabId);
          const assertRes = await sendTabMessage(replayState.tabId, {
            type: "REPLAY_VERIFY_ASSERTIONS",
            payload: { assertions, timeoutMs: replayState.timeoutMs },
          });
          if (!assertRes?.ok) {
            replayState = {
              ...replayState,
              status: "failed",
              error: assertRes?.error || "Assertion nach manueller Eingabe fehlgeschlagen.",
              stepResults: {
                ...replayState.stepResults,
                [evt.eventId]: {
                  status: "failed",
                  durationMs: Date.now() - stepStartMs,
                  usedLocator: stepRes.usedLocator || null,
                  error: assertRes?.error || "Assertion fehlgeschlagen.",
                  overrideUsed: resolution.overrideUsed,
                },
              },
            };
            broadcastReplayState();
            replayRuntime.overrides = null;
            return;
          }
        }
      }

      replayState = {
        ...replayState,
        status: "running",
        pauseReason: null,
        pauseEventId: null,
        stepResults: {
          ...replayState.stepResults,
          [evt.eventId]: {
            status: "passed",
            durationMs: Date.now() - stepStartMs,
            usedLocator: stepRes.usedLocator || null,
            error: null,
            overrideUsed: resolution.overrideUsed,
          },
        },
      };
      broadcastReplayState();

      if (idx < events.length - 1) {
        await sleep(replayState.stepDelayMs);
        await waitForTabComplete(replayState.tabId, 10000);
      }
    }

    if (replayRuntime.runToken !== runToken) return;
    replayState = {
      ...replayState,
      status: "completed",
      currentIndex: events.length - 1,
      pauseReason: null,
      pauseEventId: null,
    };
    replayRuntime.overrides = null;
    broadcastReplayState();
  } catch (err) {
    if (replayRuntime.runToken !== runToken) return;
    replayState = {
      ...replayState,
      status: "failed",
      error: err?.message || "Unerwarteter Replay-Fehler.",
    };
    replayRuntime.overrides = null;
    broadcastReplayState();
  }
}

async function handleStartReplay(payload, originTabId = null) {
  const bundle = payload?.bundle || (await getBufferedBundle());
  if (!bundle || !Array.isArray(bundle.events) || bundle.events.length === 0) {
    return { ok: false, error: "Keine Events zum Abspielen vorhanden." };
  }

  const startUrl = bundle.startUrl || bundle.events[0]?.url;
  if (!startUrl || !/^https?:/i.test(startUrl)) {
    return {
      ok: false,
      error: "Ungültige Start-URL. Live-Replay unterstützt nur http:// oder https:// Seiten.",
    };
  }

  if (replayRuntime.pauseResolver) {
    replayRuntime.pauseResolver("abort");
    replayRuntime.pauseResolver = null;
  }

  const runToken = replayRuntime.runToken + 1;
  replayRuntime = {
    runToken,
    bundle,
    overrides: payload?.overrides || {},
    pauseResolver: null,
    originTabId,
  };

  const initialResults = {};
  for (const evt of bundle.events) {
    initialResults[evt.eventId] = {
      status: "pending",
      durationMs: 0,
      usedLocator: null,
      error: null,
      overrideUsed: null,
    };
  }

  const tab = await chrome.tabs.create({ url: startUrl, active: true });
  replayState = {
    status: "running",
    tabId: tab.id ?? null,
    currentIndex: 0,
    totalSteps: bundle.events.length,
    pauseReason: null,
    pauseEventId: null,
    stepDelayMs: Number(payload?.stepDelayMs ?? 900),
    timeoutMs: Number(payload?.timeoutMs ?? 6000),
    stepResults: initialResults,
    error: null,
  };
  broadcastReplayState();

  void runReplayLoop(runToken);
  return { ok: true, replayState };
}

async function openOrFocusReviewTab(bundleToPush = null) {
  const reviewUrl = chrome.runtime.getURL("review.html");
  const tabs = await chrome.tabs.query({ url: reviewUrl });
  if (tabs.length > 0 && tabs[0].id != null) {
    const existingTabId = tabs[0].id;
    await chrome.tabs.update(existingTabId, { active: true });
    if (tabs[0].windowId != null) {
      await chrome.windows.update(tabs[0].windowId, { focused: true }).catch(() => {});
    }
    if (bundleToPush) {
      chrome.runtime
        .sendMessage({ type: "LOAD_BUNDLE_INTO_REVIEW", bundle: bundleToPush })
        .catch(() => {});
      chrome.tabs
        .sendMessage(existingTabId, { type: "LOAD_BUNDLE_INTO_REVIEW", bundle: bundleToPush })
        .catch(() => {});
    }
    return;
  }
  await chrome.tabs.create({ url: reviewUrl, active: true });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target === "offscreen") {
    return false;
  }

  if (message?.type === "GET_STATE") {
    readState()
      .then((state) => {
        syncActionBadge(state.status);
        sendResponse({ ok: true, state: sanitizeStateForUi(state) });
      })
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "SET_BACKEND_URL") {
    mutateState((state) => ({ ...state, backendUrl: message.backendUrl || DEFAULT_BACKEND_URL }))
      .then((state) => sendResponse({ ok: true, state: sanitizeStateForUi(state) }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "SET_RECORD_AUDIO") {
    mutateState((state) => ({ ...state, recordAudio: Boolean(message.recordAudio) }))
      .then((state) => sendResponse({ ok: true, state: sanitizeStateForUi(state) }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "SET_RECORD_JS_ERRORS") {
    mutateState((state) => ({ ...state, recordJsErrors: Boolean(message.recordJsErrors) }))
      .then((state) => sendResponse({ ok: true, state: sanitizeStateForUi(state) }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "SET_MIC_GRANTED") {
    mutateState((state) => ({ ...state, micGranted: Boolean(message.granted) }))
      .then((state) => sendResponse({ ok: true, state: sanitizeStateForUi(state) }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "START_RECORDING") {
    handleStartRecording({
      backendUrl: message.backendUrl,
      recordAudio: message.recordAudio,
      recordJsErrors: message.recordJsErrors,
    })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "STOP_RECORDING") {
    (async () => {
      const res = await handleStopRecording();
      if (res?.ok && res.bundle && message?.openReviewTab !== false) {
        await openOrFocusReviewTab(res.bundle);
      }
      return res;
    })()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "UPLOAD_LAST_SESSION") {
    handleUploadLastSession(message.backendUrl)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "GET_LAST_BUNDLE") {
    getBufferedBundle()
      .then((bundle) => sendResponse({ ok: Boolean(bundle), bundle }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "UPDATE_BUFFERED_BUNDLE") {
    const incoming = message.bundle;
    if (!incoming || !Array.isArray(incoming.events)) {
      sendResponse({ ok: false, error: "Ungültiges Session-Bundle." });
      return false;
    }
    inMemoryLastBundle = incoming;
    chrome.storage.local.set({ lastFullBundle: incoming }).catch(() => {});
    mutateState((state) => ({
      ...state,
      status: state.status === "idle" ? "stopped" : state.status,
      lastBundleMeta: {
        sessionId: incoming.sessionId,
        recordedAt: incoming.recordedAt,
        startUrl: incoming.startUrl,
        durationMs: incoming.durationMs || 0,
        hasAudio: Boolean(incoming.audioBase64 && incoming.audioBase64.length > 0),
        events: incoming.events.map(
          ({ screenshotDataUrl: _omit, postScreenshotDataUrl: _omitPost, ...rest }) => rest
        ),
      },
      hasBufferedBundle: true,
    }))
      .then((state) => sendResponse({ ok: true, state: sanitizeStateForUi(state) }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "OPEN_REVIEW_TAB") {
    openOrFocusReviewTab(null)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "START_REPLAY") {
    handleStartReplay(message.payload, sender?.tab?.id ?? null)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "RESUME_REPLAY") {
    if (replayRuntime.pauseResolver) {
      replayRuntime.pauseResolver("resume");
    }
    sendResponse({ ok: true, replayState });
    return false;
  }

  if (message?.type === "ABORT_REPLAY") {
    replayRuntime.runToken += 1;
    if (replayRuntime.pauseResolver) {
      replayRuntime.pauseResolver("abort");
      replayRuntime.pauseResolver = null;
    }
    replayRuntime.overrides = null;
    replayState = {
      ...replayState,
      status: "aborted",
      pauseReason: null,
      pauseEventId: null,
    };
    broadcastReplayState();
    sendResponse({ ok: true, replayState });
    return false;
  }

  if (message?.type === "FOCUS_REPLAY_TAB") {
    if (replayState.tabId != null) {
      chrome.tabs
        .update(replayState.tabId, { active: true })
        .then(() => sendResponse({ ok: true }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }
    sendResponse({ ok: false, error: "Kein aktiver Replay-Tab vorhanden." });
    return false;
  }

  if (message?.type === "GET_REPLAY_STATE") {
    sendResponse({ ok: true, replayState });
    return false;
  }

  if (message?.type === "RESET_SESSION") {
    inMemoryLastBundle = null;
    isRecordingFast = false;
    preCaptureSlot = null;
    lastJsErrorShotEpochMs = 0;
    jsErrorCountInSession = 0;
    cancelPendingPostCapture();
    replayRuntime.runToken += 1;
    if (replayRuntime.pauseResolver) {
      replayRuntime.pauseResolver("abort");
      replayRuntime.pauseResolver = null;
    }
    replayRuntime.overrides = null;
    replayState = {
      status: "idle",
      tabId: null,
      currentIndex: -1,
      totalSteps: 0,
      pauseReason: null,
      pauseEventId: null,
      stepDelayMs: 900,
      timeoutMs: 6000,
      stepResults: {},
      error: null,
    };
    chrome.storage.local.remove(["lastFullBundle"]).catch(() => {});
    syncActionBadge("idle");
    mutateState((state) => ({
      ...getDefaultState(),
      backendUrl: state.backendUrl,
      recordAudio: state.recordAudio,
      recordJsErrors: state.recordJsErrors !== false,
      micGranted: state.micGranted,
    }))
      .then((state) => sendResponse({ ok: true, state: sanitizeStateForUi(state) }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "PRE_CAPTURE_SCREENSHOT") {
    const tabId = sender?.tab?.id ?? null;
    const windowId = sender?.tab?.windowId ?? null;
    if (isRecordingFast === false || tabId == null) {
      sendResponse({ ok: false });
      return false;
    }

    cancelPendingPostCapture();

    const now = Date.now();
    if (
      preCaptureSlot &&
      preCaptureSlot.tabId === tabId &&
      !preCaptureSlot.usedByClick &&
      now - preCaptureSlot.startedAtEpochMs < 220
    ) {
      sendResponse({ ok: true, reused: true });
      return false;
    }

    const promise = captureVisibleTabRateLimited(windowId);
    preCaptureSlot = {
      tabId,
      windowId,
      startedAtEpochMs: now,
      promise,
      usedByClick: false,
      clickConsumedAtMs: 0,
    };
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === "RECORD_DOM_EVENT") {
    const payload = message.payload;
    if (!payload) {
      sendResponse({ ok: false });
      return false;
    }

    const tabId = sender?.tab?.id ?? null;
    const windowId = sender?.tab?.windowId ?? null;
    // Start or claim screenshot immediately BEFORE waiting on chrome.storage.local
    const screenshotPromise = resolveScreenshotPromiseForEvent(payload.eventType, tabId, windowId);

    const mutatePromise = mutateState((state) => {
      if (state.status !== "recording") return state;
      const timestampMs = Math.max(
        0,
        (payload.clientEpochMs || Date.now()) - (state.startedAtEpochMs || Date.now())
      );
      const record = {
        eventId: payload.eventId,
        timestampMs,
        eventType: payload.eventType,
        url: payload.url,
        value: payload.value ?? null,
        elementMeta: payload.elementMeta,
        screenshotDataUrl: null,
        postScreenshotDataUrl: null,
      };
      return {
        ...state,
        events: [...state.events, record],
      };
    });

    if (screenshotPromise) {
      const attachPromise = (async () => {
        const [savedState, dataUrl] = await Promise.all([mutatePromise, screenshotPromise]);
        if (savedState.status !== "recording" || !dataUrl) return;
        await attachEventScreenshotField(payload.eventId, "screenshotDataUrl", dataUrl);
      })()
        .catch(() => {})
        .finally(() => {
          pendingScreenshotAttachments.delete(attachPromise);
        });
      pendingScreenshotAttachments.add(attachPromise);
    }

    if (isRecordingFast !== false && tabId != null) {
      if (payload.eventType === "submit") {
        // Always capture post-submit state (~600ms after submit) to show validation errors or result
        schedulePostActionCapture(payload.eventId, tabId, windowId);
      } else if (payload.eventType === "click" && isButtonOrSubmitMeta(payload.elementMeta)) {
        // Fallback for SPA / HTML5-blocked submits where no native 'submit' event fires
        schedulePostActionCapture(payload.eventId, tabId, windowId);
      }
    }

    mutatePromise
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message?.type === "RECORD_JS_ERROR") {
    const payload = message.payload;
    if (
      !payload ||
      isRecordingFast === false ||
      jsErrorCountInSession >= MAX_JS_ERRORS_PER_SESSION
    ) {
      sendResponse({ ok: false });
      return false;
    }

    const rawErr = payload.errorMeta || {};
    const errorMeta = {
      kind: ["runtime-error", "unhandled-rejection", "console-error"].includes(rawErr.kind)
        ? rawErr.kind
        : "runtime-error",
      message: String(rawErr.message || "Unbekannter JavaScript-Fehler").slice(0, 500),
      source: rawErr.source ? String(rawErr.source).slice(0, 260) : null,
      lineno: typeof rawErr.lineno === "number" ? rawErr.lineno : null,
      colno: typeof rawErr.colno === "number" ? rawErr.colno : null,
      stack: rawErr.stack ? String(rawErr.stack).slice(0, 2000) : null,
    };

    const now = Date.now();
    const windowId = sender?.tab?.windowId ?? null;
    let screenshotPromise = null;
    if (now - lastJsErrorShotEpochMs >= MIN_JS_ERROR_SCREENSHOT_INTERVAL_MS) {
      lastJsErrorShotEpochMs = now;
      screenshotPromise = captureVisibleTabRateLimited(windowId);
    }

    jsErrorCountInSession += 1;

    const mutatePromise = mutateState((state) => {
      if (state.status !== "recording" || state.recordJsErrors === false) return state;
      const existingErrCount = state.events.filter((e) => e.eventType === "js-error").length;
      if (existingErrCount >= MAX_JS_ERRORS_PER_SESSION) return state;

      const timestampMs = Math.max(
        0,
        (payload.clientEpochMs || Date.now()) - (state.startedAtEpochMs || Date.now())
      );

      const domSnapshot =
        payload.domSnapshot && typeof payload.domSnapshot.html === "string"
          ? {
              capturedAt: payload.domSnapshot.capturedAt || new Date().toISOString(),
              title: String(payload.domSnapshot.title || ""),
              url: String(payload.domSnapshot.url || payload.url || ""),
              nodeCount: Number(payload.domSnapshot.nodeCount || 0),
              truncated: Boolean(payload.domSnapshot.truncated),
              html: payload.domSnapshot.html,
            }
          : null;

      const record = {
        eventId: payload.eventId,
        timestampMs,
        eventType: "js-error",
        url: payload.url || "",
        value: null,
        errorMeta,
        domSnapshot,
        elementMeta: {
          tagName: "window",
          id: null,
          name: null,
          dataTestId: null,
          ariaLabel: null,
          placeholder: null,
          role: null,
          inputType: null,
          innerText: errorMeta.message,
          cssSelector: errorMeta.kind,
          outerHTML: errorMeta.stack || errorMeta.message,
        },
        screenshotDataUrl: null,
        postScreenshotDataUrl: null,
      };
      return {
        ...state,
        events: [...state.events, record],
      };
    });

    if (screenshotPromise) {
      const attachPromise = (async () => {
        const [savedState, dataUrl] = await Promise.all([mutatePromise, screenshotPromise]);
        if (savedState.status !== "recording" || !dataUrl) return;
        await attachEventScreenshotField(payload.eventId, "screenshotDataUrl", dataUrl);
      })()
        .catch(() => {})
        .finally(() => {
          pendingScreenshotAttachments.delete(attachPromise);
        });
      pendingScreenshotAttachments.add(attachPromise);
    }

    mutatePromise
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message?.type === "GET_ACTIVE_TAB_INFO") {
    (async () => {
      const tab = await getActiveTab();
      const watchConfig = cachedWatchConfig || (await readWatchConfig());
      const url = tab?.url || "";
      const matched = getMatchedWatchRuleForUrl(url, watchConfig);
      const matcher = globalThis.RecordAndPlayWatchlist;
      const suggestions = matcher ? matcher.suggestPatternsForUrl(url) : [];
      const buf = tab?.id != null ? watchTabBuffers.get(tab.id) : null;
      const bufferedStepCount = matched
        ? Math.min(MAX_WATCH_BUFFER_STEPS, buf?.steps?.length || 0)
        : 0;
      return {
        ok: true,
        tabId: tab?.id ?? null,
        url,
        title: tab?.title || "",
        matchedRule: matched?.pattern || null,
        bufferedStepCount,
        maxBufferSteps: MAX_WATCH_BUFFER_STEPS,
        suggestions,
      };
    })()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "GET_WATCH_STATE") {
    (async () => {
      const [watchConfig, incidents] = await Promise.all([readWatchConfig(), readWatchIncidents()]);
      return {
        ok: true,
        watchConfig,
        incidents: incidents.map(summarizeWatchIncident),
      };
    })()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "UPDATE_WATCH_CONFIG") {
    (async () => {
      const nextConfig = await writeWatchConfig(message.watchConfig);
      const activeTab = await getActiveTab();
      if (isRecordingFast !== true) {
        syncActionBadge("idle", activeTab?.url || "");
      }
      if (activeTab?.id && activeTab.url && getMatchedWatchRuleForUrl(activeTab.url, nextConfig)) {
        await ensureWatchScriptsOnTab(activeTab.id, activeTab.url);
        chrome.tabs
          .sendMessage(activeTab.id, { type: "WATCH_URL_CHANGED", url: activeTab.url })
          .catch(() => {});
      }
      return { ok: true, watchConfig: nextConfig };
    })()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "CLEAR_WATCH_INCIDENTS") {
    watchWriteChain = watchWriteChain
      .then(async () => {
        await chrome.storage.local.remove(["watchIncidents"]);
        for (const buf of watchTabBuffers.values()) {
          buf.activeIncidentId = null;
          buf.lastErrorEpochMs = 0;
        }
        return { ok: true, incidents: [] };
      })
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "OPEN_WATCH_INCIDENT") {
    (async () => {
      const incidents = await readWatchIncidents();
      const target =
        (message.incidentId
          ? incidents.find((inc) => inc.sessionId === message.incidentId)
          : incidents[0]) || incidents[0];
      if (!target) {
        return { ok: false, error: "Auto-Vorfall nicht gefunden oder bereits gelöscht." };
      }

      inMemoryLastBundle = target;
      try {
        await chrome.storage.local.set({ lastFullBundle: target });
      } catch {
        // Quota overflow ignored; inMemoryLastBundle holds full bundle
      }

      await mutateState((state) => ({
        ...state,
        status: state.status === "idle" ? "stopped" : state.status,
        lastBundleMeta: {
          sessionId: target.sessionId,
          recordedAt: target.recordedAt,
          startUrl: target.startUrl,
          durationMs: target.durationMs || 0,
          captureSource: target.captureSource || "watch-auto",
          matchedRule: target.matchedRule || null,
          hasAudio: Boolean(target.audioBase64 && target.audioBase64.length > 0),
          events: (target.events || []).map(
            ({ screenshotDataUrl: _omit, postScreenshotDataUrl: _omitPost, domSnapshot: _omitDom, ...rest }) =>
              rest
          ),
        },
        hasBufferedBundle: true,
      }));

      await openOrFocusReviewTab(target);
      return { ok: true, sessionId: target.sessionId };
    })()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "OPEN_WATCH_BUFFER") {
    (async () => {
      const activeTab = message.tabId != null ? null : await getActiveTab();
      const targetTabId = message.tabId ?? activeTab?.id ?? null;
      const buf = targetTabId != null ? watchTabBuffers.get(targetTabId) : null;
      if (!buf || buf.steps.length === 0) {
        await openOrFocusReviewTab(null);
        return { ok: true, stepCount: 0 };
      }

      if (buf.pendingPromises.size > 0) {
        await Promise.race([Promise.allSettled(Array.from(buf.pendingPromises)), sleep(650)]);
      }

      const stepsRaw = buf.steps.slice(-MAX_WATCH_BUFFER_STEPS);
      const now = Date.now();
      const baseEpochMs = stepsRaw[0]?.clientEpochMs || now;
      const lastEpochMs = stepsRaw[stepsRaw.length - 1]?.clientEpochMs || baseEpochMs;
      const events = stepsRaw.map(({ clientEpochMs, ...rest }) => ({
        ...rest,
        timestampMs: Math.max(0, (clientEpochMs || baseEpochMs) - baseEpochMs),
      }));

      let liveDomSnapshot = null;
      if (targetTabId != null) {
        const snapRes = await chrome.tabs
          .sendMessage(targetTabId, { type: "CAPTURE_DOM_SNAPSHOT" })
          .catch(() => null);
        if (snapRes?.ok && snapRes.domSnapshot && typeof snapRes.domSnapshot.html === "string") {
          liveDomSnapshot = snapRes.domSnapshot;
        }
      }
      if (liveDomSnapshot && events.length > 0) {
        events[events.length - 1] = {
          ...events[events.length - 1],
          domSnapshot: liveDomSnapshot,
        };
      }

      const watchConfig = cachedWatchConfig || (await readWatchConfig());
      const tab = targetTabId != null ? await chrome.tabs.get(targetTabId).catch(() => null) : activeTab;
      const targetUrl = events[0]?.url || tab?.url || "";
      const matched = getMatchedWatchRuleForUrl(targetUrl, watchConfig);

      const sessionId = `watch_live_${new Date(now).toISOString().replace(/[:.]/g, "-")}`;
      const bundle = {
        sessionId,
        recordedAt: new Date(baseEpochMs).toISOString(),
        startUrl: targetUrl,
        durationMs: Math.max(0, lastEpochMs - baseEpochMs),
        audioMimeType: "audio/webm",
        audioBase64: "",
        captureSource: "watch-buffer",
        matchedRule: matched?.pattern || null,
        events,
      };

      inMemoryLastBundle = bundle;
      try {
        await chrome.storage.local.set({ lastFullBundle: bundle });
      } catch {
        // Quota overflow ignored; inMemoryLastBundle holds full bundle
      }

      await mutateState((state) => ({
        ...state,
        status: state.status === "idle" ? "stopped" : state.status,
        lastBundleMeta: {
          sessionId: bundle.sessionId,
          recordedAt: bundle.recordedAt,
          startUrl: bundle.startUrl,
          durationMs: bundle.durationMs,
          captureSource: "watch-buffer",
          matchedRule: bundle.matchedRule,
          hasAudio: false,
          events: bundle.events.map(
            ({ screenshotDataUrl: _omit, postScreenshotDataUrl: _omitPost, domSnapshot: _omitDom, ...rest }) =>
              rest
          ),
        },
        hasBufferedBundle: true,
      }));

      await openOrFocusReviewTab(bundle);
      return { ok: true, stepCount: events.length, sessionId: bundle.sessionId };
    })()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "WATCH_PRE_CAPTURE") {
    const tabId = sender?.tab?.id ?? null;
    const windowId = sender?.tab?.windowId ?? null;
    const tabUrl = sender?.tab?.url || "";
    if (isRecordingFast === true || tabId == null) {
      sendResponse({ ok: false });
      return false;
    }

    (async () => {
      const watchConfig = cachedWatchConfig || (await readWatchConfig());
      if (!getMatchedWatchRuleForUrl(tabUrl, watchConfig)) {
        return { ok: false };
      }
      const buf = getOrCreateWatchTabBuffer(tabId);
      const now = Date.now();
      if (
        buf.preCaptureSlot &&
        !buf.preCaptureSlot.usedByClick &&
        now - buf.preCaptureSlot.startedAtEpochMs < 220
      ) {
        return { ok: true, reused: true };
      }
      buf.preCaptureSlot = {
        startedAtEpochMs: now,
        promise: captureVisibleTabRateLimited(windowId),
        usedByClick: false,
        clickConsumedAtMs: 0,
      };
      return { ok: true };
    })()
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message?.type === "WATCH_BUFFER_EVENT") {
    const payload = message.payload;
    const tabId = sender?.tab?.id ?? null;
    const windowId = sender?.tab?.windowId ?? null;
    const targetUrl = payload?.url || sender?.tab?.url || "";
    if (!payload || isRecordingFast === true || tabId == null) {
      sendResponse({ ok: false });
      return false;
    }

    (async () => {
      const watchConfig = cachedWatchConfig || (await readWatchConfig());
      const matched = getMatchedWatchRuleForUrl(targetUrl, watchConfig);
      if (!matched) return { ok: false };

      const buf = getOrCreateWatchTabBuffer(tabId);
      const now = Date.now();
      const slot = buf.preCaptureSlot;
      const matchesSlot = slot && now - slot.startedAtEpochMs <= 1800;
      let screenshotPromise = null;

      if (payload.eventType === "click") {
        if (matchesSlot && !slot.usedByClick) {
          slot.usedByClick = true;
          slot.clickConsumedAtMs = now;
          screenshotPromise = slot.promise;
        } else {
          screenshotPromise = captureVisibleTabRateLimited(windowId);
        }
      } else if (payload.eventType === "submit") {
        if (
          matchesSlot &&
          (!slot.usedByClick || (slot.clickConsumedAtMs > 0 && now - slot.clickConsumedAtMs <= 350))
        ) {
          slot.usedByClick = true;
          if (!slot.clickConsumedAtMs) slot.clickConsumedAtMs = now;
          screenshotPromise = slot.promise;
        } else {
          screenshotPromise = captureVisibleTabRateLimited(windowId);
        }
      } else if (payload.eventType === "change") {
        if (matchesSlot && now - slot.startedAtEpochMs <= 350) {
          screenshotPromise = slot.promise;
        } else {
          screenshotPromise = captureVisibleTabRateLimited(windowId);
        }
      } else {
        screenshotPromise = captureVisibleTabRateLimited(windowId);
      }

      const step = {
        eventId: payload.eventId,
        clientEpochMs: payload.clientEpochMs || now,
        timestampMs: 0,
        eventType: payload.eventType,
        url: targetUrl,
        value: payload.value ?? null,
        elementMeta: payload.elementMeta,
        screenshotDataUrl: null,
        postScreenshotDataUrl: null,
      };

      buf.steps.push(step);
      if (buf.steps.length > MAX_WATCH_BUFFER_STEPS) {
        buf.steps.splice(0, buf.steps.length - MAX_WATCH_BUFFER_STEPS);
      }

      if (screenshotPromise) {
        const attachPromise = screenshotPromise
          .then((dataUrl) => {
            if (dataUrl) {
              step.screenshotDataUrl = dataUrl;
            }
          })
          .catch(() => {})
          .finally(() => {
            buf.pendingPromises.delete(attachPromise);
          });
        buf.pendingPromises.add(attachPromise);
      }

      chrome.tabs
        .get(tabId)
        .then((tab) => {
          if (tab?.active && isRecordingFast !== true) {
            syncBadgeForActiveTab(tab.url || targetUrl, tabId);
          }
        })
        .catch(() => {});

      chrome.runtime
        .sendMessage({
          type: "WATCH_BUFFER_UPDATED",
          tabId,
          stepCount: buf.steps.length,
        })
        .catch(() => {});

      return { ok: true, bufferedCount: buf.steps.length };
    })()
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message?.type === "WATCH_JS_ERROR") {
    const payload = message.payload;
    const tabId = sender?.tab?.id ?? null;
    const windowId = sender?.tab?.windowId ?? null;
    const targetUrl = payload?.url || sender?.tab?.url || "";
    if (!payload || isRecordingFast === true || tabId == null) {
      sendResponse({ ok: false });
      return false;
    }

    const rawErr = payload.errorMeta || {};
    const errorMeta = {
      kind: ["runtime-error", "unhandled-rejection", "console-error"].includes(rawErr.kind)
        ? rawErr.kind
        : "runtime-error",
      message: String(rawErr.message || "Unbekannter JavaScript-Fehler").slice(0, 500),
      source: rawErr.source ? String(rawErr.source).slice(0, 260) : null,
      lineno: typeof rawErr.lineno === "number" ? rawErr.lineno : null,
      colno: typeof rawErr.colno === "number" ? rawErr.colno : null,
      stack: rawErr.stack ? String(rawErr.stack).slice(0, 2000) : null,
    };

    watchWriteChain = watchWriteChain.then(async () => {
      const watchConfig = cachedWatchConfig || (await readWatchConfig());
      const matched = getMatchedWatchRuleForUrl(targetUrl, watchConfig);
      if (!matched) {
        return { ok: false };
      }

      const buf = getOrCreateWatchTabBuffer(tabId);
      const now = Date.now();
      const errorEpochMs = payload.clientEpochMs || now;

      let errorScreenshotPromise = null;
      if (now - buf.lastErrorShotEpochMs >= WATCH_JS_ERROR_SCREENSHOT_COOLDOWN_MS) {
        buf.lastErrorShotEpochMs = now;
        errorScreenshotPromise = captureVisibleTabRateLimited(windowId);
      }

      // Let pending pre-step screenshots settle briefly before freezing the incident
      if (buf.pendingPromises.size > 0) {
        await Promise.race([
          Promise.allSettled(Array.from(buf.pendingPromises)),
          sleep(750),
        ]);
      }
      const errorScreenshotDataUrl = errorScreenshotPromise ? await errorScreenshotPromise : null;

      const domSnapshot =
        payload.domSnapshot && typeof payload.domSnapshot.html === "string"
          ? {
              capturedAt: payload.domSnapshot.capturedAt || new Date(errorEpochMs).toISOString(),
              title: String(payload.domSnapshot.title || ""),
              url: String(payload.domSnapshot.url || targetUrl),
              nodeCount: Number(payload.domSnapshot.nodeCount || 0),
              truncated: Boolean(payload.domSnapshot.truncated),
              html: payload.domSnapshot.html,
            }
          : null;

      const incidents = await readWatchIncidents();
      const canBundle =
        buf.activeIncidentId &&
        now - buf.lastErrorEpochMs <= WATCH_INCIDENT_BURST_MS &&
        incidents.some((inc) => inc.sessionId === buf.activeIncidentId);

      if (canBundle) {
        const idx = incidents.findIndex((inc) => inc.sessionId === buf.activeIncidentId);
        const targetInc = incidents[idx];
        const existingErrorCount = (targetInc.events || []).filter(
          (e) => e.eventType === "js-error"
        ).length;
        if (existingErrorCount < 15) {
          const baseEpochMs = new Date(targetInc.recordedAt).getTime() || errorEpochMs;
          const nextErrorEvent = {
            eventId: payload.eventId,
            timestampMs: Math.max(0, errorEpochMs - baseEpochMs),
            eventType: "js-error",
            url: targetUrl,
            value: null,
            errorMeta,
            elementMeta: {
              tagName: "window",
              id: null,
              name: null,
              dataTestId: null,
              ariaLabel: null,
              placeholder: null,
              role: null,
              inputType: null,
              innerText: errorMeta.message,
              cssSelector: errorMeta.kind,
              outerHTML: errorMeta.stack || errorMeta.message,
            },
            screenshotDataUrl: errorScreenshotDataUrl || null,
            postScreenshotDataUrl: null,
            domSnapshot,
          };
          const updatedInc = {
            ...targetInc,
            durationMs: Math.max(targetInc.durationMs || 0, nextErrorEvent.timestampMs),
            events: [...(targetInc.events || []), nextErrorEvent],
          };
          const nextList = [updatedInc, ...incidents.filter((_, i) => i !== idx)];
          await writeWatchIncidents(nextList);
          buf.lastErrorEpochMs = now;
          const priorStepCount = updatedInc.events.filter((e) => e.eventType !== "js-error").length;
          return {
            ok: true,
            incidentId: updatedInc.sessionId,
            bundled: true,
            errorCount: existingErrorCount + 1,
            priorStepCount,
            hasDomSnapshot: updatedInc.events.some((e) => Boolean(e.domSnapshot?.html)),
            showInPageToast: watchConfig.showInPageToast !== false,
          };
        }
      }

      const priorStepsRaw = buf.steps.slice(-MAX_WATCH_BUFFER_STEPS);
      const baseEpochMs =
        priorStepsRaw.length > 0 ? priorStepsRaw[0].clientEpochMs || errorEpochMs : errorEpochMs;

      const normalizedSteps = priorStepsRaw.map(
        ({ clientEpochMs, ...stepRest }) => ({
          ...stepRest,
          timestampMs: Math.max(0, (clientEpochMs || baseEpochMs) - baseEpochMs),
        })
      );

      const errorEvent = {
        eventId: payload.eventId,
        timestampMs: Math.max(0, errorEpochMs - baseEpochMs),
        eventType: "js-error",
        url: targetUrl,
        value: null,
        errorMeta,
        elementMeta: {
          tagName: "window",
          id: null,
          name: null,
          dataTestId: null,
          ariaLabel: null,
          placeholder: null,
          role: null,
          inputType: null,
          innerText: errorMeta.message,
          cssSelector: errorMeta.kind,
          outerHTML: errorMeta.stack || errorMeta.message,
        },
        screenshotDataUrl: errorScreenshotDataUrl || null,
        postScreenshotDataUrl: null,
        domSnapshot,
      };

      const incidentId = `watch_${new Date(errorEpochMs).toISOString().replace(/[:.]/g, "-")}_${Math.random().toString(36).slice(2, 6)}`;
      const incident = {
        sessionId: incidentId,
        recordedAt: new Date(baseEpochMs).toISOString(),
        startUrl: normalizedSteps[0]?.url || targetUrl,
        durationMs: Math.max(0, errorEpochMs - baseEpochMs),
        audioMimeType: "audio/webm",
        audioBase64: "",
        captureSource: "watch-auto",
        matchedRule: matched.pattern,
        events: [...normalizedSteps, errorEvent],
      };

      await writeWatchIncidents([incident, ...incidents]);
      buf.activeIncidentId = incidentId;
      buf.lastErrorEpochMs = now;

      return {
        ok: true,
        incidentId,
        bundled: false,
        errorCount: 1,
        priorStepCount: normalizedSteps.length,
        hasDomSnapshot: Boolean(domSnapshot?.html),
        showInPageToast: watchConfig.showInPageToast !== false,
      };
    });

    watchWriteChain
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Watch error failed." }));
    return true;
  }

  return false;
});

