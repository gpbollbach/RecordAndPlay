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

let timerIntervalId = null;
let currentState = null;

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

  micPermissionBtn.textContent = state.micGranted
    ? "Mikrofon freigegeben (erneut prüfen)"
    : "Mikrofon-Berechtigung prüfen / freigeben";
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

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.recordingState) {
    loadInitialState();
  }
});

loadInitialState();
