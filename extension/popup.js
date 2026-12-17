import { base64ToBlob, generateTestCode } from "./generator.js";

const statusTextEl = document.getElementById("statusText");
const metricsPanelEl = document.getElementById("metricsPanel");
const timerValueEl = document.getElementById("timerValue");
const eventCountEl = document.getElementById("eventCount");

const idleControlsEl = document.getElementById("idleControls");
const recordingControlsEl = document.getElementById("recordingControls");
const recordingInfoTextEl = document.getElementById("recordingInfoText");
const exportControlsEl = document.getElementById("exportControls");

const recordAudioCheckbox = document.getElementById("recordAudioCheckbox");
const recordJsErrorsCheckbox = document.getElementById("recordJsErrorsCheckbox");
const micPermissionWrap = document.getElementById("micPermissionWrap");
const micPermissionBtn = document.getElementById("micPermissionBtn");
const startBtn = document.getElementById("startBtn");
const openReviewEmptyBtn = document.getElementById("openReviewEmptyBtn");
const stopBtn = document.getElementById("stopBtn");

const openReviewBtn = document.getElementById("openReviewBtn");
const downloadCodeBtn = document.getElementById("downloadCodeBtn");
const copyCodeBtn = document.getElementById("copyCodeBtn");
const extraDownloadRow = document.getElementById("extraDownloadRow");
const downloadAudioBtn = document.getElementById("downloadAudioBtn");
const downloadJsonBtn = document.getElementById("downloadJsonBtn");
const resetBtn = document.getElementById("resetBtn");

const backendUrlInput = document.getElementById("backendUrl");
const uploadServerBtn = document.getElementById("uploadServerBtn");
const feedbackBox = document.getElementById("feedbackBox");

const watchSectionEl = document.getElementById("watchSection");
const watchEnabledCheckbox = document.getElementById("watchEnabledCheckbox");
const watchToastCheckbox = document.getElementById("watchToastCheckbox");
const watchSiteStatusEl = document.getElementById("watchSiteStatus");
const watchLiveBarEl = document.getElementById("watchLiveBar");
const watchBufferCountEl = document.getElementById("watchBufferCount");
const watchSlotRowEl = document.getElementById("watchSlotRow");
const watchOpenReviewNowBtn = document.getElementById("watchOpenReviewNowBtn");
const watchQuickRowEl = document.getElementById("watchQuickRow");
const watchQuickOriginBtn = document.getElementById("watchQuickOriginBtn");
const watchQuickPathBtn = document.getElementById("watchQuickPathBtn");
const watchPatternInput = document.getElementById("watchPatternInput");
const watchAddBtn = document.getElementById("watchAddBtn");
const watchRuleListEl = document.getElementById("watchRuleList");
const watchIncidentsPanelEl = document.getElementById("watchIncidentsPanel");
const watchIncidentsTitleEl = document.getElementById("watchIncidentsTitle");
const clearWatchIncidentsBtn = document.getElementById("clearWatchIncidentsBtn");
const watchIncidentListEl = document.getElementById("watchIncidentList");

let timerIntervalId = null;
let currentState = null;
let currentWatchConfig = { enabled: true, showInPageToast: true, rules: [] };
let currentWatchIncidents = [];
let currentTabInfo = {
  tabId: null,
  url: "",
  matchedRule: null,
  bufferedStepCount: 0,
  maxBufferSteps: 3,
  suggestions: [],
};

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
  const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function showFeedback(text, kind = "info") {
  feedbackBox.textContent = text;
  feedbackBox.className = `message-box visible ${
    kind === "success" ? "success" : kind === "error" ? "error" : ""
  }`;
}

function clearFeedback() {
  feedbackBox.textContent = "";
  feedbackBox.className = "message-box";
}

function sendBackgroundMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function updateTimerDisplay(state) {
  if (state?.status === "recording" && state.startedAtEpochMs) {
    timerValueEl.textContent = formatDuration(Date.now() - state.startedAtEpochMs);
  } else if (state?.lastBundle?.durationMs != null) {
    timerValueEl.textContent = formatDuration(state.lastBundle.durationMs);
  } else {
    timerValueEl.textContent = "00:00";
  }
}

function syncAudioToggleUi(recordAudio) {
  recordAudioCheckbox.checked = Boolean(recordAudio);
  micPermissionWrap.hidden = !recordAudioCheckbox.checked;
}

function renderState(state) {
  currentState = state;
  if (state.backendUrl && document.activeElement !== backendUrlInput) {
    backendUrlInput.value = state.backendUrl;
  }

  syncAudioToggleUi(state.recordAudio);
  if (recordJsErrorsCheckbox) {
    recordJsErrorsCheckbox.checked = state.recordJsErrors !== false;
  }

  eventCountEl.textContent = String(state.events?.length ?? state.lastBundle?.events?.length ?? 0);
  updateTimerDisplay(state);

  if (timerIntervalId) {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
  }

  statusTextEl.className = "status-text";
  metricsPanelEl.classList.remove("recording-active");

  if (state.status === "recording") {
    statusTextEl.textContent = "Aufnahme läuft";
    statusTextEl.classList.add("recording");
    metricsPanelEl.classList.add("recording-active");
    const errSuffix = state.recordJsErrors !== false ? ", JS-Fehler" : "";
    recordingInfoTextEl.innerHTML = state.recordAudio
      ? `Aufnahme aktiv: DOM-Events, Screenshots${errSuffix} &amp; Mikrofon-Audio. Passwörter werden als <code style="font-family: monospace;">***MASKED***</code> maskiert.`
      : `Aufnahme aktiv: DOM-Events, Screenshots${errSuffix} (ohne Audio). Passwörter werden als <code style="font-family: monospace;">***MASKED***</code> maskiert.`;
    idleControlsEl.hidden = true;
    recordingControlsEl.hidden = false;
    exportControlsEl.hidden = true;
    startBtn.disabled = true;
    stopBtn.disabled = false;
    timerIntervalId = setInterval(() => updateTimerDisplay(currentState), 500);
  } else if (state.status === "stopped" || state.status === "done" || state.status === "uploading") {
    statusTextEl.textContent =
      state.status === "uploading"
        ? "Server-Upload..."
        : state.status === "done"
        ? "Fertig (gesendet)"
        : "Fertig (lokal bereit)";
    if (state.status === "done" || state.status === "stopped") {
      statusTextEl.classList.add("done");
    }
    idleControlsEl.hidden = true;
    recordingControlsEl.hidden = true;
    exportControlsEl.hidden = !state.hasBufferedBundle;
    if (!state.hasBufferedBundle) {
      idleControlsEl.hidden = false;
      startBtn.disabled = false;
    }
    const hasAudio = Boolean(state.lastBundle?.hasAudio);
    downloadAudioBtn.hidden = !hasAudio;
    downloadAudioBtn.disabled = !hasAudio;
    extraDownloadRow.style.gridTemplateColumns = hasAudio ? "1fr 1fr" : "1fr";
    uploadServerBtn.disabled = state.status === "uploading";
  } else {
    statusTextEl.textContent = "Bereit";
    idleControlsEl.hidden = false;
    recordingControlsEl.hidden = true;
    exportControlsEl.hidden = true;
    startBtn.disabled = false;
    stopBtn.disabled = true;
  }

  if (watchSectionEl) {
    watchSectionEl.hidden = state.status === "recording";
  }

  micPermissionBtn.textContent = state.micGranted
    ? "Mikrofon freigegeben (erneut prüfen)"
    : "Mikrofon-Berechtigung prüfen / freigeben";
}

function formatIncidentTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString("de-DE", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

function shortenUrlLabel(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return `${u.host}${u.pathname}`;
  } catch {
    return String(rawUrl || "");
  }
}

