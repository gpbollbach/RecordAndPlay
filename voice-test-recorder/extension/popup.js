const statusTextEl = document.getElementById("statusText");
const timerValueEl = document.getElementById("timerValue");
const eventCountEl = document.getElementById("eventCount");
const backendUrlInput = document.getElementById("backendUrl");
const micPermissionBtn = document.getElementById("micPermissionBtn");
const startBtn = document.getElementById("startBtn");
const stopAndSendBtn = document.getElementById("stopAndSendBtn");
const resendBtn = document.getElementById("resendBtn");
const downloadBtn = document.getElementById("downloadBtn");
const resetBtn = document.getElementById("resetBtn");
const feedbackBox = document.getElementById("feedbackBox");

let timerIntervalId = null;
let currentState = null;

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function showFeedback(text, kind = "info") {
  feedbackBox.textContent = text;
  feedbackBox.className = `message-box visible ${kind === "success" ? "success" : kind === "error" ? "error" : ""}`;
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

function updateTimerDisplay(state) {
  if (state.status === "recording" && state.startedAtEpochMs) {
    timerValueEl.textContent = formatDuration(Date.now() - state.startedAtEpochMs);
  } else if (state.lastBundle?.durationMs != null) {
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
    startBtn.hidden = true;
    stopAndSendBtn.hidden = false;
    stopAndSendBtn.disabled = false;
    resendBtn.hidden = true;
    downloadBtn.hidden = true;
    resetBtn.hidden = true;
    micPermissionBtn.disabled = true;
    timerIntervalId = setInterval(() => updateTimerDisplay(currentState), 500);
  } else if (state.status === "uploading") {
    statusTextEl.textContent = "Übertragung läuft";
    startBtn.hidden = true;
    stopAndSendBtn.hidden = false;
    stopAndSendBtn.disabled = true;
    resendBtn.hidden = true;
    downloadBtn.hidden = true;
    resetBtn.hidden = true;
    micPermissionBtn.disabled = true;
  } else if (state.status === "stopped" || state.status === "done") {
    statusTextEl.textContent = state.status === "done" ? "Fertig" : "Aufnahme gestoppt";
    if (state.status === "done") {
      statusTextEl.classList.add("done");
    }
    startBtn.hidden = true;
    stopAndSendBtn.hidden = true;
    resendBtn.hidden = !state.hasBufferedBundle;
    resendBtn.disabled = false;
    downloadBtn.hidden = !state.hasBufferedBundle;
    downloadBtn.disabled = false;
    resetBtn.hidden = false;
    micPermissionBtn.disabled = false;
  } else {
    statusTextEl.textContent = "Bereit";
    startBtn.hidden = false;
    startBtn.disabled = false;
    stopAndSendBtn.hidden = true;
    resendBtn.hidden = true;
    downloadBtn.hidden = true;
    resetBtn.hidden = true;
    micPermissionBtn.disabled = false;
  }

  if (state.micGranted) {
    micPermissionBtn.textContent = "Mikrofon freigegeben (erneut prüfen)";
  } else {
    micPermissionBtn.textContent = "Mikrofon-Berechtigung prüfen / freigeben";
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
    showFeedback("Mikrofon-Berechtigung dauerhaft gespeichert. Du kannst jetzt starten.", "success");
  } catch (err) {
    await sendBackgroundMessage({ type: "SET_MIC_GRANTED", granted: false });
    showFeedback(
      `Mikrofon wurde nicht freigegeben (${err.name || err.message}). Bitte erlaube das Mikrofon in den Chrome-Erweiterungseinstellungen.`,
      "error"
    );
  } finally {
    micPermissionBtn.disabled = false;
  }
});

startBtn.addEventListener("click", async () => {
  clearFeedback();
  startBtn.disabled = true;
  const backendUrl = backendUrlInput.value.trim().replace(/\/+$/, "") || "http://localhost:3000";

  try {
    const res = await sendBackgroundMessage({
      type: "START_RECORDING",
      backendUrl,
    });
    if (!res?.ok) {
      throw new Error(res?.error || "Aufnahme konnte nicht gestartet werden.");
    }
    renderState(res.state);
    showFeedback("Aufnahme aktiv. Navigiere normal durch die Web-App und sprich deine Schritte.", "info");
  } catch (err) {
    showFeedback(err.message, "error");
    startBtn.disabled = false;
  }
});

stopAndSendBtn.addEventListener("click", async () => {
  clearFeedback();
  stopAndSendBtn.disabled = true;
  statusTextEl.textContent = "Export wird erstellt...";

  try {
    const stopRes = await sendBackgroundMessage({ type: "STOP_RECORDING" });
    if (!stopRes?.ok) {
      throw new Error(stopRes?.error || "Aufnahme konnte nicht beendet werden.");
    }
    renderState(stopRes.state);

    const backendUrl = backendUrlInput.value.trim().replace(/\/+$/, "") || "http://localhost:3000";
    const uploadRes = await sendBackgroundMessage({
      type: "UPLOAD_LAST_SESSION",
      backendUrl,
    });

    if (uploadRes?.state) renderState(uploadRes.state);

    if (uploadRes?.ok) {
      showFeedback(
        `Session ${uploadRes.result?.sessionId || ""} erfolgreich an das Test-Studio übertragen.`,
        "success"
      );
    } else {
      showFeedback(
        `Aufnahme gestoppt, aber Upload fehlgeschlagen (${uploadRes?.error || "Server nicht erreichbar"}). Lade unten session.json lokal herunter.`,
        "error"
      );
    }
  } catch (err) {
    showFeedback(err.message, "error");
    await loadInitialState();
  }
});

resendBtn.addEventListener("click", async () => {
  clearFeedback();
  resendBtn.disabled = true;
  const backendUrl = backendUrlInput.value.trim().replace(/\/+$/, "") || "http://localhost:3000";
  try {
    const uploadRes = await sendBackgroundMessage({
      type: "UPLOAD_LAST_SESSION",
      backendUrl,
    });
    if (uploadRes?.state) renderState(uploadRes.state);
    if (uploadRes?.ok) {
      showFeedback(`Session ${uploadRes.result?.sessionId || ""} erfolgreich übertragen.`, "success");
    } else {
      throw new Error(uploadRes?.error || "Übertragung fehlgeschlagen.");
    }
  } catch (err) {
    showFeedback(err.message, "error");
  } finally {
    resendBtn.disabled = false;
  }
});

downloadBtn.addEventListener("click", async () => {
  clearFeedback();
  try {
    const res = await sendBackgroundMessage({ type: "GET_LAST_BUNDLE" });
    if (!res?.ok || !res.bundle) {
      throw new Error("Keine gepufferte Session zum Herunterladen gefunden.");
    }
    const jsonBlob = new Blob([JSON.stringify(res.bundle, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(jsonBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `session-${res.bundle.sessionId || Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showFeedback("session.json wurde lokal gespeichert.", "success");
  } catch (err) {
    showFeedback(err.message, "error");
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
