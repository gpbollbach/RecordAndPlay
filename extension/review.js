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
const topDownloadDomBtn = document.getElementById("topDownloadDomBtn");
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
const downloadDomHtmlBtn = document.getElementById("downloadDomHtmlBtn");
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
let isAnnotDrawMode = false;
let activeAnnotColor = "#dc2626";
let showAnnotations = true;
let activeDrawSession = null;

let isMaskMode = false;
let activeMaskStyle = "solid";
let pendingMasks = [];
let activeMaskId = null;
let activeMaskOp = null;
let isApplyingMasks = false;

const ANNOT_COLORS = [
  { hex: "#dc2626", label: "Rot" },
  { hex: "#d97706", label: "Orange" },
  { hex: "#4f46e5", label: "Indigo" },
  { hex: "#16a34a", label: "Grün" },
];

function normalizeAnnotColor(color) {
  return ANNOT_COLORS.some((c) => c.hex === color) ? color : "#dc2626";
}

function clampPct(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.min(100, Math.max(0, Math.round(num * 100) / 100));
}

function clampBetween(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function roundPct(value) {
  return Math.round(value * 100) / 100;
}

function resolveEventShot(evt) {
  const hasPre = Boolean(evt?.screenshotDataUrl);
  const hasPost = Boolean(evt?.postScreenshotDataUrl);
  const defaultMode =
    hasPost && (evt?.eventType === "submit" || !hasPre) ? "post" : "pre";
  const saved = evt ? shotModeByEventId[evt.eventId] : null;
  const activeMode =
    saved && ((saved === "post" && hasPost) || (saved === "pre" && hasPre))
      ? saved
      : defaultMode;
function getJsErrorKindLabel(kind) {
  if (kind === "unhandled-rejection") return "Promise Rejection";
  if (kind === "console-error") return "console.error";
  return "Laufzeitfehler";
}

function formatJsErrorLocation(err = {}) {
  const src = err.source ? String(err.source).trim() : "";
  const hasLine = typeof err.lineno === "number";
  const hasCol = typeof err.colno === "number";
  if (src && hasLine) {
    return hasCol ? `${src}:${err.lineno}:${err.colno}` : `${src}:${err.lineno}`;
  }
  if (src) return src;
  if (hasLine) {
    return hasCol ? `Zeile ${err.lineno}:${err.colno}` : `Zeile ${err.lineno}`;
  }
  return "";
}

  return {
    hasPre,
    hasPost,
    activeMode,
    activeSrc: activeMode === "post" ? evt.postScreenshotDataUrl : evt.screenshotDataUrl,
    preLabel:
      evt?.eventType === "js-error"
        ? "Momentaufnahme bei Fehler"
        : evt?.eventType === "submit"
        ? "Vor Submit"
        : "Vor Klick",
    postLabel: evt?.eventType === "submit" ? "Nach Submit (Ergebnis)" : "Nach Klick (Ergebnis)",
  };
}

function getShotAnnotations(evt, mode) {
  if (!evt || !Array.isArray(evt.annotations)) return [];
  return evt.annotations.filter((ann) => {
    if (!ann || !Number.isFinite(Number(ann.wPct)) || !Number.isFinite(Number(ann.hPct))) {
      return false;
    }
    const target = ann.target === "post" ? "post" : "pre";
    return target === mode;
  });
}

function getShotPendingMasks(evt, mode) {
  if (!evt) return [];
  return pendingMasks.filter((m) => m.eventId === evt.eventId && m.target === mode);
}

function renderAnnotBoxHtml(ann, idx) {
  const color = normalizeAnnotColor(ann.color);
  const x = clampPct(ann.xPct);
  const y = clampPct(ann.yPct);
  const w = clampPct(ann.wPct);
  const h = clampPct(ann.hPct);
  const tagText = ann.label && String(ann.label).trim()
    ? `#${idx + 1}: ${String(ann.label).trim()}`
    : `#${idx + 1}`;
  const tagClass = y < 7 ? "annot-tag inside-top" : "annot-tag";

  return `
    <div
      class="annot-box"
      style="left: ${x}%; top: ${y}%; width: ${w}%; height: ${h}%; border-color: ${color};"
    >
      <span
        class="${tagClass}"
        data-annot-tag-id="${escapeHtml(ann.id)}"
        style="background: ${color};"
      >${escapeHtml(tagText)}</span>
    </div>
  `;
}

function renderMaskBoxHtml(mask, isActive) {
  const x = clampPct(mask.xPct);
  const y = clampPct(mask.yPct);
  const w = clampPct(mask.wPct);
  const h = clampPct(mask.hPct);
  const styleCls = mask.style === "pixelate" ? "style-pixelate" : "style-solid";
  const handlesHtml = isActive
    ? `
      <button type="button" class="mask-handle mask-handle-nw" data-mask-handle="nw" aria-label="Ecke oben links anpassen"></button>
      <button type="button" class="mask-handle mask-handle-n" data-mask-handle="n" aria-label="Kante oben anpassen"></button>
      <button type="button" class="mask-handle mask-handle-ne" data-mask-handle="ne" aria-label="Ecke oben rechts anpassen"></button>
      <button type="button" class="mask-handle mask-handle-e" data-mask-handle="e" aria-label="Kante rechts anpassen"></button>
      <button type="button" class="mask-handle mask-handle-se" data-mask-handle="se" aria-label="Ecke unten rechts anpassen"></button>
      <button type="button" class="mask-handle mask-handle-s" data-mask-handle="s" aria-label="Kante unten anpassen"></button>
      <button type="button" class="mask-handle mask-handle-sw" data-mask-handle="sw" aria-label="Ecke unten links anpassen"></button>
      <button type="button" class="mask-handle mask-handle-w" data-mask-handle="w" aria-label="Kante links anpassen"></button>
      <button type="button" class="mask-remove-btn" data-mask-delete-id="${escapeHtml(mask.id)}" title="Maske entfernen" aria-label="Maske entfernen">×</button>
    `
    : "";

  return `
    <div
      class="mask-box ${styleCls} ${isActive ? "active" : ""}"
      data-mask-id="${escapeHtml(mask.id)}"
      style="left: ${x}%; top: ${y}%; width: ${w}%; height: ${h}%;"
    >${handlesHtml}</div>
  `;
}

function detectImageMimeFromDataUrl(dataUrl) {
  const match = String(dataUrl || "").match(/^data:(image\/(?:png|webp|jpeg|jpg));base64,/i);
  if (!match) return "image/jpeg";
  const mime = match[1].toLowerCase();
  return mime === "image/jpg" ? "image/jpeg" : mime;
}

function bakeMasksIntoDataUrl(dataUrl, masks) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          reject(new Error("Screenshot-Auflösung ungültig."));
          return;
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas-Kontext konnte nicht erstellt werden."));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);

        for (const mask of masks) {
          const rx = Math.max(0, Math.floor((clampPct(mask.xPct) / 100) * w));
          const ry = Math.max(0, Math.floor((clampPct(mask.yPct) / 100) * h));
          const rw = Math.min(w - rx, Math.ceil((clampPct(mask.wPct) / 100) * w));
          const rh = Math.min(h - ry, Math.ceil((clampPct(mask.hPct) / 100) * h));
          if (rw <= 0 || rh <= 0) continue;

          if (mask.style === "pixelate") {
            const blockSize = Math.max(16, Math.round(Math.max(w, h) / 45));
            const cols = Math.max(1, Math.round(rw / blockSize));
            const rows = Math.max(1, Math.round(rh / blockSize));
            const tmp = document.createElement("canvas");
            tmp.width = cols;
            tmp.height = rows;
            const tctx = tmp.getContext("2d");
            if (tctx) {
              tctx.imageSmoothingEnabled = true;
              tctx.drawImage(canvas, rx, ry, rw, rh, 0, 0, cols, rows);
              ctx.save();
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(tmp, 0, 0, cols, rows, rx, ry, rw, rh);
              ctx.restore();
            } else {
              ctx.fillStyle = "#09090b";
              ctx.fillRect(rx, ry, rw, rh);
            }
          } else {
            ctx.fillStyle = "#09090b";
            ctx.fillRect(rx, ry, rw, rh);
          }
        }

        const mime = detectImageMimeFromDataUrl(dataUrl);
        const out =
          mime === "image/jpeg" || mime === "image/webp"
            ? canvas.toDataURL(mime, 0.86)
            : canvas.toDataURL("image/png");
        resolve(out);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error("Screenshot konnte nicht dekodiert werden."));
    img.src = dataUrl;
  });
}

