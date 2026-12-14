const OFFSCREEN_DOCUMENT_PATH = "offscreen.html";
const DEFAULT_BACKEND_URL = "http://localhost:3000";
const MIN_CAPTURE_INTERVAL_MS = 650;

let inMemoryLastBundle = null;
let lastCaptureEpochMs = 0;
let captureQueuePromise = Promise.resolve();
let stateWriteChain = Promise.resolve();

function getDefaultState() {
  return {
    status: "idle", // idle | recording | uploading | stopped | done
    sessionId: null,
    startedAtEpochMs: null,
    startUrl: null,
    backendUrl: DEFAULT_BACKEND_URL,
    micGranted: false,
    events: [],
    lastBundleMeta: null,
    hasBufferedBundle: false,
  };
}

async function readState() {
  const result = await chrome.storage.local.get(["recordingState"]);
  return { ...getDefaultState(), ...(result.recordingState || {}) };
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

function enqueueScreenshotCapture(windowId, eventId) {
  captureQueuePromise = captureQueuePromise
    .then(async () => {
      const elapsed = Date.now() - lastCaptureEpochMs;
      if (elapsed < MIN_CAPTURE_INTERVAL_MS) {
        await sleep(MIN_CAPTURE_INTERVAL_MS - elapsed);
      }
      lastCaptureEpochMs = Date.now();

      const dataUrl = await chrome.tabs.captureVisibleTab(windowId ?? null, {
        format: "jpeg",
        quality: 60,
      });

      if (!dataUrl) return;

      await mutateState((state) => {
        const idx = state.events.findIndex((evt) => evt.eventId === eventId);
        if (idx >= 0) {
          state.events[idx] = {
            ...state.events[idx],
            screenshotDataUrl: dataUrl,
          };
        }
        return state;
      });
    })
    .catch(() => {
      // Rate limit or restricted chrome:// page: keep the DOM event even if screenshot fails
    });

  return captureQueuePromise;
}

function sanitizeStateForUi(state) {
  return {
    ...state,
    lastBundle: state.lastBundleMeta,
    hasBufferedBundle: Boolean(inMemoryLastBundle || state.lastBundleMeta),
  };
}

async function handleStartRecording(backendUrl) {
  const current = await readState();
  if (current.status === "recording") {
    return { ok: true, state: sanitizeStateForUi(current) };
  }

  await ensureOffscreenDocument();
  const audioStart = await sendToOffscreen({ type: "OFFSCREEN_START_RECORDING" });
  if (!audioStart?.ok) {
    await closeOffscreenDocumentIfExists();
    return { ok: false, error: audioStart?.error || "Mikrofonaufnahme fehlgeschlagen." };
  }

  const activeTab = await getActiveTab();
  const sessionId = `rec_${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const startedAtEpochMs = Date.now();
  const startUrl = activeTab?.url || "";

  inMemoryLastBundle = null;

  const nextState = await mutateState((state) => ({
    ...state,
    status: "recording",
    sessionId,
    startedAtEpochMs,
    startUrl,
    backendUrl: backendUrl || state.backendUrl || DEFAULT_BACKEND_URL,
    micGranted: true,
    events: [],
    lastBundleMeta: null,
    hasBufferedBundle: false,
  }));

  // Ensure content script is active in the current tab even if it was opened before extension reload
  if (activeTab?.id && activeTab.url && /^https?:/i.test(activeTab.url)) {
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
    return { ok: false, error: "Aktuell läuft keine Aufnahme." };
  }

  // Wait briefly for in-flight screenshot captures to attach before sealing bundle
  await Promise.race([captureQueuePromise, sleep(1500)]);

  let audioResult = { mimeType: "audio/webm", audioBase64: "", sizeBytes: 0 };
  try {
    const res = await sendToOffscreen({ type: "OFFSCREEN_STOP_RECORDING" });
    if (res?.ok) {
      audioResult = res;
    }
  } finally {
    await closeOffscreenDocumentIfExists();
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
      events: bundle.events.map(({ screenshotDataUrl: _omit, ...rest }) => rest),
    },
    hasBufferedBundle: true,
  }));

  try {
    await chrome.storage.local.set({ lastFullBundle: bundle });
  } catch {
    // Ignore storage quota overflow if long audio/many screenshots; inMemoryLastBundle remains available
  }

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

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target === "offscreen") {
    return false;
  }

  if (message?.type === "GET_STATE") {
    readState()
      .then((state) => sendResponse({ ok: true, state: sanitizeStateForUi(state) }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "SET_BACKEND_URL") {
    mutateState((state) => ({ ...state, backendUrl: message.backendUrl || DEFAULT_BACKEND_URL }))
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
    handleStartRecording(message.backendUrl)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "STOP_RECORDING") {
    handleStopRecording()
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

  if (message?.type === "RESET_SESSION") {
    inMemoryLastBundle = null;
    chrome.storage.local.remove(["lastFullBundle"]).catch(() => {});
    mutateState((state) => ({
      ...getDefaultState(),
      backendUrl: state.backendUrl,
      micGranted: state.micGranted,
    }))
      .then((state) => sendResponse({ ok: true, state: sanitizeStateForUi(state) }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === "RECORD_DOM_EVENT") {
    const payload = message.payload;
    if (!payload) {
      sendResponse({ ok: false });
      return false;
    }

    mutateState((state) => {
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
      };
      return {
        ...state,
        events: [...state.events, record],
      };
    })
      .then((state) => {
        if (state.status === "recording") {
          const windowId = sender?.tab?.windowId ?? null;
          enqueueScreenshotCapture(windowId, payload.eventId);
        }
        sendResponse({ ok: true });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  return false;
});
