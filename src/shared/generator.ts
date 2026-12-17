import type {
  ElementMeta,
  RecordedEvent,
  SessionBundle,
  TestFramework,
  TranscriptSegment,
} from "./types.ts";

function parseTimecodeToMs(raw: string): number | null {
  const cleaned = raw.trim().replace(",", ".");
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

export function extractAssertionFromSpeech(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Prefer quoted expected text when user states an expectation
  const assertionCue =
    /(muss|soll|sollte|erwarte|prüfe|überprüfe|erscheint|stehen|anzeigen|sichtbar|weitergeleitet|verify|expect|should|must|assert|contains)/i;

  if (!assertionCue.test(trimmed)) {
    return null;
  }

  const quotedMatch = trimmed.match(/['"„“»«]([^'"„“»«]{2,100})['"”„»«]/);
  if (quotedMatch?.[1]) {
    return quotedMatch[1].trim();
  }

  // Fallback: extract clause after cue words
  const clauseMatch = trimmed.match(
    /(?:dass|steht|erscheint|anzeigt|erwarte(?: ich)?|prüfe(?: ich)?|verify|expect|should (?:show|display|contain)|must (?:show|display|contain))\s+(.{3,80})/i
  );
  if (clauseMatch?.[1]) {
    return clauseMatch[1].replace(/[.!?]+$/, "").trim();
  }

  return trimmed;
}

export function parseManualTranscript(
  rawText: string,
  events: RecordedEvent[],
  durationMs: number
): TranscriptSegment[] {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const segments: TranscriptSegment[] = [];
  const lines = normalized.split("\n");

  // Detect SRT / VTT cue blocks first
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
      const textLines: string[] = [];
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
    // Parse [mm:ss] or mm:ss prefixed lines, or plain lines
    const lineTimestampRegex =
      /^\[?(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\]?(?:\s*[-–:]\s*|\s+)(.+)$/;
    const nonEmptyLines = lines.map((l) => l.trim()).filter((l) => l && !/^WEBVTT$/i.test(l));
    const hasExplicitTimestamps = nonEmptyLines.some((l) => lineTimestampRegex.test(l));
    const totalDuration = Math.max(durationMs || 0, (events[events.length - 1]?.timestampMs ?? 0) + 2000, 10000);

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
        // Distribute untimestamped lines sequentially across events or duration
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
        // Append continuation line to previous segment
        const prev = segments[segments.length - 1];
        if (prev) {
          prev.text = `${prev.text} ${line}`.trim();
          prev.detectedAssertion = extractAssertionFromSpeech(prev.text);
        }
      }
    });
  }

  // Sort chronologically and fix endMs
  segments.sort((a, b) => a.startMs - b.startMs);
  for (let idx = 0; idx < segments.length; idx += 1) {
    const next = segments[idx + 1];
    if (next && segments[idx].endMs > next.startMs) {
      segments[idx].endMs = next.startMs;
    }
    if (!segments[idx].matchedEventId && events.length > 0) {
      let bestEvent: RecordedEvent | null = null;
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

function escapeSingleQuote(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function escapeDoubleQuote(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function sanitizeIdentifier(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "recorded_walkthrough";
}

function isLikelyDynamicId(id: string): boolean {
  return /\d{4,}|^[0-9a-f]{8}-[0-9a-f]{4}/i.test(id);
}

function getPlaywrightTsLocator(meta: ElementMeta): string {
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
  return `page.locator('${escapeSingleQuote(meta.cssSelector || meta.tagName)}')`;
}

function getPlaywrightPyLocator(meta: ElementMeta): string {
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
  return `page.locator("${escapeDoubleQuote(meta.cssSelector || meta.tagName)}")`;
}

function getSeleniumLocatorTuple(meta: ElementMeta): string {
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
  return `(By.CSS_SELECTOR, "${escapeDoubleQuote(meta.cssSelector || meta.tagName)}")`;
}

function collectEventNotes(
  session: SessionBundle
): Map<string, { notes: string[]; assertions: string[] }> {
  const map = new Map<string, { notes: string[]; assertions: string[] }>();

  const ensure = (id: string) => {
    let entry = map.get(id);
    if (!entry) {
      entry = { notes: [], assertions: [] };
      map.set(id, entry);
    }
    return entry;
  };

  for (const evt of session.events) {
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

export function formatMs(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const totalSec = Math.floor(safe / 1000);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  const remMs = String(safe % 1000).padStart(3, "0");
  return `${mins}:${secs}.${remMs}`;
}

function getJsErrorKindLabel(kind?: string): string {
  if (kind === "unhandled-rejection") return "Promise Rejection";
  if (kind === "console-error") return "console.error";
  return "Laufzeitfehler";
}

function formatJsErrorLocation(err?: RecordedEvent["errorMeta"]): string {
  if (!err) return "";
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

export function generateTestCode(
  session: SessionBundle,
  framework: TestFramework,
  customTestName?: string
): { framework: TestFramework; filename: string; code: string } {
  const slug = sanitizeIdentifier(customTestName || session.sessionId || "walkthrough");
  const startUrl = session.startUrl || session.events[0]?.url || "http://localhost:3000";
  const noteMap = collectEventNotes(session);

  if (framework === "playwright-ts") {
    const lines: string[] = [
      `import { test, expect } from '@playwright/test';`,
      ``,
      `test('${escapeSingleQuote(customTestName || `Walkthrough ${session.sessionId}`)}', async ({ page }) => {`,
      `  await page.goto('${escapeSingleQuote(startUrl)}');`,
    ];

    let lastUrl = startUrl;

    for (const evt of session.events) {
      const meta = evt.elementMeta;
      const annotations = noteMap.get(evt.eventId);

      if (evt.eventType === "js-error") {
        const err = evt.errorMeta;
        const msg = String(err?.message || meta.innerText || "Unbekannter JS-Fehler")
          .replace(/\s+/g, " ")
          .trim();
        const loc = formatJsErrorLocation(err);
        lines.push(``);
        lines.push(`  // [${formatMs(evt.timestampMs)}] JS-FEHLER (${getJsErrorKindLabel(err?.kind)}): ${msg}`);
        if (loc) {
          lines.push(`  // Quelle: ${loc}`);
        }
        for (const note of annotations?.notes || []) {
          lines.push(`  // Notiz: ${note}`);
        }
        for (const assertion of annotations?.assertions || []) {
          lines.push(`  await expect(page.getByText('${escapeSingleQuote(assertion)}')).toBeVisible();`);
        }
        continue;
      }

      lines.push(``);
      lines.push(`  // [${formatMs(evt.timestampMs)}] ${evt.eventType.toUpperCase()} (${meta.tagName})`);
      for (const note of annotations?.notes || []) {
        lines.push(`  // Notiz: ${note}`);
      }

      if (evt.url && evt.url !== lastUrl) {
        lines.push(`  await expect(page).toHaveURL('${escapeSingleQuote(evt.url)}');`);
        lastUrl = evt.url;
      }

      const locator = getPlaywrightTsLocator(meta);

      if (evt.eventType === "click") {
        lines.push(`  await ${locator}.click();`);
      } else if (evt.eventType === "change" || evt.eventType === "input") {
        if (meta.tagName === "select") {
          const selectVal = (evt.value || "").split(" (")[0];
          lines.push(`  await ${locator}.selectOption('${escapeSingleQuote(selectVal)}');`);
        } else if (meta.inputType === "checkbox" || meta.inputType === "radio") {
          const shouldCheck = evt.value !== "unchecked";
          lines.push(
            shouldCheck
              ? `  await ${locator}.check();`
              : `  await ${locator}.uncheck();`
          );
        } else if (evt.value === "***MASKED***") {
          lines.push(
            `  await ${locator}.fill(process.env.TEST_PASSWORD ?? 'CHANGE_ME'); // Passwort maskiert`
          );
        } else {
          lines.push(`  await ${locator}.fill('${escapeSingleQuote(evt.value ?? "")}');`);
        }
      } else if (evt.eventType === "submit") {
        lines.push(`  await ${locator}.evaluate((form) => (form as HTMLFormElement).requestSubmit());`);
      }

      for (const assertion of annotations?.assertions || []) {
        lines.push(`  await expect(page.getByText('${escapeSingleQuote(assertion)}')).toBeVisible();`);
      }
    }

    // Unmatched transcript assertions at the end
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
    const lines: string[] = [
      `import os`,
      `from playwright.sync_api import Page, expect`,
      ``,
      ``,
      `def test_${slug}(page: Page) -> None:`,
      `    page.goto("${escapeDoubleQuote(startUrl)}")`,
    ];

    let lastUrl = startUrl;

    for (const evt of session.events) {
      const meta = evt.elementMeta;
      const annotations = noteMap.get(evt.eventId);

      if (evt.eventType === "js-error") {
        const err = evt.errorMeta;
        const msg = String(err?.message || meta.innerText || "Unbekannter JS-Fehler")
          .replace(/\s+/g, " ")
          .trim();
        const loc = formatJsErrorLocation(err);
        lines.push(``);
        lines.push(`    # [${formatMs(evt.timestampMs)}] JS-FEHLER (${getJsErrorKindLabel(err?.kind)}): ${msg}`);
        if (loc) {
          lines.push(`    # Quelle: ${loc}`);
        }
        for (const note of annotations?.notes || []) {
          lines.push(`    # Notiz: ${note}`);
        }
        for (const assertion of annotations?.assertions || []) {
          lines.push(`    expect(page.get_by_text("${escapeDoubleQuote(assertion)}")).to_be_visible()`);
        }
        continue;
      }

      lines.push(``);
      lines.push(`    # [${formatMs(evt.timestampMs)}] ${evt.eventType.toUpperCase()} (${meta.tagName})`);
      for (const note of annotations?.notes || []) {
        lines.push(`    # Notiz: ${note}`);
      }

      if (evt.url && evt.url !== lastUrl) {
        lines.push(`    expect(page).to_have_url("${escapeDoubleQuote(evt.url)}")`);
        lastUrl = evt.url;
      }

      const locator = getPlaywrightPyLocator(meta);

      if (evt.eventType === "click") {
        lines.push(`    ${locator}.click()`);
      } else if (evt.eventType === "change" || evt.eventType === "input") {
        if (meta.tagName === "select") {
          const selectVal = (evt.value || "").split(" (")[0];
          lines.push(`    ${locator}.select_option("${escapeDoubleQuote(selectVal)}")`);
        } else if (meta.inputType === "checkbox" || meta.inputType === "radio") {
          lines.push(
            evt.value !== "unchecked" ? `    ${locator}.check()` : `    ${locator}.uncheck()`
          );
        } else if (evt.value === "***MASKED***") {
          lines.push(
            `    ${locator}.fill(os.environ.get("TEST_PASSWORD", "CHANGE_ME"))  # Passwort maskiert`
          );
        } else {
          lines.push(`    ${locator}.fill("${escapeDoubleQuote(evt.value ?? "")}")`);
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

  // selenium-py
  const lines: string[] = [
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

  for (const evt of session.events) {
    const meta = evt.elementMeta;
    const annotations = noteMap.get(evt.eventId);

    if (evt.eventType === "js-error") {
      const err = evt.errorMeta;
      const msg = String(err?.message || meta.innerText || "Unbekannter JS-Fehler")
        .replace(/\s+/g, " ")
        .trim();
      const loc = formatJsErrorLocation(err);
      lines.push(``);
      lines.push(`        # [${formatMs(evt.timestampMs)}] JS-FEHLER (${getJsErrorKindLabel(err?.kind)}): ${msg}`);
      if (loc) {
        lines.push(`        # Quelle: ${loc}`);
      }
      for (const note of annotations?.notes || []) {
        lines.push(`        # Notiz: ${note}`);
      }
      for (const assertion of annotations?.assertions || []) {
        lines.push(
          `        assert wait.until(EC.visibility_of_element_located((By.XPATH, "//*[contains(normalize-space(.), '${escapeSingleQuote(assertion)}')]")))`
        );
      }
      continue;
    }

    lines.push(``);
    lines.push(`        # [${formatMs(evt.timestampMs)}] ${evt.eventType.toUpperCase()} (${meta.tagName})`);
    for (const note of annotations?.notes || []) {
      lines.push(`        # Notiz: ${note}`);
    }

    if (evt.url && evt.url !== lastUrl) {
      lines.push(`        wait.until(EC.url_contains("${escapeDoubleQuote(evt.url)}"))`);
      lastUrl = evt.url;
    }

    const locatorTuple = getSeleniumLocatorTuple(meta);

    if (evt.eventType === "click") {
      lines.push(`        el = wait.until(EC.element_to_be_clickable(${locatorTuple}))`);
      lines.push(`        el.click()`);
    } else if (evt.eventType === "change" || evt.eventType === "input") {
      lines.push(`        el = wait.until(EC.visibility_of_element_located(${locatorTuple}))`);
      if (meta.tagName === "select") {
        const selectVal = (evt.value || "").split(" (")[0];
        lines.push(`        Select(el).select_by_value("${escapeDoubleQuote(selectVal)}")`);
      } else if (meta.inputType === "checkbox" || meta.inputType === "radio") {
        lines.push(`        if not el.is_selected():`);
        lines.push(`            el.click()`);
      } else if (evt.value === "***MASKED***") {
        lines.push(`        el.clear()`);
        lines.push(
          `        el.send_keys(os.environ.get("TEST_PASSWORD", "CHANGE_ME"))  # Passwort maskiert`
        );
      } else {
        lines.push(`        el.clear()`);
        lines.push(`        el.send_keys("${escapeDoubleQuote(evt.value ?? "")}")`);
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
