import {
  base64ToBlob,
  formatMs,
  generateBugReportMarkdown,
  generateStandaloneReviewHtml,
  generateTestCode,
} from "./generator.js";

const sessionMetaLine = document.getElementById("sessionMetaLine");
const openJsonInput = document.getElementById("openJsonInput");
const emptyOpenJsonBtn = document.getElementById("emptyOpenJsonBtn");
const topDownloadAudioBtn = document.getElementById("topDownloadAudioBtn");
const topDownloadJsonBtn = document.getElementById("topDownloadJsonBtn");
const topDownloadHtmlBtn = document.getElementById("topDownloadHtmlBtn");
const topDownloadCodeBtn = document.getElementById("topDownloadCodeBtn");

const emptyState = document.getElementById("emptyState");
const workbenchContainer = document.getElementById("workbenchContainer");

const replayStartUrlLabel = document.getElementById("replayStartUrlLabel");
const replaySpeedSelect = document.getElementById("replaySpeedSelect");
const replayTimeoutSelect = document.getElementById("replayTimeoutSelect");
const startReplayBtn = document.getElementById("startReplayBtn");
const focusReplayTabBtn = document.getElementById("focusReplayTabBtn");
const resumeReplayBtn = document.getElementById("resumeReplayBtn");
const abortReplayBtn = document.getElementById("abortReplayBtn");
const replayStatusBar = document.getElementById("replayStatusBar");
const replayStatusText = document.getElementById("replayStatusText");
const replayStepCounter = document.getElementById("replayStepCounter");

const overrideUsernameInput = document.getElementById("overrideUsernameInput");
const overridePasswordModeSelect = document.getElementById("overridePasswordModeSelect");
const tempPasswordContainer = document.getElementById("tempPasswordContainer");
const overrideTempPasswordInput = document.getElementById("overrideTempPasswordInput");
const pauseOnUsernameCheckbox = document.getElementById("pauseOnUsernameCheckbox");

const eventFilterGroup = document.getElementById("eventFilterGroup");
const timelineList = document.getElementById("timelineList");
const stepEditor = document.getElementById("stepEditor");
const stepTimeLabel = document.getElementById("stepTimeLabel");
const stepNoteInput = document.getElementById("stepNoteInput");
const stepAssertionInput = document.getElementById("stepAssertionInput");
const stepReplayOverrideWrap = document.getElementById("stepReplayOverrideWrap");
const stepReplayOverrideInput = document.getElementById("stepReplayOverrideInput");
const stepPauseWrap = document.getElementById("stepPauseWrap");
const stepPauseCheckbox = document.getElementById("stepPauseCheckbox");
const stepPasswordHint = document.getElementById("stepPasswordHint");

const audioBar = document.getElementById("audioBar");
const audioPlayer = document.getElementById("audioPlayer");
const audioTimeLabel = document.getElementById("audioTimeLabel");
const screenshotContainer = document.getElementById("screenshotContainer");
const selectorMetaGrid = document.getElementById("selectorMetaGrid");

const generatedFilename = document.getElementById("generatedFilename");
const testNameInput = document.getElementById("testNameInput");
const parameterizeUsernameCheckbox = document.getElementById("parameterizeUsernameCheckbox");
const copyBugReportBtn = document.getElementById("copyBugReportBtn");
const downloadBugReportBtn = document.getElementById("downloadBugReportBtn");
const copyCodeBtn = document.getElementById("copyCodeBtn");
const downloadCodeBtn = document.getElementById("downloadCodeBtn");
const actionBanner = document.getElementById("actionBanner");
const codePreview = document.getElementById("codePreview");

let currentBundle = null;
let currentReplayState = null;
let selectedEventId = null;
let activePlaybackEventId = null;
let currentFilter = "all";
let audioObjectUrl = null;
let currentAudioMs = 0;
let shotModeByEventId = {};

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