async function applyPendingMasksForShot(evt, mode) {
  if (!evt || isApplyingMasks) return;
  const masks = getShotPendingMasks(evt, mode);
  if (masks.length === 0) return;

  const src = mode === "post" ? evt.postScreenshotDataUrl : evt.screenshotDataUrl;
  if (!src) return;

  isApplyingMasks = true;
  renderInspector();

  try {
    const redactedDataUrl = await bakeMasksIntoDataUrl(src, masks);
    if (mode === "post") {
      evt.postScreenshotDataUrl = redactedDataUrl;
    } else {
      evt.screenshotDataUrl = redactedDataUrl;
    }
    if (!Array.isArray(evt.redactedShots)) {
      evt.redactedShots = [];
    }
    if (!evt.redactedShots.includes(mode)) {
      evt.redactedShots.push(mode);
    }

    const appliedIds = new Set(masks.map((m) => m.id));
    pendingMasks = pendingMasks.filter((m) => !appliedIds.has(m.id));
    if (appliedIds.has(activeMaskId)) {
      activeMaskId = null;
    }
    isMaskMode = false;

    persistBundleToBackground();
    renderTimeline();
    showBanner("Bereich dauerhaft aus dem Screenshot entfernt.");
  } catch (err) {
    showBanner(err?.message || "Schwärzung fehlgeschlagen.");
  } finally {
    isApplyingMasks = false;
    renderInspector();
  }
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

  const shot = resolveEventShot(evt);
  const { hasPre, hasPost, activeMode, activeSrc, preLabel, postLabel } = shot;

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

    const shotAnnotations = getShotAnnotations(evt, activeMode);
    const shotMasks = getShotPendingMasks(evt, activeMode);
    const colorButtonsHtml = ANNOT_COLORS.map((c) => {
      const isSelected = activeAnnotColor === c.hex && isAnnotDrawMode;
      return `<button type="button" class="annot-color-btn ${isSelected ? "active" : ""}" data-annot-color="${c.hex}" style="background: ${c.hex};" title="Markierungsfarbe: ${c.label}" aria-label="Markierungsfarbe ${c.label}"></button>`;
    }).join("");

    const annotToolbarHtml = `
      <div class="annot-toolbar">
        <div class="annot-toolbar-group">
          <button
            type="button"
            class="btn-secondary ${isAnnotDrawMode ? "btn-annot-active" : ""}"
            data-annot-action="toggle-draw"
          >${isAnnotDrawMode ? "Markieren beenden" : "Kasten zeichnen"}</button>
          ${colorButtonsHtml}
          <button
            type="button"
            class="btn-secondary ${isMaskMode ? "btn-mask-active" : ""}"
            data-mask-action="toggle-mask"
          >${isMaskMode ? "Maskieren beenden" : "Inhalt maskieren"}</button>
          ${
            isAnnotDrawMode
              ? `<span class="annot-draw-hint">Markierung aufziehen</span>`
              : ""
          }
        </div>
        ${
          shotAnnotations.length > 0
            ? `
              <div class="annot-toolbar-group">
                <button type="button" class="btn-secondary" data-annot-action="toggle-visible">
                  ${showAnnotations ? `Markierungen ausblenden (${shotAnnotations.length})` : `Markierungen einblenden (${shotAnnotations.length})`}
                </button>
                <button type="button" class="btn-danger" data-annot-action="clear-shot">
                  Alle löschen
                </button>
              </div>
            `
            : ""
        }
      </div>
    `;

    const maskBarHtml =
      isMaskMode || shotMasks.length > 0
        ? `
          <div class="mask-bar">
            <div class="annot-toolbar-group">
              <span class="screenshot-mode-label">Maskierung:</span>
              <div class="segmented" role="group" aria-label="Maskierungsart">
                <button type="button" data-mask-style="solid" class="${activeMaskStyle === "solid" ? "active" : ""}">Schwarz</button>
                <button type="button" data-mask-style="pixelate" class="${activeMaskStyle === "pixelate" ? "active" : ""}">Verpixelt</button>
              </div>
              <span class="annot-draw-hint">
                ${
                  shotMasks.length === 0
                    ? "Bereich auf dem Screenshot ziehen — Kasten danach frei verschieben &amp; skalieren"
                    : `${shotMasks.length} ${shotMasks.length === 1 ? "Bereich" : "Bereiche"} bereit (Größe über Ecken/Kanten anpassbar)`
                }
              </span>
            </div>
            ${
              shotMasks.length > 0
                ? `
                  <div class="annot-toolbar-group">
                    <button
                      type="button"
                      class="btn-mask-apply"
                      data-mask-action="apply-masks"
                      ${isApplyingMasks ? "disabled" : ""}
                    >${isApplyingMasks ? "Wird geschwärzt..." : `Dauerhaft anwenden (${shotMasks.length})`}</button>
                    <button
                      type="button"
                      class="btn-secondary"
                      data-mask-action="clear-masks"
                      ${isApplyingMasks ? "disabled" : ""}
                    >Verwerfen</button>
                  </div>
                `
                : ""
            }
          </div>
        `
        : "";

    const boxesHtml = shotAnnotations.map((ann, i) => renderAnnotBoxHtml(ann, i)).join("");
    const masksHtml = shotMasks
      .map((m) => renderMaskBoxHtml(m, m.id === activeMaskId))
      .join("");
    const layerHidden = !showAnnotations && !isAnnotDrawMode;

    const stageHtml = `
      <div class="annot-stage-wrap">
        <div class="annot-stage ${isAnnotDrawMode || isMaskMode ? "drawing" : ""}" id="annotStage">
          <img src="${escapeHtml(activeSrc)}" alt="Screenshot bei ${escapeHtml(formatMs(evt.timestampMs))}" draggable="false" />
          <div class="annot-layer" id="annotLayer" ${layerHidden ? "hidden" : ""}>
            ${showAnnotations ? boxesHtml : ""}
          </div>
          <div class="mask-layer ${isMaskMode ? "mask-drawing" : ""}" id="maskLayer">
            ${masksHtml}
          </div>
          <div class="annot-draft" id="annotDraftBox" hidden></div>
          <div class="mask-draft" id="maskDraftBox" hidden></div>
        </div>
      </div>
    `;

    const listHtml =
      shotAnnotations.length > 0
        ? `
          <div class="annot-list">
            ${shotAnnotations
              .map((ann, i) => {
                const color = normalizeAnnotColor(ann.color);
                return `
                  <div class="annot-row">
                    <span class="annot-badge mono" style="background: ${color};">#${i + 1}</span>
                    <input
                      type="text"
                      class="annot-label-input"
                      data-annot-label-id="${escapeHtml(ann.id)}"
                      value="${escapeHtml(ann.label || "")}"
                      maxlength="120"
                      placeholder="Optionale Beschriftung (z. B. Validierungsfehler)..."
                    />
                    <button
                      type="button"
                      class="btn-danger"
                      style="padding: 5px 9px; font-size: 11px;"
                      data-annot-delete-id="${escapeHtml(ann.id)}"
                    >Entfernen</button>
                  </div>
                `;
              })
              .join("")}
          </div>
        `
        : "";

    screenshotContainer.innerHTML = `${switchBarHtml}${annotToolbarHtml}${maskBarHtml}${stageHtml}${listHtml}`;
  } else {
    screenshotContainer.innerHTML = `<div class="screenshot-empty">Kein Screenshot für diesen Schritt gespeichert.</div>`;
  }

  const meta = evt.elementMeta || {};
  if (evt.eventType === "js-error") {
    const err = evt.errorMeta || {};
    const errLoc = formatJsErrorLocation(err) || "—";
    selectorMetaGrid.innerHTML = `
      <div class="meta-box is-error-box">
        <strong style="color:#991b1b;">JavaScript-Fehlerdetails (${escapeHtml(getJsErrorKindLabel(err.kind))})</strong>
        <div><span style="color:#991b1b;">Meldung:</span> <span class="mono" style="color:#7f1d1d;font-weight:600;">${escapeHtml(err.message || meta.innerText || "—")}</span></div>
        <div><span style="color:#991b1b;">Quelle:</span> <span class="mono">${escapeHtml(errLoc)}</span></div>
        <div><span style="color:#991b1b;">URL:</span> <span class="mono">${escapeHtml(evt.url || "—")}</span></div>
        ${
          err.stack
            ? `<div class="mono" style="margin-top:8px; padding:8px 10px; background:#ffffff; border:1px solid #fecaca; border-radius:6px; font-size:11px; max-height:140px; overflow:auto; white-space:pre-wrap; color:#7f1d1d;">${escapeHtml(err.stack)}</div>`
            : ""
        }
      </div>
    `;
  } else {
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
  }

  if (evt.domSnapshot && typeof evt.domSnapshot.html === "string") {
    const snap = evt.domSnapshot;
    const kb = Math.max(1, Math.round(snap.html.length / 1024));
    const domBox = document.createElement("div");
    domBox.className = "dom-snapshot-box";
    const metaInfo = [
      snap.nodeCount ? `${snap.nodeCount} Elemente` : null,
      `${kb} KB`,
      snap.truncated ? "gekürzt bei 1,5 MB" : null,
    ]
      .filter(Boolean)
      .join(" · ");

    domBox.innerHTML = `
      <div class="dom-snapshot-head">
        <div>
          <strong>DOM-Abbild zum Fehlerzeitpunkt</strong>
          <span class="mono" style="margin-left: 8px; font-size: 11px; color: #64748b;">${escapeHtml(metaInfo)}</span>
        </div>
        <div class="dom-snapshot-actions">
          <button type="button" class="btn-secondary" style="padding: 4px 9px; font-size: 11px;" data-dom-action="copy">
            DOM kopieren
          </button>
          <button type="button" class="btn-secondary" style="padding: 4px 9px; font-size: 11px;" data-dom-action="download">
            DOM als .html laden
          </button>
        </div>
      </div>
      <pre class="dom-snapshot-pre mono"></pre>
    `;
    const preEl = domBox.querySelector(".dom-snapshot-pre");
    if (preEl) {
      const maxPreviewChars = 120000;
      preEl.textContent =
        snap.html.length > maxPreviewChars
          ? `${snap.html.slice(0, maxPreviewChars)}\n\n... [Vorschau bei 120.000 Zeichen gekürzt — vollständiges HTML über „DOM kopieren“ oder „DOM als .html laden“]`
          : snap.html;
    }
    selectorMetaGrid.appendChild(domBox);
  }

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

  const errFilterBtn = eventFilterGroup.querySelector('[data-filter="error"]');
  if (errFilterBtn) {
    const errCount = currentBundle.events.filter((e) => e.eventType === "js-error").length;
    errFilterBtn.textContent = errCount > 0 ? `Fehler (${errCount})` : "Fehler";
  }

  const filtered = currentBundle.events.filter((evt) => {
    if (currentFilter === "click") return evt.eventType === "click";
    if (currentFilter === "input")
      return evt.eventType === "change" || evt.eventType === "input" || evt.eventType === "submit";
    if (currentFilter === "assertion") {
      return Boolean(evt.expectedAssertion?.trim());
    }
    if (currentFilter === "error") {
      return evt.eventType === "js-error";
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
      const isJsErr = evt.eventType === "js-error";
      const err = evt.errorMeta || {};
      const meta = evt.elementMeta || {};
      const hasAssertion = Boolean(evt.expectedAssertion?.trim());
      const label = isJsErr
        ? err.message || meta.innerText || "JavaScript-Fehler"
        : meta.dataTestId || meta.ariaLabel || meta.innerText || meta.id || meta.cssSelector || meta.tagName;
      const notePreview = evt.spokenNote || "";
      const stepSummary = formatStepReplaySummary(stepResults[evt.eventId]);

      const cls = [
        "event-row",
        isJsErr ? "is-error" : "",
        evt.eventId === selectedEventId ? "selected" : "",
        evt.eventId === activePlaybackEventId && evt.eventId !== selectedEventId ? "playing" : "",
      ]
        .filter(Boolean)
        .join(" ");

      const flags = [];
      if (evt.postScreenshotDataUrl) {
        flags.push(evt.eventType === "submit" ? "Post-Submit" : "Vor/Nach");
      }
      const annotCount = Array.isArray(evt.annotations) ? evt.annotations.length : 0;
      if (annotCount > 0) {
        flags.push(annotCount === 1 ? "Markierung" : `${annotCount} Markierungen`);
      }
      if (Array.isArray(evt.redactedShots) && evt.redactedShots.length > 0) {
        flags.push("Bild geschwärzt");
      }
      if (evt.value === "***MASKED***") flags.push("Maskiert");
      if (evt.domSnapshot?.html) flags.push("DOM");
      if (hasAssertion) flags.push("Assertion");
      if (evt.pauseBeforeInput) flags.push("Pause");

      const headerMeta = isJsErr
        ? `#${idx + 1} · ${escapeHtml(formatMs(evt.timestampMs))} · JS-FEHLER · ${escapeHtml(getJsErrorKindLabel(err.kind))}`
        : `#${idx + 1} · ${escapeHtml(formatMs(evt.timestampMs))} · ${escapeHtml(String(evt.eventType).toUpperCase())} · &lt;${escapeHtml(meta.tagName || "el")}&gt;`;
      const errLoc = isJsErr ? formatJsErrorLocation(err) : "";

      return `
        <button type="button" class="${cls}" data-event-id="${escapeHtml(evt.eventId)}">
          <div class="event-meta-line mono">
            <span${isJsErr ? ' style="color:#b91c1c;font-weight:700;"' : ""}>${headerMeta}</span>
            <span>${escapeHtml(flags.join(" · "))}</span>
          </div>
          <div class="event-label"${isJsErr ? ' style="color:#991b1b;"' : ""}>${escapeHtml(label)}</div>
          ${
            errLoc
              ? `<div class="event-value mono" style="color:#b91c1c;">Quelle: ${escapeHtml(errLoc)}</div>`
              : ""
          }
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
  pendingMasks = [];
  activeMaskId = null;
  activeMaskOp = null;
  isMaskMode = false;
  isAnnotDrawMode = false;
  overrideTempPasswordInput.value = "";

  if (!bundle) {
    emptyState.hidden = false;
    workbenchContainer.hidden = true;
    topDownloadAudioBtn.hidden = true;
    topDownloadAudioBtn.disabled = true;
    topDownloadJsonBtn.disabled = true;
    if (topDownloadDomBtn) topDownloadDomBtn.hidden = true;
    if (downloadDomHtmlBtn) downloadDomHtmlBtn.hidden = true;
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

  const hasAnyDom = Boolean(findPrimaryDomSnapshot(bundle));
  if (topDownloadDomBtn) {
    topDownloadDomBtn.hidden = !hasAnyDom;
    topDownloadDomBtn.disabled = !hasAnyDom;
  }
  if (downloadDomHtmlBtn) {
    downloadDomHtmlBtn.hidden = !hasAnyDom;
    downloadDomHtmlBtn.disabled = !hasAnyDom;
  }

  const firstAutoErr =
    bundle.captureSource === "watch-auto"
      ? bundle.events.find((e) => e.eventType === "js-error")
      : null;
  const lastWatchStep =
    bundle.captureSource === "watch-buffer" && bundle.events.length > 0
      ? bundle.events[bundle.events.length - 1]
      : null;
  selectedEventId = firstAutoErr?.eventId ?? lastWatchStep?.eventId ?? bundle.events[0]?.eventId ?? null;
  testNameInput.value = bundle.sessionId || "walkthrough";
  const startUrl = bundle.startUrl || bundle.events[0]?.url || "—";
  replayStartUrlLabel.textContent = `Start-URL: ${startUrl}`;
  const watchLabel =
    bundle.captureSource === "watch-auto"
      ? `Auto-Vorfall${bundle.matchedRule ? ` (${bundle.matchedRule})` : ""} · `
      : bundle.captureSource === "watch-buffer"
      ? `Watch-Ringpuffer${bundle.matchedRule ? ` (${bundle.matchedRule})` : ""} · `
      : "";
  sessionMetaLine.textContent = `${watchLabel}${bundle.sessionId} · ${bundle.events.length} Events · ${formatMs(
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
  if (message?.type === "LOAD_BUNDLE_INTO_REVIEW" && message.bundle) {
    currentReplayState = null;
    loadBundleIntoUi(message.bundle);
    showBanner(
      message.bundle.captureSource === "watch-buffer"
        ? "Watch-Ringpuffer geladen."
        : "Auto-Vorfall geladen."
    );
    return;
  }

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

selectorMetaGrid.addEventListener("click", async (event) => {
  const domBtn = event.target.closest("[data-dom-action]");
  if (!domBtn || !currentBundle || !selectedEventId) return;
  const evt = currentBundle.events.find((e) => e.eventId === selectedEventId);
  const html = evt?.domSnapshot?.html;
  if (!html) return;

  const action = domBtn.getAttribute("data-dom-action");
  if (action === "copy") {
    try {
      await navigator.clipboard.writeText(html);
      showBanner("DOM-Snapshot in die Zwischenablage kopiert.");
    } catch {
      showBanner("Kopieren fehlgeschlagen — bitte als .html herunterladen.");
    }
  } else if (action === "download") {
    const filename = `dom-snapshot-${evt.eventId || Date.now()}.html`;
    triggerDownload(new Blob([html], { type: "text/html;charset=utf-8" }), filename);
    showBanner(`${filename} heruntergeladen.`);
  }
});

screenshotContainer.addEventListener("click", (event) => {
  if (!currentBundle || !selectedEventId) return;
  const evt = currentBundle.events.find((e) => e.eventId === selectedEventId);
  if (!evt) return;

  const shotBtn = event.target.closest("[data-shot-mode]");
  if (shotBtn) {
    const mode = shotBtn.getAttribute("data-shot-mode");
    if (mode === "pre" || mode === "post") {
      shotModeByEventId[selectedEventId] = mode;
      activeMaskId = null;
      renderInspector();
    }
    return;
  }

  const maskDeleteBtn = event.target.closest("[data-mask-delete-id]");
  if (maskDeleteBtn) {
    const delId = maskDeleteBtn.getAttribute("data-mask-delete-id");
    pendingMasks = pendingMasks.filter((m) => m.id !== delId);
    if (activeMaskId === delId) activeMaskId = null;
    renderInspector();
    return;
  }

  const maskStyleBtn = event.target.closest("[data-mask-style]");
  if (maskStyleBtn) {
    const nextStyle = maskStyleBtn.getAttribute("data-mask-style") === "pixelate" ? "pixelate" : "solid";
    activeMaskStyle = nextStyle;
    if (activeMaskId) {
      const targetMask = pendingMasks.find((m) => m.id === activeMaskId);
      if (targetMask) targetMask.style = nextStyle;
    }
    renderInspector();
    return;
  }

  const maskActionBtn = event.target.closest("[data-mask-action]");
  if (maskActionBtn) {
    const action = maskActionBtn.getAttribute("data-mask-action");
    const { activeMode } = resolveEventShot(evt);
    if (action === "toggle-mask") {
      isMaskMode = !isMaskMode;
      if (isMaskMode) {
        isAnnotDrawMode = false;
      }
      renderInspector();
    } else if (action === "clear-masks") {
      pendingMasks = pendingMasks.filter(
        (m) => !(m.eventId === evt.eventId && m.target === activeMode)
      );
      activeMaskId = null;
      renderInspector();
    } else if (action === "apply-masks") {
      void applyPendingMasksForShot(evt, activeMode);
    }
    return;
  }

  const colorBtn = event.target.closest("[data-annot-color]");
  if (colorBtn) {
    activeAnnotColor = normalizeAnnotColor(colorBtn.getAttribute("data-annot-color"));
    isAnnotDrawMode = true;
    isMaskMode = false;
    showAnnotations = true;
    renderInspector();
    return;
  }

  const actionBtn = event.target.closest("[data-annot-action]");
  if (actionBtn) {
    const action = actionBtn.getAttribute("data-annot-action");
    if (action === "toggle-draw") {
      isAnnotDrawMode = !isAnnotDrawMode;
      if (isAnnotDrawMode) {
        isMaskMode = false;
        showAnnotations = true;
      }
      renderInspector();
    } else if (action === "toggle-visible") {
      showAnnotations = !showAnnotations;
      if (!showAnnotations) isAnnotDrawMode = false;
      renderInspector();
    } else if (action === "clear-shot") {
      const { activeMode } = resolveEventShot(evt);
      if (Array.isArray(evt.annotations)) {
        evt.annotations = evt.annotations.filter(
          (ann) => (ann.target === "post" ? "post" : "pre") !== activeMode
        );
      }
      persistBundleToBackground();
      renderTimeline();
      renderInspector();
    }
    return;
  }

  const delBtn = event.target.closest("[data-annot-delete-id]");
  if (delBtn) {
    const delId = delBtn.getAttribute("data-annot-delete-id");
    if (Array.isArray(evt.annotations)) {
      evt.annotations = evt.annotations.filter((ann) => ann.id !== delId);
    }
    persistBundleToBackground();
    renderTimeline();
    renderInspector();
  }
});

screenshotContainer.addEventListener("input", (event) => {
  const inputEl = event.target.closest("[data-annot-label-id]");
  if (!inputEl || !currentBundle || !selectedEventId) return;
  const evt = currentBundle.events.find((e) => e.eventId === selectedEventId);
  if (!evt || !Array.isArray(evt.annotations)) return;
  const annId = inputEl.getAttribute("data-annot-label-id");
  const ann = evt.annotations.find((a) => a.id === annId);
  if (!ann) return;

  ann.label = inputEl.value;
  const { activeMode } = resolveEventShot(evt);
  const shotAnnotations = getShotAnnotations(evt, activeMode);
  const shotIdx = shotAnnotations.findIndex((a) => a.id === annId);
  const tagEl = screenshotContainer.querySelector(
    `[data-annot-tag-id="${CSS.escape(annId)}"]`
  );
  if (tagEl && shotIdx >= 0) {
    const trimmed = String(ann.label || "").trim();
    tagEl.textContent = trimmed ? `#${shotIdx + 1}: ${trimmed}` : `#${shotIdx + 1}`;
  }
  persistBundleToBackground();
});

screenshotContainer.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || !currentBundle || !selectedEventId) return;
  const evt = currentBundle.events.find((e) => e.eventId === selectedEventId);
  if (!evt) return;

  const maskLayer = event.target.closest("#maskLayer");
  if (maskLayer) {
    if (event.target.closest("[data-mask-delete-id]")) return;

    const stage = maskLayer.closest("#annotStage");
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const handleEl = event.target.closest("[data-mask-handle]");
    if (handleEl) {
      const boxEl = handleEl.closest("[data-mask-id]");
      const maskId = boxEl?.getAttribute("data-mask-id");
      const mask = pendingMasks.find((m) => m.id === maskId);
      if (!boxEl || !mask) return;
      event.preventDefault();
      try {
        maskLayer.setPointerCapture(event.pointerId);
      } catch {
        // Ignore pointer capture errors
      }
      activeMaskOp = {
        kind: "resize-mask",
        dir: handleEl.getAttribute("data-mask-handle"),
        pointerId: event.pointerId,
        maskId: mask.id,
        boxEl,
        layer: maskLayer,
        stageRect: rect,
        startClientX: event.clientX,
        startClientY: event.clientY,
        orig: {
          xPct: mask.xPct,
          yPct: mask.yPct,
          wPct: mask.wPct,
          hPct: mask.hPct,
        },
        needsFocusRender: false,
      };
      return;
    }

    const boxEl = event.target.closest("[data-mask-id]");
    if (boxEl) {
      const maskId = boxEl.getAttribute("data-mask-id");
      const mask = pendingMasks.find((m) => m.id === maskId);
      if (!mask) return;
      const needsFocusRender = activeMaskId !== mask.id;
      activeMaskId = mask.id;
      activeMaskStyle = mask.style === "pixelate" ? "pixelate" : "solid";
      event.preventDefault();
      try {
        maskLayer.setPointerCapture(event.pointerId);
      } catch {
        // Ignore pointer capture errors
      }
      activeMaskOp = {
        kind: "move-mask",
        pointerId: event.pointerId,
        maskId: mask.id,
        boxEl,
        layer: maskLayer,
        stageRect: rect,
        startClientX: event.clientX,
        startClientY: event.clientY,
        orig: {
          xPct: mask.xPct,
          yPct: mask.yPct,
          wPct: mask.wPct,
          hPct: mask.hPct,
        },
        needsFocusRender,
      };
      return;
    }

    if (isMaskMode) {
      const maskDraftEl = stage.querySelector("#maskDraftBox");
      if (!maskDraftEl) return;
      const startX = clampPct(((event.clientX - rect.left) / rect.width) * 100);
      const startY = clampPct(((event.clientY - rect.top) / rect.height) * 100);
      const { activeMode } = resolveEventShot(evt);
      event.preventDefault();
      try {
        maskLayer.setPointerCapture(event.pointerId);
      } catch {
        // Ignore pointer capture errors
      }
      activeMaskOp = {
        kind: "draw-mask",
        pointerId: event.pointerId,
        eventId: evt.eventId,
        target: activeMode,
        layer: maskLayer,
        draftEl: maskDraftEl,
        stageRect: rect,
        startX,
        startY,
        curX: startX,
        curY: startY,
      };
      maskDraftEl.style.left = `${startX}%`;
      maskDraftEl.style.top = `${startY}%`;
      maskDraftEl.style.width = "0%";
      maskDraftEl.style.height = "0%";
      maskDraftEl.style.background =
        activeMaskStyle === "pixelate" ? "rgba(79, 70, 229, 0.28)" : "rgba(9, 9, 11, 0.72)";
      maskDraftEl.hidden = false;
      return;
    }
  }

  if (!isAnnotDrawMode) return;
  const layer = event.target.closest("#annotLayer");
  if (!layer) return;
  const stage = layer.closest("#annotStage");
  const draftEl = stage ? stage.querySelector("#annotDraftBox") : null;
  if (!stage || !draftEl) return;

  const rect = stage.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const startX = clampPct(((event.clientX - rect.left) / rect.width) * 100);
  const startY = clampPct(((event.clientY - rect.top) / rect.height) * 100);
  const { activeMode } = resolveEventShot(evt);

  event.preventDefault();
  try {
    layer.setPointerCapture(event.pointerId);
  } catch {
    // Ignore pointer capture errors
  }

  activeDrawSession = {
    pointerId: event.pointerId,
    eventId: evt.eventId,
    target: activeMode,
    stageRect: rect,
    startX,
    startY,
    curX: startX,
    curY: startY,
    layer,
    draftEl,
  };

  const color = normalizeAnnotColor(activeAnnotColor);
  draftEl.style.borderColor = color;
  draftEl.style.background = `${color}1f`;
  draftEl.style.left = `${startX}%`;
  draftEl.style.top = `${startY}%`;
  draftEl.style.width = "0%";
  draftEl.style.height = "0%";
  draftEl.hidden = false;
});

screenshotContainer.addEventListener("pointermove", (event) => {
  if (activeMaskOp && event.pointerId === activeMaskOp.pointerId) {
    const op = activeMaskOp;
    if (op.kind === "draw-mask") {
      const curX = clampPct(((event.clientX - op.stageRect.left) / op.stageRect.width) * 100);
      const curY = clampPct(((event.clientY - op.stageRect.top) / op.stageRect.height) * 100);
      op.curX = curX;
      op.curY = curY;
      op.draftEl.style.left = `${Math.min(op.startX, curX)}%`;
      op.draftEl.style.top = `${Math.min(op.startY, curY)}%`;
      op.draftEl.style.width = `${Math.abs(curX - op.startX)}%`;
      op.draftEl.style.height = `${Math.abs(curY - op.startY)}%`;
      return;
    }

    const mask = pendingMasks.find((m) => m.id === op.maskId);
    if (!mask) return;
    const dxPct = ((event.clientX - op.startClientX) / op.stageRect.width) * 100;
    const dyPct = ((event.clientY - op.startClientY) / op.stageRect.height) * 100;

    if (op.kind === "move-mask") {
      const newX = roundPct(clampBetween(op.orig.xPct + dxPct, 0, 100 - op.orig.wPct));
      const newY = roundPct(clampBetween(op.orig.yPct + dyPct, 0, 100 - op.orig.hPct));
      mask.xPct = newX;
      mask.yPct = newY;
      op.boxEl.style.left = `${newX}%`;
      op.boxEl.style.top = `${newY}%`;
      return;
    }

    if (op.kind === "resize-mask") {
      const minSize = 1.5;
      let left = op.orig.xPct;
      let top = op.orig.yPct;
      let right = op.orig.xPct + op.orig.wPct;
      let bottom = op.orig.yPct + op.orig.hPct;

      if (op.dir.includes("w")) {
        left = clampBetween(op.orig.xPct + dxPct, 0, right - minSize);
      }
      if (op.dir.includes("e")) {
        right = clampBetween(op.orig.xPct + op.orig.wPct + dxPct, left + minSize, 100);
      }
      if (op.dir.includes("n")) {
        top = clampBetween(op.orig.yPct + dyPct, 0, bottom - minSize);
      }
      if (op.dir.includes("s")) {
        bottom = clampBetween(op.orig.yPct + op.orig.hPct + dyPct, top + minSize, 100);
      }

      mask.xPct = roundPct(left);
      mask.yPct = roundPct(top);
      mask.wPct = roundPct(right - left);
      mask.hPct = roundPct(bottom - top);

      op.boxEl.style.left = `${mask.xPct}%`;
      op.boxEl.style.top = `${mask.yPct}%`;
      op.boxEl.style.width = `${mask.wPct}%`;
      op.boxEl.style.height = `${mask.hPct}%`;
      return;
    }
  }

  if (!activeDrawSession || event.pointerId !== activeDrawSession.pointerId) return;
  const { stageRect, startX, startY, draftEl } = activeDrawSession;
  const curX = clampPct(((event.clientX - stageRect.left) / stageRect.width) * 100);
  const curY = clampPct(((event.clientY - stageRect.top) / stageRect.height) * 100);
  activeDrawSession.curX = curX;
  activeDrawSession.curY = curY;

  const left = Math.min(startX, curX);
  const top = Math.min(startY, curY);
  const width = Math.abs(curX - startX);
  const height = Math.abs(curY - startY);

  draftEl.style.left = `${left}%`;
  draftEl.style.top = `${top}%`;
  draftEl.style.width = `${width}%`;
  draftEl.style.height = `${height}%`;
});

function finishMaskOp(event, cancelled = false) {
  if (!activeMaskOp || event.pointerId !== activeMaskOp.pointerId) return false;
  const op = activeMaskOp;
  activeMaskOp = null;

  try {
    op.layer.releasePointerCapture(event.pointerId);
  } catch {
    // Ignore pointer capture errors
  }

  if (op.kind === "draw-mask") {
    op.draftEl.hidden = true;
    if (cancelled || !currentBundle) return true;
    const xPct = clampPct(Math.min(op.startX, op.curX));
    const yPct = clampPct(Math.min(op.startY, op.curY));
    const wPct = clampPct(Math.abs(op.curX - op.startX));
    const hPct = clampPct(Math.abs(op.curY - op.startY));
    if (wPct < 1.5 || hPct < 1.5) return true;

    const newMask = {
      id: `mask_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      eventId: op.eventId,
      target: op.target,
      xPct,
      yPct,
      wPct,
      hPct,
      style: activeMaskStyle === "pixelate" ? "pixelate" : "solid",
    };
    pendingMasks.push(newMask);
    activeMaskId = newMask.id;
    renderInspector();
    return true;
  }

  if (op.needsFocusRender) {
    renderInspector();
  }
  return true;
}

function finishAnnotDraw(event, cancelled = false) {
  if (finishMaskOp(event, cancelled)) return;
  if (!activeDrawSession || event.pointerId !== activeDrawSession.pointerId) return;
  const session = activeDrawSession;
  activeDrawSession = null;

  session.draftEl.hidden = true;
  try {
    session.layer.releasePointerCapture(event.pointerId);
  } catch {
    // Ignore pointer capture errors
  }

  if (cancelled || !currentBundle) return;

  const xPct = clampPct(Math.min(session.startX, session.curX));
  const yPct = clampPct(Math.min(session.startY, session.curY));
  const wPct = clampPct(Math.abs(session.curX - session.startX));
  const hPct = clampPct(Math.abs(session.curY - session.startY));
  if (wPct < 1.5 || hPct < 1.5) return;

  const evt = currentBundle.events.find((e) => e.eventId === session.eventId);
  if (!evt) return;
  if (!Array.isArray(evt.annotations)) {
    evt.annotations = [];
  }

  evt.annotations.push({
    id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    target: session.target,
    xPct,
    yPct,
    wPct,
    hPct,
    color: normalizeAnnotColor(activeAnnotColor),
    label: "",
  });

  showAnnotations = true;
  persistBundleToBackground();
  renderTimeline();
  renderInspector();
}

screenshotContainer.addEventListener("pointerup", (event) => finishAnnotDraw(event, false));
screenshotContainer.addEventListener("pointercancel", (event) => finishAnnotDraw(event, true));

document.addEventListener("keydown", (event) => {
  if (!activeMaskId || !currentBundle) return;
  const tag = event.target?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  if (event.key === "Delete" || event.key === "Backspace") {
    const before = pendingMasks.length;
    pendingMasks = pendingMasks.filter((m) => m.id !== activeMaskId);
    if (pendingMasks.length !== before) {
      event.preventDefault();
      activeMaskId = null;
      renderInspector();
    }
  }
});

timelineList.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-event-id]");
  if (!btn || !currentBundle) return;
  const eventId = btn.getAttribute("data-event-id");
  const evt = currentBundle.events.find((e) => e.eventId === eventId);
  if (!evt) return;

  selectedEventId = evt.eventId;
  activeMaskId = null;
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

function findPrimaryDomSnapshot(bundle = currentBundle) {
  if (!bundle || !Array.isArray(bundle.events)) return null;
  const selected = selectedEventId
    ? bundle.events.find((e) => e.eventId === selectedEventId)
    : null;
  if (selected?.domSnapshot?.html) {
    return { html: selected.domSnapshot.html, id: selected.eventId };
  }
  for (let i = bundle.events.length - 1; i >= 0; i -= 1) {
    const evt = bundle.events[i];
    if (evt?.domSnapshot?.html) {
      return { html: evt.domSnapshot.html, id: evt.eventId };
    }
  }
  return null;
}

function downloadPrimaryDomSnapshot() {
  const snap = findPrimaryDomSnapshot();
  if (!snap) {
    showBanner("Kein DOM-Snapshot in dieser Aufnahme vorhanden.");
    return;
  }
  const filename = `dom-snapshot-${snap.id || currentBundle?.sessionId || Date.now()}.html`;
  triggerDownload(new Blob([snap.html], { type: "text/html;charset=utf-8" }), filename);
  showBanner(`${filename} heruntergeladen.`);
}

if (downloadDomHtmlBtn) {
  downloadDomHtmlBtn.addEventListener("click", downloadPrimaryDomSnapshot);
}
if (topDownloadDomBtn) {
  topDownloadDomBtn.addEventListener("click", downloadPrimaryDomSnapshot);
}

topDownloadAudioBtn.addEventListener("click", () => {
  if (!currentBundle?.audioBase64) return;
  const blob = base64ToBlob(
    currentBundle.audioBase64,
    currentBundle.audioMimeType || "audio/webm"
  );
  triggerDownload(blob, `audio-${currentBundle.sessionId || Date.now()}.webm`);
});

function ensureNoPendingMasksBeforeExport() {
  if (pendingMasks.length === 0) return true;
  const first = pendingMasks[0];
  selectedEventId = first.eventId;
  shotModeByEventId[first.eventId] = first.target;
  activeMaskId = first.id;
  renderTimeline();
  renderInspector();
  showBanner("Bitte offene Maskierung zuerst über ‚Dauerhaft anwenden‘ ins Bild übernehmen oder verwerfen.");
  return false;
}

topDownloadJsonBtn.addEventListener("click", () => {
  if (!currentBundle) return;
  if (!ensureNoPendingMasksBeforeExport()) return;
  triggerDownload(
    new Blob([JSON.stringify(currentBundle, null, 2)], { type: "application/json" }),
    `session-${currentBundle.sessionId || Date.now()}.json`
  );
});

topDownloadHtmlBtn.addEventListener("click", () => {
  if (!currentBundle) return;
  if (!ensureNoPendingMasksBeforeExport()) return;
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
