function parseTimecodeToMs(raw) {
  const cleaned = String(raw || "").trim().replace(",", ".");
  const parts = cleaned.split(":");
  if (parts.length === 2) {
    const mins = Number(parts[0]);
    const secs = Number(parts[1]);
    if (Number.isFinite(mins) && Number.isFinite(secs)) {
      return Math.round((mins * 60 + secs) * 1000);
    }
  } else if (parts.length === 3) {
    const hrs = Number(parts[0]);
    const mins = Number(parts[1]);
    const secs = Number(parts[2]);
    if (Number.isFinite(hrs) && Number.isFinite(mins) && Number.isFinite(secs)) {
      return Math.round((hrs * 3600 + mins * 60 + secs) * 1000);
    }
  }
  return null;
}

export function formatMs(ms) {
  const safe = Math.max(0, Math.round(ms || 0));
  const totalSec = Math.floor(safe / 1000);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  const remMs = String(safe % 1000).padStart(3, "0");
  return `${mins}:${secs}.${remMs}`;
}

export function extractAssertionFromSpeech(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return null;

  const assertionCue =
    /(muss|soll|sollte|erwarte|prüfe|überprüfe|erscheint|stehen|anzeigen|sichtbar|weitergeleitet|verify|expect|should|must|assert|contains)/i;

  if (!assertionCue.test(trimmed)) {
    return null;
  }

  const quotedMatch = trimmed.match(/['"„“»«]([^'"„“»«]{2,100})['"”„»«]/);
  if (quotedMatch?.[1]) {
    return quotedMatch[1].trim();
  }

  const clauseMatch = trimmed.match(
    /(?:dass|steht|erscheint|anzeigt|erwarte(?: ich)?|prüfe(?: ich)?|verify|expect|should (?:show|display|contain)|must (?:show|display|contain))\s+(.{3,80})/i
  );
  if (clauseMatch?.[1]) {
    return clauseMatch[1].replace(/[.!?]+$/, "").trim();
  }

  return trimmed;
}

export function parseManualTranscript(rawText, events = [], durationMs = 0) {
  const normalized = String(rawText || "").replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const segments = [];
  const lines = normalized.split("\n");

  const timeRangeRegex =
    /^(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)/;

  let i = 0;
  let usedSrt = false;
  while (i < lines.length) {
    const line = lines[i].trim();
    const rangeMatch = line.match(timeRangeRegex);
    if (rangeMatch) {
      usedSrt = true;
      const startMs = parseTimecodeToMs(rangeMatch[1]) ?? 0;
      const endMs = parseTimecodeToMs(rangeMatch[2]) ?? startMs + 3000;
      const textLines = [];
      i += 1;
      while (i < lines.length && lines[i].trim() !== "") {
        textLines.push(lines[i].trim());
        i += 1;
      }
      const text = textLines.join(" ").trim();
      if (text) {
        segments.push({
          id: `seg_${segments.length + 1}`,
          startMs,
          endMs,
          text,
          detectedAssertion: extractAssertionFromSpeech(text),
        });
      }
    }
    i += 1;
  }

  if (!usedSrt) {
    const lineTimestampRegex =
      /^\[?(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\]?(?:\s*[-–:]\s*|\s+)(.+)$/;
    const nonEmptyLines = lines.map((l) => l.trim()).filter((l) => l && !/^WEBVTT$/i.test(l));
    const hasExplicitTimestamps = nonEmptyLines.some((l) => lineTimestampRegex.test(l));
    const totalDuration = Math.max(
      durationMs || 0,
      (events[events.length - 1]?.timestampMs ?? 0) + 2000,
      10000
    );

    nonEmptyLines.forEach((line, idx) => {
      const match = line.match(lineTimestampRegex);
      if (match) {
        const startMs = parseTimecodeToMs(match[1]) ?? 0;
        const text = match[2].trim();
        segments.push({
          id: `seg_${idx + 1}`,
          startMs,
          endMs: startMs + 3000,
          text,
          detectedAssertion: extractAssertionFromSpeech(text),
        });
      } else if (!hasExplicitTimestamps) {
        const fallbackEvent = events[idx];
        const startMs = fallbackEvent
          ? fallbackEvent.timestampMs
          : Math.round((idx / Math.max(1, nonEmptyLines.length)) * totalDuration);
        segments.push({
          id: `seg_${idx + 1}`,
          startMs,
          endMs: startMs + 3000,
          text: line,
          matchedEventId: fallbackEvent?.eventId ?? null,
          detectedAssertion: extractAssertionFromSpeech(line),
        });
      } else {
        const prev = segments[segments.length - 1];
        if (prev) {
          prev.text = `${prev.text} ${line}`.trim();
          prev.detectedAssertion = extractAssertionFromSpeech(prev.text);
        }
      }
    });
  }

  segments.sort((a, b) => a.startMs - b.startMs);
  for (let idx = 0; idx < segments.length; idx += 1) {
    const next = segments[idx + 1];
    if (next && segments[idx].endMs > next.startMs) {
      segments[idx].endMs = next.startMs;
    }
    if (!segments[idx].matchedEventId && events.length > 0) {
      let bestEvent = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const evt of events) {
        const dist = Math.abs(evt.timestampMs - segments[idx].startMs);
        if (dist < bestDist) {
          bestDist = dist;
          bestEvent = evt;
        }
      }
      if (bestEvent && bestDist <= 8000) {
        segments[idx].matchedEventId = bestEvent.eventId;
      }
    }
  }

  return segments;
}