function showBanner(text) {
  actionBanner.textContent = text;
  actionBanner.hidden = false;
  setTimeout(() => {
    actionBanner.hidden = true;
  }, 2400);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function persistBundleToBackground() {
  if (!currentBundle) return;
  void sendBackgroundMessage({
    type: "UPDATE_BUFFERED_BUNDLE",
    bundle: currentBundle,
  }).catch(() => {});
}

function getGeneratorOptions() {
  return {
    parameterizeUsername: Boolean(parameterizeUsernameCheckbox.checked),
  };
}

function setupAudioPlayer(bundle) {
  if (audioObjectUrl) {
    URL.revokeObjectURL(audioObjectUrl);
    audioObjectUrl = null;
  }

  const hasAudio = Boolean(bundle?.audioBase64);
  if (hasAudio) {
    const blob = base64ToBlob(bundle.audioBase64, bundle.audioMimeType || "audio/webm");
    audioObjectUrl = URL.createObjectURL(blob);
    audioPlayer.src = audioObjectUrl;
    audioBar.hidden = false;
    topDownloadAudioBtn.hidden = false;
    topDownloadAudioBtn.disabled = false;
  } else {
    audioPlayer.removeAttribute("src");
    audioBar.hidden = true;
    topDownloadAudioBtn.hidden = true;
    topDownloadAudioBtn.disabled = true;
  }
  currentAudioMs = 0;
  audioTimeLabel.textContent = `00:00.000 / ${formatMs(bundle?.durationMs || 0)}`;
}

function renderCodePreview() {
  if (!currentBundle) return;
  const result = generateTestCode(
    currentBundle,
    testNameInput.value.trim(),
    getGeneratorOptions()
  );
  generatedFilename.textContent = result.filename;
  codePreview.textContent = result.code;
}

function renderReplayControls() {
  const status = currentReplayState?.status || "idle";
  const isRunning = status === "running";
  const isPaused = status === "paused_manual";
  const isActive = isRunning || isPaused;
  const hasEvents = Boolean(currentBundle?.events?.length);

  startReplayBtn.disabled = !hasEvents || isActive;
  focusReplayTabBtn.hidden = !isActive;
  resumeReplayBtn.hidden = !isPaused;
  abortReplayBtn.hidden = !isActive;

  replayStatusBar.className = "replay-status-bar";
  if (status === "idle") {
    replayStatusBar.hidden = true;
    replayStatusText.textContent = "";
    replayStepCounter.textContent = "";
    return;
  }

  replayStatusBar.hidden = false;
  const total = currentReplayState?.totalSteps || currentBundle?.events?.length || 0;
  const currentStepNum = Math.min(total, Math.max(1, (currentReplayState?.currentIndex ?? 0) + 1));

  if (isRunning) {
    replayStatusBar.classList.add("running");
    replayStatusText.textContent = `Replay läuft im Ziel-Tab (Schritt ${currentStepNum}/${total})...`;
    replayStepCounter.textContent = `${currentStepNum} / ${total}`;
  } else if (isPaused) {
    replayStatusBar.classList.add("paused");
    replayStatusText.textContent = `Pausiert: ${
      currentReplayState?.pauseReason || "Manuelle Eingabe erforderlich"
    }. Im Ziel-Tab eingeben und danach „Weiter abspielen“ klicken.`;
    replayStepCounter.textContent = `Pause bei Schritt ${currentStepNum} / ${total}`;
  } else if (status === "completed") {
    replayStatusBar.classList.add("passed");
    replayStatusText.textContent = `Replay bestanden (${total}/${total} Schritte erfolgreich).`;
    replayStepCounter.textContent = `${total} / ${total}`;
  } else if (status === "failed") {
    replayStatusBar.classList.add("failed");
    replayStatusText.textContent = `Fehlgeschlagen: ${
      currentReplayState?.error || "Schritt konnte nicht ausgeführt werden."
    }`;
    replayStepCounter.textContent = `Fehler bei Schritt ${currentStepNum} / ${total}`;
  } else if (status === "aborted") {
    replayStatusBar.classList.add("aborted");
    replayStatusText.textContent = "Replay abgebrochen.";
    replayStepCounter.textContent = "";
  }
}

function renderInspector() {
  if (!currentBundle) return;
  const evt =
    currentBundle.events.find((e) => e.eventId === selectedEventId) ||
    currentBundle.events[0] ||
    null;

  if (!evt) {
    screenshotContainer.innerHTML = `<div class="screenshot-empty">Keine Events in dieser Aufnahme.</div>`;
    selectorMetaGrid.innerHTML = "";
    stepEditor.hidden = true;
    return;
  }

  const hasPre = Boolean(evt.screenshotDataUrl);
  const hasPost = Boolean(evt.postScreenshotDataUrl);
  const defaultMode =
    hasPost && (evt.eventType === "submit" || !hasPre) ? "post" : "pre";
  const activeMode =
    shotModeByEventId[evt.eventId] &&
    ((shotModeByEventId[evt.eventId] === "post" && hasPost) ||
      (shotModeByEventId[evt.eventId] === "pre" && hasPre))
      ? shotModeByEventId[evt.eventId]
      : defaultMode;
  const activeSrc = activeMode === "post" ? evt.postScreenshotDataUrl : evt.screenshotDataUrl;
  const preLabel = evt.eventType === "submit" ? "Vor Submit" : "Vor Klick";
  const postLabel = evt.eventType === "submit" ? "Nach Submit (Ergebnis)" : "Nach Klick (Ergebnis)";

  if (hasPre || hasPost) {
    const switchBarHtml =
      hasPre && hasPost
        ? `
          <div class="screenshot-switch-bar">
            <span class="screenshot-mode-label">${
              activeMode === "post" ? escapeHtml(postLabel) : escapeHtml(preLabel)
            }</span>
            <div class="segmented" role="group" aria-label="Screenshot-Zeitpunkt">
              <button type="button" data-shot-mode="pre" class="${activeMode === "pre" ? "active" : ""}">${escapeHtml(preLabel)}</button>
              <button type="button" data-shot-mode="post" class="${activeMode === "post" ? "active" : ""}">${escapeHtml(postLabel)}</button>
            </div>
          </div>
        `
        : hasPost
        ? `
          <div class="screenshot-switch-bar">
            <span class="screenshot-mode-label">${escapeHtml(postLabel)}</span>
          </div>
        `
        : "";
    screenshotContainer.innerHTML = `${switchBarHtml}<img src="${escapeHtml(activeSrc)}" alt="Screenshot bei ${escapeHtml(formatMs(evt.timestampMs))}" />`;
  } else {
    screenshotContainer.innerHTML = `<div class="screenshot-empty">Kein Screenshot für diesen Schritt gespeichert.</div>`;
  }

  const meta = evt.elementMeta || {};
  selectorMetaGrid.innerHTML = `
    <div class="meta-box">
      <strong>Selektor-Metadaten</strong>
      <div><span style="color:#64748b;">data-testid:</span> <span class="mono">${escapeHtml(meta.dataTestId || "—")}</span></div>
      <div><span style="color:#64748b;">aria-label:</span> <span class="mono">${escapeHtml(meta.ariaLabel || "—")}</span></div>
      <div><span style="color:#64748b;">id / name:</span> <span class="mono">${escapeHtml(meta.id || "—")} / ${escapeHtml(meta.name || "—")}</span></div>
      <div><span style="color:#64748b;">CSS:</span> <span class="mono">${escapeHtml(meta.cssSelector || "—")}</span></div>
    </div>
    <div class="meta-box">
      <strong>Kontext &amp; HTML-Auszug</strong>
      <div><span style="color:#64748b;">URL:</span> <span class="mono">${escapeHtml(evt.url || "—")}</span></div>
      <div class="mono" style="margin-top:6px; padding:6px 8px; background:#fff; border:1px solid #e2e8f0; border-radius:6px; font-size:11px; max-height:92px; overflow:auto;">${escapeHtml(meta.outerHTML || "")}</div>
    </div>
  `;

  stepEditor.hidden = false;
  stepTimeLabel.textContent = formatMs(evt.timestampMs);
  stepNoteInput.value = evt.spokenNote || "";
  stepAssertionInput.value = evt.expectedAssertion || "";

  const isPassword = evt.value === "***MASKED***" || meta.inputType === "password";
  const isInputAction = evt.eventType === "change" || evt.eventType === "input";

  if (isPassword) {
    stepReplayOverrideWrap.hidden = true;
    stepPauseWrap.hidden = true;
    stepPasswordHint.hidden = false;
  } else if (isInputAction) {
    stepReplayOverrideWrap.hidden = false;
    stepPauseWrap.hidden = false;
    stepPasswordHint.hidden = true;
    stepReplayOverrideInput.value = evt.replayValueOverride || "";
    stepPauseCheckbox.checked = Boolean(evt.pauseBeforeInput);
  } else {
    stepReplayOverrideWrap.hidden = true;
    stepPauseWrap.hidden = true;
    stepPasswordHint.hidden = true;
  }
}

function formatStepReplaySummary(stepRes) {
  if (!stepRes) return null;
  const overrideSuffix = stepRes.overrideUsed ? ` · ${stepRes.overrideUsed}` : "";

  if (stepRes.status === "passed") {
    return {
      cls: "passed",
      text: `Bestanden · ${stepRes.durationMs} ms${overrideSuffix}`,
      error: null,
    };
  }
  if (stepRes.status === "failed") {
    return {
      cls: "failed",
      text: `Fehlgeschlagen · ${stepRes.durationMs} ms${overrideSuffix}`,
      error: stepRes.error || "Schritt fehlgeschlagen.",
    };
  }
  if (stepRes.status === "paused") {
    return {
      cls: "paused",
      text: `Pause: Manuelle Eingabe${overrideSuffix}`,
      error: null,
    };
  }
  if (stepRes.status === "running") {
    return {
      cls: "running",
      text: `Läuft...${overrideSuffix}`,
      error: null,
    };
  }
  if (stepRes.status === "pending" && currentReplayState && currentReplayState.status !== "idle") {
    return {
      cls: "pending",
      text: "Ausstehend",
      error: null,
    };
  }
  return null;
}

function renderTimeline() {
  if (!currentBundle) return;

  const filtered = currentBundle.events.filter((evt) => {
    if (currentFilter === "click") return evt.eventType === "click";
    if (currentFilter === "input")
      return evt.eventType === "change" || evt.eventType === "input" || evt.eventType === "submit";
    if (currentFilter === "assertion") {
      return Boolean(evt.expectedAssertion?.trim());
    }
    return true;
  });

  if (filtered.length === 0) {
    timelineList.innerHTML = `<div style="padding: 20px; font-size: 13px; color: #64748b;">Keine Events für diesen Filter.</div>`;
    return;
  }

  const stepResults = currentReplayState?.stepResults || {};

  timelineList.innerHTML = filtered
    .map((evt, idx) => {
      const meta = evt.elementMeta || {};
      const hasAssertion = Boolean(evt.expectedAssertion?.trim());
      const label =
        meta.dataTestId || meta.ariaLabel || meta.innerText || meta.id || meta.cssSelector || meta.tagName;
      const notePreview = evt.spokenNote || "";
      const stepSummary = formatStepReplaySummary(stepResults[evt.eventId]);

      const cls = [
        "event-row",
        evt.eventId === selectedEventId ? "selected" : "",
        evt.eventId === activePlaybackEventId && evt.eventId !== selectedEventId ? "playing" : "",
      ]
        .filter(Boolean)
        .join(" ");

      const flags = [];
      if (evt.postScreenshotDataUrl) {
        flags.push(evt.eventType === "submit" ? "Post-Submit" : "Vor/Nach");
      }
      if (evt.value === "***MASKED***") flags.push("Maskiert");
      if (hasAssertion) flags.push("Assertion");
      if (evt.pauseBeforeInput) flags.push("Pause");

      return `
        <button type="button" class="${cls}" data-event-id="${escapeHtml(evt.eventId)}">
          <div class="event-meta-line mono">
            <span>#${idx + 1} · ${escapeHtml(formatMs(evt.timestampMs))} · ${escapeHtml(String(evt.eventType).toUpperCase())} · &lt;${escapeHtml(meta.tagName || "el")}&gt;</span>
            <span>${escapeHtml(flags.join(" · "))}</span>
          </div>
          <div class="event-label">${escapeHtml(label)}</div>
          ${
            evt.value && evt.value !== "***MASKED***"
              ? `<div class="event-value mono">Wert: ${escapeHtml(evt.value)}</div>`
              : ""
          }
          ${
            evt.replayValueOverride
              ? `<div class="event-value mono" style="color:#4338ca;">Replay-Override: ${escapeHtml(evt.replayValueOverride)}</div>`
              : ""
          }
          ${
            notePreview
              ? `<div class="event-value">„${escapeHtml(notePreview)}“</div>`
              : ""
          }
          ${
            stepSummary
              ? `<div class="replay-step-line ${stepSummary.cls}">${escapeHtml(stepSummary.text)}</div>`
              : ""
          }
          ${
            stepSummary?.error
              ? `<div class="event-value" style="color:#dc2626;">${escapeHtml(stepSummary.error)}</div>`
              : ""
          }
        </button>
      `;
    })
    .join("");
}

function loadBundleIntoUi(bundle) {
  currentBundle = bundle;
  overrideTempPasswordInput.value = "";

  if (!bundle) {
    emptyState.hidden = false;
    workbenchContainer.hidden = true;
    topDownloadAudioBtn.hidden = true;
    topDownloadAudioBtn.disabled = true;
    topDownloadJsonBtn.disabled = true;
    topDownloadHtmlBtn.disabled = true;
    topDownloadCodeBtn.disabled = true;
    sessionMetaLine.textContent = "Ohne Server · Playwright TypeScript";
    return;
  }

  emptyState.hidden = true;
  workbenchContainer.hidden = false;
  topDownloadJsonBtn.disabled = false;
  topDownloadHtmlBtn.disabled = false;
  topDownloadCodeBtn.disabled = false;

  selectedEventId = bundle.events[0]?.eventId ?? null;
  testNameInput.value = bundle.sessionId || "walkthrough";
  const startUrl = bundle.startUrl || bundle.events[0]?.url || "—";
  replayStartUrlLabel.textContent = `Start-URL: ${startUrl}`;
  sessionMetaLine.textContent = `${bundle.sessionId} · ${bundle.events.length} Events · ${formatMs(
    bundle.durationMs || 0
  )} · Playwright TS`;

  setupAudioPlayer(bundle);
  renderReplayControls();
  renderTimeline();
  renderInspector();
  renderCodePreview();
}

overridePasswordModeSelect.addEventListener("change", () => {
  const isTemp = overridePasswordModeSelect.value === "temporary";
  tempPasswordContainer.hidden = !isTemp;
  if (!isTemp) {
    overrideTempPasswordInput.value = "";
  }
});

startReplayBtn.addEventListener("click", async () => {
  if (!currentBundle) return;

  const passwordMode = overridePasswordModeSelect.value;
  const temporaryPassword =
    passwordMode === "temporary" ? overrideTempPasswordInput.value : "";

  if (passwordMode === "temporary" && !temporaryPassword) {
    showBanner("Bitte ein temporäres Passwort eingeben oder auf Pause-Modus umschalten.");
    overrideTempPasswordInput.focus();
    return;
  }

  try {
    const res = await sendBackgroundMessage({
      type: "START_REPLAY",
      payload: {
        bundle: currentBundle,
        stepDelayMs: Number(replaySpeedSelect.value || 900),
        timeoutMs: Number(replayTimeoutSelect.value || 5000),
        overrides: {
          usernameOverride: overrideUsernameInput.value.trim(),
          passwordMode,
          temporaryPassword,
          pauseOnUsername: Boolean(pauseOnUsernameCheckbox.checked),
        },
      },
    });
    if (!res?.ok) {
      showBanner(res?.error || "Replay konnte nicht gestartet werden.");
      return;
    }
    currentReplayState = res.replayState;
    renderReplayControls();
    renderTimeline();
  } catch (err) {
    showBanner(err.message || "Replay konnte nicht gestartet werden.");
  }
});

resumeReplayBtn.addEventListener("click", async () => {
  try {
    const res = await sendBackgroundMessage({ type: "RESUME_REPLAY" });
    if (res?.replayState) {
      currentReplayState = res.replayState;
      renderReplayControls();
      renderTimeline();
    }
  } catch (err) {
    showBanner(err.message || "Replay konnte nicht fortgesetzt werden.");
  }
});

abortReplayBtn.addEventListener("click", async () => {
  try {
    const res = await sendBackgroundMessage({ type: "ABORT_REPLAY" });
    if (res?.replayState) {
      currentReplayState = res.replayState;
      renderReplayControls();
      renderTimeline();
    }
  } catch (err) {
    showBanner(err.message || "Replay konnte nicht abgebrochen werden.");
  }
});

focusReplayTabBtn.addEventListener("click", async () => {
  try {
    const res = await sendBackgroundMessage({ type: "FOCUS_REPLAY_TAB" });
    if (!res?.ok) {
      showBanner(res?.error || "Ziel-Tab nicht mehr verfügbar.");
    }
  } catch (err) {
    showBanner(err.message || "Tab-Wechsel fehlgeschlagen.");
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "REPLAY_STATE_UPDATE" && message.replayState) {
    currentReplayState = message.replayState;
    if (
      currentReplayState.status === "completed" ||
      currentReplayState.status === "failed" ||
      currentReplayState.status === "aborted"
    ) {
      overrideTempPasswordInput.value = "";
    }
    renderReplayControls();
    renderTimeline();
  }
});

screenshotContainer.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-shot-mode]");
  if (!btn || !selectedEventId) return;
  const mode = btn.getAttribute("data-shot-mode");
  if (mode === "pre" || mode === "post") {
    shotModeByEventId[selectedEventId] = mode;
    renderInspector();
  }
});

