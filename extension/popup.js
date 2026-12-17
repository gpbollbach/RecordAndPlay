const statusTextEl = document.getElementById("statusText");
const openHelpLink = document.getElementById("openHelpLink");
const firstRunWelcomeCard = document.getElementById("firstRunWelcomeCard");
const welcomeShowHelpBtn = document.getElementById("welcomeShowHelpBtn");
const welcomeDismissBtn = document.getElementById("welcomeDismissBtn");
const capturePanelEl = document.getElementById("capturePanel");
const recordingStateViewEl = document.getElementById("recordingStateView");
const standbyStateViewEl = document.getElementById("standbyStateView");
const timerValueEl = document.getElementById("timerValue");
const eventCountEl = document.getElementById("eventCount");
const recordingInfoTextEl = document.getElementById("recordingInfoText");

const tabModeTitleEl = document.getElementById("tabModeTitle");
const tabModeSubEl = document.getElementById("tabModeSub");

const recordAudioCheckbox = document.getElementById("recordAudioCheckbox");
const recordJsErrorsCheckbox = document.getElementById("recordJsErrorsCheckbox");
const watchToastCheckbox = document.getElementById("watchToastCheckbox");
const optionsSummaryMetaEl = document.getElementById("optionsSummaryMeta");
const micPermissionWrap = document.getElementById("micPermissionWrap");
const micPermissionBtn = document.getElementById("micPermissionBtn");

const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const openReviewBtn = document.getElementById("openReviewBtn");
const resetBtn = document.getElementById("resetBtn");

const feedbackBox = document.getElementById("feedbackBox");

const watchSectionEl = document.getElementById("watchSection");
const watchEnabledCheckbox = document.getElementById("watchEnabledCheckbox");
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

function updateTimerDisplay(state) {
  if (state?.status === "recording" && state.startedAtEpochMs) {
    timerValueEl.textContent = formatDuration(Date.now() - state.startedAtEpochMs);
  } else {
    timerValueEl.textContent = "00:00";
  }
}

function syncOptionsSummary() {
  if (!optionsSummaryMetaEl) return;
  const active = [];
  if (recordAudioCheckbox?.checked) active.push("Audio");
  if (recordJsErrorsCheckbox?.checked !== false) active.push("JS-Fehler");
  if (watchToastCheckbox?.checked !== false) active.push("Overlay");
  optionsSummaryMetaEl.textContent = active.length > 0 ? active.join(" · ") : "Keine";
}

function syncAudioToggleUi(recordAudio) {
  recordAudioCheckbox.checked = Boolean(recordAudio);
  micPermissionWrap.hidden = !recordAudioCheckbox.checked;
  syncOptionsSummary();
}

function getMatchedRuleForCurrentTab() {
  const matcher = globalThis.RecordAndPlayWatchlist;
  if (currentWatchConfig?.enabled === false || !matcher || !currentTabInfo.url) {
    return null;
  }
  return matcher.findMatchingWatchRule(currentTabInfo.url, currentWatchConfig);
}

