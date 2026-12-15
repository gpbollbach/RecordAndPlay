import { base64ToBlob, generateTestCode } from "./generator.js";

const statusTextEl = document.getElementById("statusText");
const timerValueEl = document.getElementById("timerValue");
const eventCountEl = document.getElementById("eventCount");

const idleControlsEl = document.getElementById("idleControls");
const recordingControlsEl = document.getElementById("recordingControls");
const exportControlsEl = document.getElementById("exportControls");

const micPermissionBtn = document.getElementById("micPermissionBtn");
const startBtn = document.getElementById("startBtn");
const openReviewEmptyBtn = document.getElementById("openReviewEmptyBtn");
const stopBtn = document.getElementById("stopBtn");

const frameworkSelect = document.getElementById("frameworkSelect");
const openReviewBtn = document.getElementById("openReviewBtn");
const downloadCodeBtn = document.getElementById("downloadCodeBtn");
const copyCodeBtn = document.getElementById("copyCodeBtn");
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

function renderState(state) {
  currentState = state;
  if (state.backendUrl && document.activeElement !== backendUrlInput) {
    backendUrlInput.value = state.backendUrl;
  }
  if (state.preferredFramework && document.activeElement !== frameworkSelect) {
    frameworkSelect.value = state.preferredFramework;
  }

  eventCountEl.textContent = String(state.events?.length ?? state.lastBundle?.events?.length ?? 0);
  updateTimerDisplay(state);

  if (timerIntervalId) {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
  }

  statusTextEl.className = "status-text";

  if (state.status === "recording") {
    statusTextEl.textContent = "Aufnahme läuft";
    statusTextEl.classList.add("recording");
    idleControlsEl.hidden = true;
    recordingControlsEl.hidden = false;
    exportControlsEl.hidden = true;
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
    }
    const hasAudio = Boolean(state.lastBundle?.hasAudio);
    downloadAudioBtn.disabled = !hasAudio;
    uploadServerBtn.disabled = state.status === "uploading";
  } else {
    statusTextEl.textContent = "Bereit";
    idleControlsEl.hidden = false;
    recordingControlsEl.hidden = true;
    exportControlsEl.hidden = true;
    startBtn.disabled = false;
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

frameworkSelect.addEventListener("change", async () => {
  await sendBackgroundMessage({
    type: "SET_FRAMEWORK",
    framework: frameworkSelect.value,
  });
});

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
    const res = await sendBackgroundMessage({ type: "START_RECORDING" });
    if (!res?.ok) {
      throw new Error(res?.error || "Aufnahme konnte nicht gestartet werden.");
    }
    renderState(res.state);
    showFeedback("Aufnahme aktiv. Navigiere durch die Web-App und sprich deine Schritte.", "info");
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
      `Aufnahme bereit (${stopRes.bundle?.events?.length || 0} Events). Du kannst den Playwright-Test direkt laden oder im Review-Tab nachbearbeiten.`,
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
    const generated = generateTestCode(bundle, frameworkSelect.value);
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
    const generated = generateTestCode(bundle, frameworkSelect.value);
    await navigator.clipboard.writeText(generated.code);
    showFeedback("Testcode in die Zwischenablage kopiert.", "success");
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