function renderWatchState() {
  if (!watchRuleListEl) return;
  const rules = Array.isArray(currentWatchConfig?.rules) ? currentWatchConfig.rules : [];
  watchEnabledCheckbox.checked = currentWatchConfig?.enabled !== false;
  watchToastCheckbox.checked = currentWatchConfig?.showInPageToast !== false;

  const matcher = globalThis.RecordAndPlayWatchlist;
  const matched =
    currentWatchConfig?.enabled !== false && matcher && currentTabInfo.url
      ? matcher.findMatchingWatchRule(currentTabInfo.url, currentWatchConfig)
      : null;

  if (!currentTabInfo.url || !/^https?:/i.test(currentTabInfo.url)) {
    watchSiteStatusEl.textContent = "Keine Web-URL";
    watchSiteStatusEl.className = "watch-site-status";
  } else if (currentWatchConfig?.enabled === false) {
    watchSiteStatusEl.textContent = "Pausiert";
    watchSiteStatusEl.className = "watch-site-status";
  } else if (matched) {
    watchSiteStatusEl.textContent = "Überwacht";
    watchSiteStatusEl.className = "watch-site-status active";
  } else {
    watchSiteStatusEl.textContent = "Seite nicht überwacht";
    watchSiteStatusEl.className = "watch-site-status";
  }

  if (watchLiveBarEl) {
    if (matched) {
      const maxSteps = Number(currentTabInfo.maxBufferSteps || 3);
      const stepCount = Math.min(maxSteps, Math.max(0, Number(currentTabInfo.bufferedStepCount || 0)));
      watchLiveBarEl.hidden = false;
      if (watchBufferCountEl) {
        watchBufferCountEl.textContent = `${stepCount} / ${maxSteps} Schritte gepuffert`;
      }
      if (watchSlotRowEl) {
        Array.from(watchSlotRowEl.querySelectorAll("[data-slot]")).forEach((slotEl) => {
          const idx = Number(slotEl.getAttribute("data-slot") || 0);
          slotEl.classList.toggle("filled", idx <= stepCount);
        });
      }
      if (watchOpenReviewNowBtn) {
        watchOpenReviewNowBtn.textContent =
          stepCount > 0 ? `In Review öffnen (${stepCount})` : "Review-Tab öffnen";
      }
    } else {
      watchLiveBarEl.hidden = true;
    }
  }

  const suggestions = Array.isArray(currentTabInfo.suggestions) ? currentTabInfo.suggestions : [];
  if (suggestions.length > 0) {
    watchQuickRowEl.hidden = false;
    const originSuggestion = suggestions[0];
    const originExists = rules.some(
      (r) => r.pattern.toLowerCase() === originSuggestion.pattern.toLowerCase()
    );
    watchQuickOriginBtn.textContent = originExists
      ? "Domain bereits aktiv"
      : originSuggestion.label;
    watchQuickOriginBtn.disabled = originExists;
    watchQuickOriginBtn.dataset.pattern = originSuggestion.pattern;

    if (suggestions[1]) {
      const pathSuggestion = suggestions[1];
      const pathExists = rules.some(
        (r) => r.pattern.toLowerCase() === pathSuggestion.pattern.toLowerCase()
      );
      watchQuickPathBtn.hidden = false;
      watchQuickPathBtn.textContent = pathExists ? "Pfad bereits aktiv" : pathSuggestion.label;
      watchQuickPathBtn.disabled = pathExists;
      watchQuickPathBtn.dataset.pattern = pathSuggestion.pattern;
    } else {
      watchQuickPathBtn.hidden = true;
    }
  } else {
    watchQuickRowEl.hidden = true;
  }

  watchRuleListEl.innerHTML = "";
  if (rules.length === 0) {
    const emptyEl = document.createElement("div");
    emptyEl.className = "hint";
    emptyEl.style.marginTop = "0";
    emptyEl.textContent =
      "Noch keine URLs hinterlegt. Sub-URLs & Wildcards (*) werden automatisch abgedeckt.";
    watchRuleListEl.appendChild(emptyEl);
  } else {
    for (const rule of rules) {
      const row = document.createElement("div");
      row.className = "watch-rule-item";

      const left = document.createElement("label");
      left.className = "watch-rule-left";
      left.style.marginBottom = "0";
      left.style.cursor = "pointer";

      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.checked = rule.enabled !== false;
      chk.addEventListener("change", () => {
        void updateWatchConfig({
          ...currentWatchConfig,
          rules: rules.map((r) =>
            r.id === rule.id ? { ...r, enabled: Boolean(chk.checked) } : r
          ),
        });
      });

      const txt = document.createElement("span");
      txt.className = `watch-rule-pattern${rule.enabled === false ? " disabled" : ""}`;
      txt.title = rule.pattern;
      txt.textContent = rule.pattern;

      left.appendChild(chk);
      left.appendChild(txt);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "watch-remove-btn";
      delBtn.title = "Regel entfernen";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", () => {
        void updateWatchConfig({
          ...currentWatchConfig,
          rules: rules.filter((r) => r.id !== rule.id),
        });
      });

      row.appendChild(left);
      row.appendChild(delBtn);
      watchRuleListEl.appendChild(row);
    }
  }

  const incidents = Array.isArray(currentWatchIncidents) ? currentWatchIncidents : [];
  if (incidents.length === 0) {
    watchIncidentsPanelEl.hidden = true;
    watchIncidentListEl.innerHTML = "";
  } else {
    watchIncidentsPanelEl.hidden = false;
    watchIncidentsTitleEl.textContent = `Auto-Vorfälle (${incidents.length})`;
    watchIncidentListEl.innerHTML = "";

    for (const inc of incidents) {
      const card = document.createElement("div");
      card.className = "watch-incident-item";

      const info = document.createElement("div");
      info.className = "watch-incident-info";

      const msg = document.createElement("div");
      msg.className = "watch-incident-msg";
      msg.title = inc.headline || "JavaScript-Fehler";
      msg.textContent = inc.headline || "JavaScript-Fehler";

      const meta = document.createElement("div");
      meta.className = "watch-incident-meta";
      const parts = [
        formatIncidentTime(inc.recordedAt),
        `${inc.priorStepCount ?? 0} Schritte`,
        inc.errorCount > 1 ? `${inc.errorCount} Fehler` : null,
        inc.hasDomSnapshot ? "DOM" : null,
        shortenUrlLabel(inc.startUrl),
      ].filter(Boolean);
      meta.textContent = parts.join(" · ");

      info.appendChild(msg);
      info.appendChild(meta);

      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "watch-open-btn";
      openBtn.textContent = "Öffnen";
      openBtn.addEventListener("click", async () => {
        clearFeedback();
        openBtn.disabled = true;
        try {
          const res = await sendBackgroundMessage({
            type: "OPEN_WATCH_INCIDENT",
            incidentId: inc.sessionId,
          });
          if (!res?.ok) {
            throw new Error(res?.error || "Vorfall konnte nicht geöffnet werden.");
          }
        } catch (err) {
          showFeedback(err.message, "error");
        } finally {
          openBtn.disabled = false;
        }
      });

      card.appendChild(info);
      card.appendChild(openBtn);
      watchIncidentListEl.appendChild(card);
    }
  }
}