function escapeSingleQuote(val) {
  return String(val || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function escapeDoubleQuote(val) {
  return String(val || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function sanitizeIdentifier(raw) {
  const cleaned = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "recorded_walkthrough";
}

function isLikelyDynamicId(id) {
  return /\d{4,}|^[0-9a-f]{8}-[0-9a-f]{4}/i.test(id);
}

function getPlaywrightTsLocator(meta = {}) {
  if (meta.dataTestId) {
    return `page.getByTestId('${escapeSingleQuote(meta.dataTestId)}')`;
  }
  if (meta.ariaLabel) {
    return `page.getByLabel('${escapeSingleQuote(meta.ariaLabel)}')`;
  }
  if (
    (meta.tagName === "button" || meta.role === "button") &&
    meta.innerText &&
    meta.innerText.length <= 60
  ) {
    return `page.getByRole('button', { name: '${escapeSingleQuote(meta.innerText)}' })`;
  }
  if (meta.tagName === "a" && meta.innerText && meta.innerText.length <= 60) {
    return `page.getByRole('link', { name: '${escapeSingleQuote(meta.innerText)}' })`;
  }
  if (meta.placeholder) {
    return `page.getByPlaceholder('${escapeSingleQuote(meta.placeholder)}')`;
  }
  if (meta.id && !isLikelyDynamicId(meta.id)) {
    return `page.locator('#${escapeSingleQuote(meta.id)}')`;
  }
  if (meta.name) {
    return `page.locator('${meta.tagName}[name="${escapeDoubleQuote(meta.name)}"]')`;
  }
  if (meta.innerText && meta.innerText.length <= 50) {
    return `page.getByText('${escapeSingleQuote(meta.innerText)}').first()`;
  }
  return `page.locator('${escapeSingleQuote(meta.cssSelector || meta.tagName || "body")}')`;
}

function getPlaywrightPyLocator(meta = {}) {
  if (meta.dataTestId) {
    return `page.get_by_test_id("${escapeDoubleQuote(meta.dataTestId)}")`;
  }
  if (meta.ariaLabel) {
    return `page.get_by_label("${escapeDoubleQuote(meta.ariaLabel)}")`;
  }
  if (
    (meta.tagName === "button" || meta.role === "button") &&
    meta.innerText &&
    meta.innerText.length <= 60
  ) {
    return `page.get_by_role("button", name="${escapeDoubleQuote(meta.innerText)}")`;
  }
  if (meta.tagName === "a" && meta.innerText && meta.innerText.length <= 60) {
    return `page.get_by_role("link", name="${escapeDoubleQuote(meta.innerText)}")`;
  }
  if (meta.placeholder) {
    return `page.get_by_placeholder("${escapeDoubleQuote(meta.placeholder)}")`;
  }
  if (meta.id && !isLikelyDynamicId(meta.id)) {
    return `page.locator("#${escapeDoubleQuote(meta.id)}")`;
  }
  if (meta.name) {
    return `page.locator('${meta.tagName}[name="${escapeDoubleQuote(meta.name)}"]')`;
  }
  if (meta.innerText && meta.innerText.length <= 50) {
    return `page.get_by_text("${escapeDoubleQuote(meta.innerText)}").first`;
  }
  return `page.locator("${escapeDoubleQuote(meta.cssSelector || meta.tagName || "body")}")`;
}

function getSeleniumLocatorTuple(meta = {}) {
  if (meta.dataTestId) {
    return `(By.CSS_SELECTOR, '[data-testid="${escapeDoubleQuote(meta.dataTestId)}"]')`;
  }
  if (meta.ariaLabel) {
    return `(By.CSS_SELECTOR, '[aria-label="${escapeDoubleQuote(meta.ariaLabel)}"]')`;
  }
  if (meta.id && !isLikelyDynamicId(meta.id)) {
    return `(By.ID, "${escapeDoubleQuote(meta.id)}")`;
  }
  if (meta.name) {
    return `(By.NAME, "${escapeDoubleQuote(meta.name)}")`;
  }
  if (
    (meta.tagName === "button" || meta.tagName === "a" || meta.role === "button") &&
    meta.innerText &&
    meta.innerText.length <= 50
  ) {
    return `(By.XPATH, "//${meta.tagName}[contains(normalize-space(.), '${escapeSingleQuote(meta.innerText)}')]")`;
  }
  return `(By.CSS_SELECTOR, "${escapeDoubleQuote(meta.cssSelector || meta.tagName || "body")}")`;
}

function collectEventNotes(session) {
  const map = new Map();

  const ensure = (id) => {
    let entry = map.get(id);
    if (!entry) {
      entry = { notes: [], assertions: [] };
      map.set(id, entry);
    }
    return entry;
  };

  for (const evt of session.events || []) {
    const entry = ensure(evt.eventId);
    if (evt.spokenNote?.trim()) {
      entry.notes.push(evt.spokenNote.trim());
    }
    if (evt.expectedAssertion?.trim()) {
      entry.assertions.push(evt.expectedAssertion.trim());
    }
  }

  for (const seg of session.transcriptSegments || []) {
    if (seg.matchedEventId) {
      const entry = ensure(seg.matchedEventId);
      if (!entry.notes.includes(seg.text)) {
        entry.notes.push(seg.text);
      }
      if (seg.detectedAssertion && !entry.assertions.includes(seg.detectedAssertion)) {
        entry.assertions.push(seg.detectedAssertion);
      }
    }
  }

  return map;
}

function isUsernameFieldMeta(meta = {}) {
  if (meta.inputType === "password") return false;
  if (meta.inputType === "email") return true;
  const hay = [meta.id, meta.name, meta.dataTestId, meta.ariaLabel, meta.placeholder]
    .filter(Boolean)
    .join(" ");
  return /(user|username|benutzer|login|e-?mail|account)/i.test(hay);
}

export function generateTestCode(
  session,
  framework = "playwright-ts",
  customTestName = "",
  options = {}
) {
  const slug = sanitizeIdentifier(customTestName || session.sessionId || "walkthrough");
  const events = session.events || [];
  const startUrl = session.startUrl || events[0]?.url || "https://example.com";
  const noteMap = collectEventNotes(session);
  const parameterizeUsername = Boolean(options?.parameterizeUsername);

  if (framework === "playwright-ts") {
    const lines = [
      `import { test, expect } from '@playwright/test';`,
      ``,
      `test('${escapeSingleQuote(customTestName || `Walkthrough ${session.sessionId || "recording"}`)}', async ({ page }) => {`,
      `  await page.goto('${escapeSingleQuote(startUrl)}');`,
    ];

    let lastUrl = startUrl;

    for (const evt of events) {
      const meta = evt.elementMeta || {};
      const annotations = noteMap.get(evt.eventId);
      lines.push(``);
      lines.push(`  // [${formatMs(evt.timestampMs)}] ${String(evt.eventType || "event").toUpperCase()} (${meta.tagName || "element"})`);
      for (const note of annotations?.notes || []) {
        lines.push(`  // Notiz: ${note}`);
      }

      if (evt.url && evt.url !== lastUrl) {
        lines.push(`  await expect(page).toHaveURL('${escapeSingleQuote(evt.url)}');`);
        lastUrl = evt.url;
      }

      const locator = getPlaywrightTsLocator(meta);
      const effectiveVal =
        evt.replayValueOverride != null && String(evt.replayValueOverride).trim() !== ""
          ? String(evt.replayValueOverride)
          : evt.value ?? "";

      if (evt.eventType === "click") {
        lines.push(`  await ${locator}.click();`);
      } else if (evt.eventType === "change" || evt.eventType === "input") {
        if (meta.tagName === "select") {
          const selectVal = effectiveVal.split(" (")[0];
          lines.push(`  await ${locator}.selectOption('${escapeSingleQuote(selectVal)}');`);
        } else if (meta.inputType === "checkbox" || meta.inputType === "radio") {
          lines.push(effectiveVal !== "unchecked" ? `  await ${locator}.check();` : `  await ${locator}.uncheck();`);
        } else if (evt.value === "***MASKED***") {
          lines.push(
            `  await ${locator}.fill(process.env.TEST_PASSWORD ?? 'CHANGE_ME'); // Passwort maskiert`
          );
        } else if (parameterizeUsername && isUsernameFieldMeta(meta)) {
          lines.push(
            `  await ${locator}.fill(process.env.TEST_USERNAME ?? '${escapeSingleQuote(effectiveVal)}'); // Benutzerkonto parametrisiert`
          );
        } else {
          lines.push(`  await ${locator}.fill('${escapeSingleQuote(effectiveVal)}');`);
        }
      } else if (evt.eventType === "submit") {
        lines.push(`  await ${locator}.evaluate((form) => (form as HTMLFormElement).requestSubmit());`);
      }

      for (const assertion of annotations?.assertions || []) {
        lines.push(`  await expect(page.getByText('${escapeSingleQuote(assertion)}')).toBeVisible();`);
      }
    }

    const unmatched = (session.transcriptSegments || []).filter(
      (s) => !s.matchedEventId && s.detectedAssertion
    );
    if (unmatched.length > 0) {
      lines.push(``);
      lines.push(`  // Weitere Assertions aus dem manuellen Transkript`);
      for (const seg of unmatched) {
        lines.push(`  // [${formatMs(seg.startMs)}] ${seg.text}`);
        lines.push(
          `  await expect(page.getByText('${escapeSingleQuote(seg.detectedAssertion || "")}')).toBeVisible();`
        );
      }
    }

    lines.push(`});`);
    return {
      framework,
      filename: `test_${slug}.spec.ts`,
      code: lines.join("\n"),
    };
  }

  if (framework === "playwright-py") {
    const lines = [
      `import os`,
      `from playwright.sync_api import Page, expect`,
      ``,
      ``,
      `def test_${slug}(page: Page) -> None:`,
      `    page.goto("${escapeDoubleQuote(startUrl)}")`,
    ];

    let lastUrl = startUrl;

    for (const evt of events) {
      const meta = evt.elementMeta || {};
      const annotations = noteMap.get(evt.eventId);
      lines.push(``);
      lines.push(`    # [${formatMs(evt.timestampMs)}] ${String(evt.eventType || "event").toUpperCase()} (${meta.tagName || "element"})`);
      for (const note of annotations?.notes || []) {
        lines.push(`    # Notiz: ${note}`);
      }

      if (evt.url && evt.url !== lastUrl) {
        lines.push(`    expect(page).to_have_url("${escapeDoubleQuote(evt.url)}")`);
        lastUrl = evt.url;
      }

      const locator = getPlaywrightPyLocator(meta);
      const effectiveVal =
        evt.replayValueOverride != null && String(evt.replayValueOverride).trim() !== ""
          ? String(evt.replayValueOverride)
          : evt.value ?? "";

      if (evt.eventType === "click") {
        lines.push(`    ${locator}.click()`);
      } else if (evt.eventType === "change" || evt.eventType === "input") {
        if (meta.tagName === "select") {
          const selectVal = effectiveVal.split(" (")[0];
          lines.push(`    ${locator}.select_option("${escapeDoubleQuote(selectVal)}")`);
        } else if (meta.inputType === "checkbox" || meta.inputType === "radio") {
          lines.push(effectiveVal !== "unchecked" ? `    ${locator}.check()` : `    ${locator}.uncheck()`);
        } else if (evt.value === "***MASKED***") {
          lines.push(
            `    ${locator}.fill(os.environ.get("TEST_PASSWORD", "CHANGE_ME"))  # Passwort maskiert`
          );
        } else if (parameterizeUsername && isUsernameFieldMeta(meta)) {
          lines.push(
            `    ${locator}.fill(os.environ.get("TEST_USERNAME", "${escapeDoubleQuote(effectiveVal)}"))  # Benutzerkonto parametrisiert`
          );
        } else {
          lines.push(`    ${locator}.fill("${escapeDoubleQuote(effectiveVal)}")`);
        }
      } else if (evt.eventType === "submit") {
        lines.push(`    ${locator}.evaluate("form => form.requestSubmit()")`);
      }

      for (const assertion of annotations?.assertions || []) {
        lines.push(`    expect(page.get_by_text("${escapeDoubleQuote(assertion)}")).to_be_visible()`);
      }
    }

    const unmatched = (session.transcriptSegments || []).filter(
      (s) => !s.matchedEventId && s.detectedAssertion
    );
    if (unmatched.length > 0) {
      lines.push(``);
      lines.push(`    # Weitere Assertions aus dem manuellen Transkript`);
      for (const seg of unmatched) {
        lines.push(`    # [${formatMs(seg.startMs)}] ${seg.text}`);
        lines.push(
          `    expect(page.get_by_text("${escapeDoubleQuote(seg.detectedAssertion || "")}")).to_be_visible()`
        );
      }
    }

    return {
      framework,
      filename: `test_${slug}.py`,
      code: lines.join("\n"),
    };
  }

  const lines = [
    `import os`,
    `from selenium import webdriver`,
    `from selenium.webdriver.common.by import By`,
    `from selenium.webdriver.support.ui import WebDriverWait, Select`,
    `from selenium.webdriver.support import expected_conditions as EC`,
    ``,
    ``,
    `def test_${slug}() -> None:`,
    `    driver = webdriver.Chrome()`,
    `    wait = WebDriverWait(driver, 10)`,
    `    try:`,
    `        driver.get("${escapeDoubleQuote(startUrl)}")`,
  ];

  let lastUrl = startUrl;

  for (const evt of events) {
    const meta = evt.elementMeta || {};
    const annotations = noteMap.get(evt.eventId);
    lines.push(``);
    lines.push(`        # [${formatMs(evt.timestampMs)}] ${String(evt.eventType || "event").toUpperCase()} (${meta.tagName || "element"})`);
    for (const note of annotations?.notes || []) {
      lines.push(`        # Notiz: ${note}`);
    }

    if (evt.url && evt.url !== lastUrl) {
      lines.push(`        wait.until(EC.url_contains("${escapeDoubleQuote(evt.url)}"))`);
      lastUrl = evt.url;
    }

    const locatorTuple = getSeleniumLocatorTuple(meta);
    const effectiveVal =
      evt.replayValueOverride != null && String(evt.replayValueOverride).trim() !== ""
        ? String(evt.replayValueOverride)
        : evt.value ?? "";

    if (evt.eventType === "click") {
      lines.push(`        el = wait.until(EC.element_to_be_clickable(${locatorTuple}))`);
      lines.push(`        el.click()`);
    } else if (evt.eventType === "change" || evt.eventType === "input") {
      lines.push(`        el = wait.until(EC.visibility_of_element_located(${locatorTuple}))`);
      if (meta.tagName === "select") {
        const selectVal = effectiveVal.split(" (")[0];
        lines.push(`        Select(el).select_by_value("${escapeDoubleQuote(selectVal)}")`);
      } else if (meta.inputType === "checkbox" || meta.inputType === "radio") {
        lines.push(`        if not el.is_selected():`);
        lines.push(`            el.click()`);
      } else if (evt.value === "***MASKED***") {
        lines.push(`        el.clear()`);
        lines.push(
          `        el.send_keys(os.environ.get("TEST_PASSWORD", "CHANGE_ME"))  # Passwort maskiert`
        );
      } else if (parameterizeUsername && isUsernameFieldMeta(meta)) {
        lines.push(`        el.clear()`);
        lines.push(
          `        el.send_keys(os.environ.get("TEST_USERNAME", "${escapeDoubleQuote(effectiveVal)}"))  # Benutzerkonto parametrisiert`
        );
      } else {
        lines.push(`        el.clear()`);
        lines.push(`        el.send_keys("${escapeDoubleQuote(effectiveVal)}")`);
      }
    } else if (evt.eventType === "submit") {
      lines.push(`        form = wait.until(EC.presence_of_element_located(${locatorTuple}))`);
      lines.push(`        form.submit()`);
    }

    for (const assertion of annotations?.assertions || []) {
      lines.push(
        `        assert wait.until(EC.visibility_of_element_located((By.XPATH, "//*[contains(normalize-space(.), '${escapeSingleQuote(assertion)}')]")))`
      );
    }
  }

  const unmatched = (session.transcriptSegments || []).filter(
    (s) => !s.matchedEventId && s.detectedAssertion
  );
  if (unmatched.length > 0) {
    lines.push(``);
    lines.push(`        # Weitere Assertions aus dem manuellen Transkript`);
    for (const seg of unmatched) {
      lines.push(`        # [${formatMs(seg.startMs)}] ${seg.text}`);
      lines.push(
        `        assert wait.until(EC.visibility_of_element_located((By.XPATH, "//*[contains(normalize-space(.), '${escapeSingleQuote(seg.detectedAssertion || "")}')]")))`
      );
    }
  }

  lines.push(`    finally:`);
  lines.push(`        driver.quit()`);

  return {
    framework,
    filename: `test_${slug}_selenium.py`,
    code: lines.join("\n"),
  };
}

export function generateBugReportMarkdown(session, replayState = null) {
  const events = session?.events || [];
  const noteMap = collectEventNotes(session || {});
  const results = replayState?.stepResults || {};

  const lines = [
    `# Bug-Repro / Walkthrough: ${session?.sessionId || "recording"}`,
    ``,
    `- **Start-URL**: ${session?.startUrl || events[0]?.url || "—"}`,
    `- **Aufgenommen am**: ${session?.recordedAt ? new Date(session.recordedAt).toLocaleString("de-DE") : "—"}`,
    `- **Dauer**: ${formatMs(session?.durationMs || 0)}`,
    `- **Replay-Status**: ${replayState?.status && replayState.status !== "idle" ? replayState.status : "Noch nicht abgespielt"}`,
    ``,
    `## Schritte zur Reproduktion`,
    ``,
  ];

  events.forEach((evt, idx) => {
    const meta = evt.elementMeta || {};
    const label =
      meta.dataTestId || meta.ariaLabel || meta.innerText || meta.id || meta.cssSelector || meta.tagName;
    const notes = noteMap.get(evt.eventId)?.notes || [];
    const assertions = noteMap.get(evt.eventId)?.assertions || [];
    const stepRes = results[evt.eventId];

    let valueStr = "";
    if (evt.value === "***MASKED***") {
      valueStr = " (Passwort maskiert)";
    } else if (evt.value != null && evt.value !== "") {
      valueStr = ` -> Wert: \`${evt.value}\``;
    }

    lines.push(
      `${idx + 1}. **[${formatMs(evt.timestampMs)}] ${String(evt.eventType || "").toUpperCase()}** auf \`${label}\` (\`${meta.cssSelector || meta.tagName}\`)${valueStr}`
    );
    if (notes.length > 0) {
      lines.push(`   - Notiz: ${notes.join(" / ")}`);
    }
    if (assertions.length > 0) {
      lines.push(`   - Erwartet: "${assertions.join('", "')}"`);
    }
    if (stepRes && stepRes.status !== "pending") {
      const statusText =
        stepRes.status === "passed"
          ? `Bestanden (${stepRes.durationMs} ms)`
          : stepRes.status === "failed"
          ? `Fehlgeschlagen: ${stepRes.error || "Unbekannter Fehler"}`
          : stepRes.status;
      lines.push(`   - Replay-Ergebnis: ${statusText}`);
    }
  });

  if (session?.manualTranscriptRaw?.trim()) {
    lines.push(``);
    lines.push(`## Manuelles Transkript`);
    lines.push(``);
    lines.push("```text");
    lines.push(session.manualTranscriptRaw.trim());
    lines.push("```");
  }

  return lines.join("\n");
}

export function base64ToBlob(base64, mimeType = "audio/webm") {
  const clean = String(base64 || "").replace(/^data:[^;]+;base64,/, "");
  const binaryStr = atob(clean);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}