timelineList.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-event-id]");
  if (!btn || !currentBundle) return;
  const eventId = btn.getAttribute("data-event-id");
  const evt = currentBundle.events.find((e) => e.eventId === eventId);
  if (!evt) return;

  selectedEventId = evt.eventId;
  if (!audioBar.hidden) {
    audioPlayer.currentTime = Math.max(0, (evt.timestampMs || 0) / 1000);
  }
  renderTimeline();
  renderInspector();
});

stepNoteInput.addEventListener("input", () => {
  if (!currentBundle || !selectedEventId) return;
  const evt = currentBundle.events.find((e) => e.eventId === selectedEventId);
  if (!evt) return;
  evt.spokenNote = stepNoteInput.value;
  renderTimeline();
  renderCodePreview();
  persistBundleToBackground();
});

stepAssertionInput.addEventListener("input", () => {
  if (!currentBundle || !selectedEventId) return;
  const evt = currentBundle.events.find((e) => e.eventId === selectedEventId);
  if (!evt) return;
  evt.expectedAssertion = stepAssertionInput.value;
  renderTimeline();
  renderCodePreview();
  persistBundleToBackground();
});

stepReplayOverrideInput.addEventListener("input", () => {
  if (!currentBundle || !selectedEventId) return;
  const evt = currentBundle.events.find((e) => e.eventId === selectedEventId);
  if (!evt) return;
  evt.replayValueOverride = stepReplayOverrideInput.value;
  renderTimeline();
  renderCodePreview();
  persistBundleToBackground();
});