function renderState(state) {
  currentState = state;
  syncAudioToggleUi(state.recordAudio);
  if (recordJsErrorsCheckbox) {
    recordJsErrorsCheckbox.checked = state.recordJsErrors !== false;
  }
  syncOptionsSummary();

  eventCountEl.textContent = String(state.events?.length ?? 0);
  updateTimerDisplay(state);

  if (timerIntervalId) {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
  }

  const isRecording = state.status === "recording";
  capturePanelEl.classList.toggle("recording-active", isRecording);
  recordingStateViewEl.hidden = !isRecording;
  standbyStateViewEl.hidden = isRecording;
  if (watchSectionEl) {
    watchSectionEl.hidden = isRecording;
  }

  if (isRecording) {
    if (firstRunWelcomeCard) firstRunWelcomeCard.hidden = true;
    if (openHelpLink) openHelpLink.classList.remove("highlight");
    statusTextEl.textContent = "Aufnahme läuft";
    statusTextEl.className = "status-text recording";
    const errSuffix = state.recordJsErrors !== false ? ", JS-Fehler" : "";
    recordingInfoTextEl.innerHTML = state.recordAudio
      ? `Aufnahme aktiv: DOM-Events, Screenshots${errSuffix} &amp; Mikrofon-Audio. Passwörter werden als <code class="mono">***MASKED***</code> maskiert.`
      : `Aufnahme aktiv: DOM-Events, Screenshots${errSuffix} (ohne Audio). Passwörter werden als <code class="mono">***MASKED***</code> maskiert.`;
    startBtn.disabled = true;
    stopBtn.disabled = false;
    timerIntervalId = setInterval(() => updateTimerDisplay(currentState), 500);
  } else {
    startBtn.disabled = false;
    stopBtn.disabled = true;
    const hasBuffered = Boolean(state.hasBufferedBundle && state.lastBundleMeta);
    const bufferedEvents = state.lastBundleMeta?.events?.length ?? 0;
    if (hasBuffered) {
      openReviewBtn.textContent = `Letzte Session öffnen (${bufferedEvents} Events)`;
      resetBtn.hidden = false;
    } else {
      openReviewBtn.textContent = "Review-Tab öffnen";
      resetBtn.hidden = true;
    }
    renderStandbySummary();
  }

  micPermissionBtn.textContent = state.micGranted
    ? "Mikrofon freigegeben (erneut prüfen)"
    : "Mikrofon-Berechtigung prüfen / freigeben";
}

function renderStandbySummary() {
  if (!currentState || currentState.status === "recording") return;
  const matched = getMatchedRuleForCurrentTab();
  const isWebUrl = Boolean(currentTabInfo.url && /^https?:/i.test(currentTabInfo.url));

  if (!isWebUrl) {
    statusTextEl.textContent = "Bereit";
    statusTextEl.className = "status-text";
    tabModeTitleEl.textContent = "Bereit für Aufnahme";
    tabModeSubEl.textContent = "Keine Web-URL im aktiven Tab";
    tabModeSubEl.className = "standby-sub";
  } else if (currentWatchConfig?.enabled === false) {
    statusTextEl.textContent = "Pausiert";
    statusTextEl.className = "status-text";
    tabModeTitleEl.textContent = "URL-Auto-Schutz pausiert";
    tabModeSubEl.textContent = shortenUrlLabel(currentTabInfo.url);
    tabModeSubEl.className = "standby-sub";
  } else if (matched) {
    statusTextEl.textContent = "Auto-Schutz";
    statusTextEl.className = "status-text watch";
    tabModeTitleEl.textContent = "Auto-Schutz aktiv";
    tabModeSubEl.textContent = `Regel: ${matched.pattern}`;
    tabModeSubEl.className = "standby-sub watch";
  } else {
    statusTextEl.textContent = "Bereit";
    statusTextEl.className = "status-text";
    tabModeTitleEl.textContent = "Bereit für Aufnahme";
    tabModeSubEl.textContent = `${shortenUrlLabel(currentTabInfo.url)} · nicht überwacht`;
    tabModeSubEl.className = "standby-sub";
  }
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
  syncOptionsSummary();

  const matched = getMatchedRuleForCurrentTab();
  renderStandbySummary();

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
    watchSiteStatusEl.textContent = "Nicht überwacht";
    watchSiteStatusEl.className = "watch-site-status";
  }

  if (watchLiveBarEl) {
    if (matched) {
      const maxSteps = Number(currentTabInfo.maxBufferSteps || 3);
      const stepCount = Math.min(maxSteps, Math.max(0, Number(currentTabInfo.bufferedStepCount || 0)));
      watchLiveBarEl.hidden = false;
      if (watchBufferCountEl) {
        watchBufferCountEl.textContent = `${stepCount} / ${maxSteps} gepuffert`;
      }
      if (watchSlotRowEl) {
        Array.from(watchSlotRowEl.querySelectorAll("[data-slot]")).forEach((slotEl) => {
          const idx = Number(slotEl.getAttribute("data-slot") || 0);
          slotEl.classList.toggle("filled", idx <= stepCount);
        });
      }
      if (watchOpenReviewNowBtn) {
        watchOpenReviewNowBtn.textContent =
          stepCount > 0 ? `In Review öffnen (${stepCount})` : "In Review öffnen";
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
    emptyEl.textContent =
      "Noch keine URLs hinterlegt. Sub-URLs & Wildcards (*) werden automatisch abgedeckt.";
    watchRuleListEl.appendChild(emptyEl);
  } else {
    for (const rule of rules) {
      const row = document.createElement("div");
      row.className = "watch-rule-item";

      const left = document.createElement("label");
      left.className = "watch-rule-left";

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
  showFeedback(`URL-Auto-Schutz für „${normalized}“ aktiviert.`, "success");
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
  syncOptionsSummary();
  const res = await sendBackgroundMessage({ type: "SET_RECORD_AUDIO", recordAudio: enabled });
  if (res?.state) {
    currentState = res.state;
  }
});

if (recordJsErrorsCheckbox) {
  recordJsErrorsCheckbox.addEventListener("change", async () => {
    const enabled = Boolean(recordJsErrorsCheckbox.checked);
    syncOptionsSummary();
    const res = await sendBackgroundMessage({ type: "SET_RECORD_JS_ERRORS", recordJsErrors: enabled });
    if (res?.state) {
      currentState = res.state;
    }
  });
}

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
  statusTextEl.textContent = "Öffne Review...";
  try {
    const stopRes = await sendBackgroundMessage({
      type: "STOP_RECORDING",
      openReviewTab: true,
    });
    if (!stopRes?.ok) {
      throw new Error(stopRes?.error || "Aufnahme konnte nicht beendet werden.");
    }
    renderState(stopRes.state);
  } catch (err) {
    showFeedback(err.message, "error");
    await loadInitialState();
  }
});