async function updateWatchConfig(nextConfig) {
  const res = await sendBackgroundMessage({
    type: "UPDATE_WATCH_CONFIG",
    watchConfig: nextConfig,
  });
  if (res?.ok && res.watchConfig) {
    currentWatchConfig = res.watchConfig;
  }
  const tabInfo = await sendBackgroundMessage({ type: "GET_ACTIVE_TAB_INFO" }).catch(() => null);
  if (tabInfo?.ok) {
    currentTabInfo = tabInfo;
  }
  renderWatchState();
}

async function addWatchPattern(rawPattern) {
  clearFeedback();
  const matcher = globalThis.RecordAndPlayWatchlist;
  const normalized = matcher
    ? matcher.normalizeWatchPattern(rawPattern)
    : String(rawPattern || "").trim();
  if (!normalized) {
    showFeedback("Bitte eine gültige URL oder ein Pattern (z.B. http://localhost:3000/*) eingeben.", "error");
    return;
  }
  const existing = Array.isArray(currentWatchConfig?.rules) ? currentWatchConfig.rules : [];
  if (existing.some((r) => r.pattern.toLowerCase() === normalized.toLowerCase())) {
    showFeedback(`Regel „${normalized}“ ist bereits vorhanden.`, "info");
    return;
  }
  const nextRules = [
    ...existing,
    {
      id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      pattern: normalized,
      enabled: true,
      createdAt: new Date().toISOString(),
    },
  ];
  await updateWatchConfig({
    ...currentWatchConfig,
    enabled: true,
    rules: nextRules,
  });
  if (watchPatternInput) {
    watchPatternInput.value = "";
  }
  showFeedback(`Watchlist-Regel „${normalized}“ aktiviert.`, "success");
}