stepPauseCheckbox.addEventListener("change", () => {
  if (!currentBundle || !selectedEventId) return;
  const evt = currentBundle.events.find((e) => e.eventId === selectedEventId);
  if (!evt) return;
  evt.pauseBeforeInput = Boolean(stepPauseCheckbox.checked);
  renderTimeline();
  persistBundleToBackground();
});

eventFilterGroup.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-filter]");
  if (!btn) return;
  currentFilter = btn.getAttribute("data-filter") || "all";
  Array.from(eventFilterGroup.querySelectorAll("button")).forEach((b) =>
    b.classList.toggle("active", b === btn)
  );
  renderTimeline();
});

testNameInput.addEventListener("input", () => {
  renderCodePreview();
});

parameterizeUsernameCheckbox.addEventListener("change", () => {
  renderCodePreview();
});

audioPlayer.addEventListener("timeupdate", () => {
  if (!currentBundle) return;
  currentAudioMs = Math.round(audioPlayer.currentTime * 1000);
  audioTimeLabel.textContent = `${formatMs(currentAudioMs)} / ${formatMs(
    currentBundle.durationMs || 0
  )}`;

  let latestEvt = null;
  for (const evt of currentBundle.events) {
    if (evt.timestampMs <= currentAudioMs + 400) {
      latestEvt = evt;
    } else {
      break;
    }
  }
  const nextId = latestEvt?.eventId ?? null;
  if (nextId !== activePlaybackEventId) {
    activePlaybackEventId = nextId;
    renderTimeline();
  }
});