openReviewBtn.addEventListener("click", async () => {
  clearFeedback();
  try {
    await sendBackgroundMessage({ type: "OPEN_REVIEW_TAB" });
  } catch (err) {
    showFeedback(err.message, "error");
  }
});

resetBtn.addEventListener("click", async () => {
  clearFeedback();
  const res = await sendBackgroundMessage({ type: "RESET_SESSION" });
  if (res?.state) renderState(res.state);
  showFeedback("Zwischengespeicherte Session verworfen.", "info");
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
    syncOptionsSummary();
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
    void loadInitialState();
  }
  if (changes.watchConfig || changes.watchIncidents) {
    void loadWatchState();
  }
});

async function dismissFirstRunWelcome() {
  if (firstRunWelcomeCard) {
    firstRunWelcomeCard.hidden = true;
  }
  if (openHelpLink) {
    openHelpLink.classList.remove("highlight");
  }
  try {
    await chrome.storage.local.set({ onboardingPopupDismissed: true });
  } catch {
    // Ignore storage error
  }
}

async function initFirstRunWelcome() {
  if (!firstRunWelcomeCard) return;
  try {
    const res = await chrome.storage.local.get(["onboardingPopupDismissed"]);
    const dismissed = Boolean(res?.onboardingPopupDismissed);
    const isRecording = currentState?.status === "recording";
    const show = !dismissed && !isRecording;
    firstRunWelcomeCard.hidden = !show;
    if (openHelpLink) {
      openHelpLink.classList.toggle("highlight", show);
    }
  } catch {
    // Leave hidden if storage check fails
  }
}

if (welcomeShowHelpBtn) {
  welcomeShowHelpBtn.addEventListener("click", async () => {
    await dismissFirstRunWelcome();
    const url = chrome.runtime?.getURL ? chrome.runtime.getURL("welcome.html") : "welcome.html";
    if (chrome.tabs?.create) {
      await chrome.tabs.create({ url, active: true }).catch(() => {});
    }
  });
}

if (welcomeDismissBtn) {
  welcomeDismissBtn.addEventListener("click", () => {
    void dismissFirstRunWelcome();
  });
}

if (openHelpLink) {
  openHelpLink.addEventListener("click", () => {
    void dismissFirstRunWelcome();
  });
}

const extVersionLabel = document.getElementById("extVersionLabel");
if (extVersionLabel) {
  const version = chrome.runtime?.getManifest?.()?.version;
  if (version) {
    extVersionLabel.textContent = `v${version}`;
  }
}

void initFirstRunWelcome();
void loadInitialState();
void loadWatchState();
