export function formatMs(ms) {
  const safe = Math.max(0, Math.round(ms || 0));
  const totalSec = Math.floor(safe / 1000);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  const remMs = String(safe % 1000).padStart(3, "0");
  return `${mins}:${secs}.${remMs}`;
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

function isUsernameFieldMeta(meta = {}) {
  if (meta.inputType === "password") return false;
  if (meta.inputType === "email") return true;
  const hay = [meta.id, meta.name, meta.dataTestId, meta.ariaLabel, meta.placeholder]
    .filter(Boolean)
    .join(" ");
  return /(user|username|benutzer|login|e-?mail|account)/i.test(hay);
}

export function generateTestCode(session, customTestName = "", options = {}) {
  const slug = sanitizeIdentifier(customTestName || session.sessionId || "walkthrough");
  const events = session.events || [];
  const startUrl = session.startUrl || events[0]?.url || "https://example.com";
  const parameterizeUsername = Boolean(options?.parameterizeUsername);

  const lines = [
    `import { test, expect } from '@playwright/test';`,
    ``,
    `test('${escapeSingleQuote(customTestName || `Walkthrough ${session.sessionId || "recording"}`)}', async ({ page }) => {`,
    `  await page.goto('${escapeSingleQuote(startUrl)}');`,
  ];

  let lastUrl = startUrl;

  for (const evt of events) {
    const meta = evt.elementMeta || {};
    lines.push(``);
    lines.push(
      `  // [${formatMs(evt.timestampMs)}] ${String(evt.eventType || "event").toUpperCase()} (${meta.tagName || "element"})`
    );
    if (evt.spokenNote?.trim()) {
      lines.push(`  // Notiz: ${evt.spokenNote.trim()}`);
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
        lines.push(
          effectiveVal !== "unchecked" ? `  await ${locator}.check();` : `  await ${locator}.uncheck();`
        );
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

    if (evt.expectedAssertion?.trim()) {
      lines.push(
        `  await expect(page.getByText('${escapeSingleQuote(evt.expectedAssertion.trim())}')).toBeVisible();`
      );
    }
  }

  lines.push(`});`);
  return {
    framework: "playwright-ts",
    filename: `test_${slug}.spec.ts`,
    code: lines.join("\n"),
  };
}

export function generateBugReportMarkdown(session, replayState = null) {
  const events = session?.events || [];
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
    if (evt.spokenNote?.trim()) {
      lines.push(`   - Notiz: ${evt.spokenNote.trim()}`);
    }
    if (evt.expectedAssertion?.trim()) {
      lines.push(`   - Erwartet: "${evt.expectedAssertion.trim()}"`);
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