function downloadCurrentCode() {
  if (!currentBundle) return;
  const generated = generateTestCode(
    currentBundle,
    testNameInput.value.trim(),
    getGeneratorOptions()
  );
  triggerDownload(
    new Blob([generated.code], { type: "text/plain;charset=utf-8" }),
    generated.filename
  );
  showBanner(`${generated.filename} heruntergeladen.`);
}

downloadCodeBtn.addEventListener("click", downloadCurrentCode);
topDownloadCodeBtn.addEventListener("click", downloadCurrentCode);

copyCodeBtn.addEventListener("click", async () => {
  if (!currentBundle) return;
  const generated = generateTestCode(
    currentBundle,
    testNameInput.value.trim(),
    getGeneratorOptions()
  );
  await navigator.clipboard.writeText(generated.code);
  showBanner("Playwright-Code in die Zwischenablage kopiert.");
});

copyBugReportBtn.addEventListener("click", async () => {
  if (!currentBundle) return;
  const markdown = generateBugReportMarkdown(currentBundle, currentReplayState);
  await navigator.clipboard.writeText(markdown);
  showBanner("Bug-Bericht (.md) in die Zwischenablage kopiert.");
});

downloadBugReportBtn.addEventListener("click", () => {
  if (!currentBundle) return;
  const markdown = generateBugReportMarkdown(currentBundle, currentReplayState);
  const filename = `bug-report-${currentBundle.sessionId || Date.now()}.md`;
  triggerDownload(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), filename);
  showBanner(`${filename} heruntergeladen.`);
});