async function loadWatchState() {
  try {
    const [watchRes, tabRes] = await Promise.all([
      sendBackgroundMessage({ type: "GET_WATCH_STATE" }),
      sendBackgroundMessage({ type: "GET_ACTIVE_TAB_INFO" }),
    ]);
    if (watchRes?.ok) {
      currentWatchConfig = watchRes.watchConfig || currentWatchConfig;
      currentWatchIncidents = Array.isArray(watchRes.incidents) ? watchRes.incidents : [];
    }
    if (tabRes?.ok) {
      currentTabInfo = tabRes;
    }
    renderWatchState();
  } catch {
    // Ignore transient watch load errors
  }
}

async function loadInitialState() {
  try {
    const res = await sendBackgroundMessage({ type: "GET_STATE" });
    if (res?.ok && res.state) {
      renderState(res.state);
    }
  } catch (err) {
    showFeedback(`Status konnte nicht geladen werden: ${err.message}`, "error");
  }
}

recordAudioCheckbox.addEventListener("change", async () => {
  const enabled = Boolean(recordAudioCheckbox.checked);
  micPermissionWrap.hidden = !enabled;
  const res = await sendBackgroundMessage({ type: "SET_RECORD_AUDIO", recordAudio: enabled });
  if (res?.state) {
    currentState = res.state;
  }
});

if (recordJsErrorsCheckbox) {
  recordJsErrorsCheckbox.addEventListener("change", async () => {
    const enabled = Boolean(recordJsErrorsCheckbox.checked);
    const res = await sendBackgroundMessage({ type: "SET_RECORD_JS_ERRORS", recordJsErrors: enabled });
    if (res?.state) {
      currentState = res.state;
    }
  });
}

backendUrlInput.addEventListener("change", async () => {
  const cleaned = backendUrlInput.value.trim().replace(/\/+$/, "");
  backendUrlInput.value = cleaned || "http://localhost:3000";
  await sendBackgroundMessage({ type: "SET_BACKEND_URL", backendUrl: backendUrlInput.value });
});

micPermissionBtn.addEventListener("click", async () => {
  clearFeedback();
  micPermissionBtn.disabled = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    const res = await sendBackgroundMessage({ type: "SET_MIC_GRANTED", granted: true });
    if (res?.state) renderState(res.state);
    showFeedback("Mikrofon-Berechtigung dauerhaft gespeichert.", "success");
  } catch (err) {
    await sendBackgroundMessage({ type: "SET_MIC_GRANTED", granted: false });
    showFeedback(
      `Mikrofon wurde nicht freigegeben (${err.name || err.message}).`,
      "error"
    );
  } finally {
    micPermissionBtn.disabled = false;
  }
});