topDownloadAudioBtn.addEventListener("click", () => {
  if (!currentBundle?.audioBase64) return;
  const blob = base64ToBlob(
    currentBundle.audioBase64,
    currentBundle.audioMimeType || "audio/webm"
  );
  triggerDownload(blob, `audio-${currentBundle.sessionId || Date.now()}.webm`);
});

topDownloadJsonBtn.addEventListener("click", () => {
  if (!currentBundle) return;
  triggerDownload(
    new Blob([JSON.stringify(currentBundle, null, 2)], { type: "application/json" }),
    `session-${currentBundle.sessionId || Date.now()}.json`
  );
});

topDownloadHtmlBtn.addEventListener("click", () => {
  if (!currentBundle) return;
  const html = generateStandaloneReviewHtml(currentBundle, {
    customTestName: testNameInput.value.trim(),
    parameterizeUsername: Boolean(parameterizeUsernameCheckbox.checked),
    replayState: currentReplayState,
  });
  const filename = `review-${currentBundle.sessionId || Date.now()}.html`;
  triggerDownload(new Blob([html], { type: "text/html;charset=utf-8" }), filename);
  showBanner(`${filename} als eigenständige Entwickler-Ansicht gespeichert.`);
});

async function handleJsonFileSelection(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || !Array.isArray(parsed.events)) {
      throw new Error("Ungültige session.json: 'events' Array fehlt.");
    }
    currentReplayState = null;
    loadBundleIntoUi(parsed);
    persistBundleToBackground();
    showBanner(`Lokale Datei ${file.name} geladen.`);
  } catch (err) {
    showBanner(err.message || "Datei konnte nicht gelesen werden.");
  }
}

openJsonInput.addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  void handleJsonFileSelection(file);
  openJsonInput.value = "";
});

emptyOpenJsonBtn.addEventListener("click", () => openJsonInput.click());

async function init() {
  try {
    const [replayRes, bundleRes] = await Promise.all([
      sendBackgroundMessage({ type: "GET_REPLAY_STATE" }),
      sendBackgroundMessage({ type: "GET_LAST_BUNDLE" }),
    ]);

    if (replayRes?.ok && replayRes.replayState) {
      currentReplayState = replayRes.replayState;
    }

    loadBundleIntoUi(bundleRes?.ok ? bundleRes.bundle : null);
  } catch {
    loadBundleIntoUi(null);
  }
}

void init();