startBtn.addEventListener("click", async () => {
  clearFeedback();
  startBtn.disabled = true;
  try {
    const res = await sendBackgroundMessage({
      type: "START_RECORDING",
      recordAudio: Boolean(recordAudioCheckbox.checked),
      recordJsErrors: recordJsErrorsCheckbox ? Boolean(recordJsErrorsCheckbox.checked) : true,
    });
    if (!res?.ok) {
      throw new Error(res?.error || "Aufnahme konnte nicht gestartet werden.");
    }
    renderState(res.state);
    showFeedback("Aufnahme aktiv. Navigiere und interagiere mit der Web-App.", "info");
  } catch (err) {
    showFeedback(err.message, "error");
    startBtn.disabled = false;
  }
});

stopBtn.addEventListener("click", async () => {
  clearFeedback();
  stopBtn.disabled = true;
  statusTextEl.textContent = "Wird abgeschlossen...";
  try {
    const stopRes = await sendBackgroundMessage({ type: "STOP_RECORDING" });
    if (!stopRes?.ok) {
      throw new Error(stopRes?.error || "Aufnahme konnte nicht beendet werden.");
    }
    renderState(stopRes.state);
    showFeedback(
      `Aufnahme beendet (${stopRes.bundle?.events?.length || 0} Events). Playwright-TS-Code kann direkt geladen oder im Review-Tab abgespielt werden.`,
      "success"
    );
  } catch (err) {
    showFeedback(err.message, "error");
    await loadInitialState();
  }
});

async function openReviewTab() {
  await sendBackgroundMessage({ type: "OPEN_REVIEW_TAB" });
}

openReviewBtn.addEventListener("click", () => void openReviewTab());
openReviewEmptyBtn.addEventListener("click", () => void openReviewTab());

async function fetchBufferedBundle() {
  const res = await sendBackgroundMessage({ type: "GET_LAST_BUNDLE" });
  if (!res?.ok || !res.bundle) {
    throw new Error("Keine gepufferte Session gefunden.");
  }
  return res.bundle;
}

downloadCodeBtn.addEventListener("click", async () => {
  clearFeedback();
  try {
    const bundle = await fetchBufferedBundle();
    const generated = generateTestCode(bundle);
    triggerDownload(
      new Blob([generated.code], { type: "text/plain;charset=utf-8" }),
      generated.filename
    );
    showFeedback(`${generated.filename} lokal heruntergeladen.`, "success");
  } catch (err) {
    showFeedback(err.message, "error");
  }
});

copyCodeBtn.addEventListener("click", async () => {
  clearFeedback();
  try {
    const bundle = await fetchBufferedBundle();
    const generated = generateTestCode(bundle);
    await navigator.clipboard.writeText(generated.code);
    showFeedback("Playwright-Code in die Zwischenablage kopiert.", "success");
  } catch (err) {
    showFeedback(err.message, "error");
  }
});

downloadAudioBtn.addEventListener("click", async () => {
  clearFeedback();
  try {
    const bundle = await fetchBufferedBundle();
    if (!bundle.audioBase64) {
      throw new Error("Keine Audiodatei in dieser Aufnahme vorhanden.");
    }
    const audioBlob = base64ToBlob(bundle.audioBase64, bundle.audioMimeType || "audio/webm");
    triggerDownload(audioBlob, `audio-${bundle.sessionId || Date.now()}.webm`);
    showFeedback("Audio (.webm) lokal gespeichert.", "success");
  } catch (err) {
    showFeedback(err.message, "error");
  }
});

downloadJsonBtn.addEventListener("click", async () => {
  clearFeedback();
  try {
    const bundle = await fetchBufferedBundle();
    triggerDownload(
      new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" }),
      `session-${bundle.sessionId || Date.now()}.json`
    );
    showFeedback("session.json lokal gespeichert.", "success");
  } catch (err) {
    showFeedback(err.message, "error");
  }
});

uploadServerBtn.addEventListener("click", async () => {
  clearFeedback();
  uploadServerBtn.disabled = true;
  const backendUrl = backendUrlInput.value.trim().replace(/\/+$/, "") || "http://localhost:3000";
  try {
    const uploadRes = await sendBackgroundMessage({
      type: "UPLOAD_LAST_SESSION",
      backendUrl,
    });
    if (uploadRes?.state) renderState(uploadRes.state);
    if (uploadRes?.ok) {
      showFeedback(
        `Session ${uploadRes.result?.sessionId || ""} an Test-Studio-Server übertragen.`,
        "success"
      );
    } else {
      throw new Error(uploadRes?.error || "Server nicht erreichbar.");
    }
  } catch (err) {
    showFeedback(err.message, "error");
  } finally {
    uploadServerBtn.disabled = false;
  }
});

resetBtn.addEventListener("click", async () => {
  clearFeedback();
  const res = await sendBackgroundMessage({ type: "RESET_SESSION" });
  if (res?.state) renderState(res.state);
});

if (watchEnabledCheckbox) {
  watchEnabledCheckbox.addEventListener("change", () => {
    void updateWatchConfig({
      ...currentWatchConfig,
      enabled: Boolean(watchEnabledCheckbox.checked),
    });
  });
}

if (watchToastCheckbox) {
  watchToastCheckbox.addEventListener("change", () => {
    void updateWatchConfig({
      ...currentWatchConfig,
      showInPageToast: Boolean(watchToastCheckbox.checked),
    });
  });
}

if (watchQuickOriginBtn) {
  watchQuickOriginBtn.addEventListener("click", () => {
    const p = watchQuickOriginBtn.dataset.pattern;
    if (p) void addWatchPattern(p);
  });
}

if (watchQuickPathBtn) {
  watchQuickPathBtn.addEventListener("click", () => {
    const p = watchQuickPathBtn.dataset.pattern;
    if (p) void addWatchPattern(p);
  });
}

if (watchAddBtn) {
  watchAddBtn.addEventListener("click", () => {
    void addWatchPattern(watchPatternInput?.value || "");
  });
}

if (watchPatternInput) {
  watchPatternInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void addWatchPattern(watchPatternInput.value);
    }
  });
}

if (clearWatchIncidentsBtn) {
  clearWatchIncidentsBtn.addEventListener("click", async () => {
    clearFeedback();
    const res = await sendBackgroundMessage({ type: "CLEAR_WATCH_INCIDENTS" });
    if (res?.ok) {
      currentWatchIncidents = [];
      renderWatchState();
      showFeedback("Auto-Vorfälle geleert.", "info");
    }
  });
}

if (watchOpenReviewNowBtn) {
  watchOpenReviewNowBtn.addEventListener("click", async () => {
    clearFeedback();
    watchOpenReviewNowBtn.disabled = true;
    try {
      const res = await sendBackgroundMessage({
        type: "OPEN_WATCH_BUFFER",
        tabId: currentTabInfo.tabId ?? null,
      });
      if (!res?.ok) {
        throw new Error(res?.error || "Review-Tab konnte nicht geöffnet werden.");
      }
    } catch (err) {
      showFeedback(err.message, "error");
    } finally {
      watchOpenReviewNowBtn.disabled = false;
    }
  });
}

chrome.runtime.onMessage.addListener((message) => {
  if (
    message?.type === "WATCH_BUFFER_UPDATED" &&
    (currentTabInfo.tabId == null || message.tabId === currentTabInfo.tabId)
  ) {
    currentTabInfo = {
      ...currentTabInfo,
      bufferedStepCount: Number(message.stepCount || 0),
    };
    renderWatchState();
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  if (changes.recordingState) {
    loadInitialState();
  }
  if (changes.watchConfig || changes.watchIncidents) {
    void loadWatchState();
  }
});

loadInitialState();
void loadWatchState();
