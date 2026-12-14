import type { SessionBundle } from "../src/shared/types.ts";
import { parseManualTranscript } from "../src/shared/generator.ts";

function makeMockScreenshotSvg(title: string, subtitle: string, highlightLabel: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
    <rect width="960" height="540" fill="#F8FAFC"/>
    <rect x="0" y="0" width="960" height="44" fill="#FFFFFF"/>
    <line x1="0" y1="44" x2="960" y2="44" stroke="#E2E8F0"/>
    <rect x="24" y="13" width="120" height="18" rx="4" fill="#4F46E5" opacity="0.14"/>
    <text x="34" y="26" font-family="sans-serif" font-size="11" font-weight="600" fill="#4338CA">ShopPortal Demo</text>
    <rect x="170" y="10" width="420" height="24" rx="6" fill="#F1F5F9"/>
    <text x="184" y="26" font-family="monospace" font-size="11" fill="#64748B">https://shop.example.internal/login</text>
    <rect x="260" y="96" width="440" height="360" rx="12" fill="#FFFFFF" stroke="#CBD5E1"/>
    <text x="296" y="144" font-family="sans-serif" font-size="22" font-weight="700" fill="#0F172A">${title}</text>
    <text x="296" y="170" font-family="sans-serif" font-size="13" fill="#64748B">${subtitle}</text>
    <rect x="296" y="204" width="368" height="42" rx="8" fill="#F8FAFC" stroke="#CBD5E1"/>
    <rect x="296" y="264" width="368" height="42" rx="8" fill="#F8FAFC" stroke="#CBD5E1"/>
    <rect x="296" y="334" width="368" height="44" rx="8" fill="#4F46E5"/>
    <text x="480" y="361" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="600" fill="#FFFFFF">${highlightLabel}</text>
    <rect x="288" y="326" width="384" height="60" rx="10" fill="none" stroke="#4F46E5" stroke-width="2" stroke-dasharray="6 4"/>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function createSampleSession(): SessionBundle {
  const sampleTranscript = [
    "[00:01] Ich öffne die Anmeldeseite und gebe meine geschäftliche E-Mail-Adresse ein.",
    "[00:06] Jetzt trage ich mein Passwort in das geschützte Passwortfeld ein.",
    "[00:10] Ich wähle die Abteilung Einkauf im Dropdown-Menü aus.",
    "[00:14] Jetzt klicke ich auf Anmelden. Danach muss oben 'Willkommen im Einkaufsportal' stehen.",
  ].join("\n");

  const events: SessionBundle["events"] = [
    {
      eventId: "evt_demo_1",
      timestampMs: 1400,
      eventType: "change",
      url: "https://shop.example.internal/login",
      value: "anna.meyer@firma.example",
      elementMeta: {
        tagName: "input",
        id: "email",
        name: "email",
        dataTestId: "login-email-input",
        ariaLabel: "E-Mail-Adresse",
        placeholder: "name@firma.de",
        inputType: "email",
        innerText: "",
        cssSelector: '[data-testid="login-email-input"]',
        outerHTML:
          '<input id="email" name="email" type="email" data-testid="login-email-input" aria-label="E-Mail-Adresse" />',
      },
      screenshotDataUrl: makeMockScreenshotSvg(
        "Portal-Anmeldung",
        "Schritt 1: E-Mail-Feld ausgefüllt (anna.meyer@firma.example)",
        "Anmelden"
      ),
    },
    {
      eventId: "evt_demo_2",
      timestampMs: 6200,
      eventType: "change",
      url: "https://shop.example.internal/login",
      value: "***MASKED***",
      elementMeta: {
        tagName: "input",
        id: "password",
        name: "password",
        dataTestId: "login-password-input",
        ariaLabel: "Passwort",
        inputType: "password",
        innerText: "",
        cssSelector: '[data-testid="login-password-input"]',
        outerHTML:
          '<input id="password" name="password" type="password" data-testid="login-password-input" value="***MASKED***" />',
      },
      screenshotDataUrl: makeMockScreenshotSvg(
        "Portal-Anmeldung",
        "Schritt 2: Passwort eingegeben (Wert automatisch maskiert)",
        "Anmelden"
      ),
    },
    {
      eventId: "evt_demo_3",
      timestampMs: 10100,
      eventType: "change",
      url: "https://shop.example.internal/login",
      value: "procurement (Einkauf)",
      elementMeta: {
        tagName: "select",
        id: "department",
        name: "department",
        dataTestId: "department-select",
        ariaLabel: "Abteilung",
        innerText: "Einkauf",
        cssSelector: '[data-testid="department-select"]',
        outerHTML:
          '<select id="department" name="department" data-testid="department-select" aria-label="Abteilung"><option value="procurement">Einkauf</option></select>',
      },
      screenshotDataUrl: makeMockScreenshotSvg(
        "Abteilung wählen",
        "Schritt 3: Dropdown auf 'Einkauf' gesetzt",
        "Anmelden"
      ),
    },
    {
      eventId: "evt_demo_4",
      timestampMs: 14300,
      eventType: "click",
      url: "https://shop.example.internal/login",
      value: null,
      elementMeta: {
        tagName: "button",
        id: "submit-login",
        name: null,
        dataTestId: "login-submit-btn",
        ariaLabel: null,
        role: "button",
        innerText: "Anmelden",
        cssSelector: '[data-testid="login-submit-btn"]',
        outerHTML:
          '<button id="submit-login" type="submit" data-testid="login-submit-btn">Anmelden</button>',
      },
      screenshotDataUrl: makeMockScreenshotSvg(
        "Willkommen im Einkaufsportal",
        "Schritt 4: Klick auf Anmelden — erwartetes Ergebnis sichtbar",
        "Bestellungen öffnen"
      ),
      expectedAssertion: "Willkommen im Einkaufsportal",
    },
  ];

  const transcriptSegments = parseManualTranscript(sampleTranscript, events, 17000);

  return {
    sessionId: "demo_portal_login",
    recordedAt: new Date(Date.now() - 3600_000).toISOString(),
    startUrl: "https://shop.example.internal/login",
    durationMs: 17000,
    audioMimeType: "audio/webm",
    audioBase64: "",
    events,
    manualTranscriptRaw: sampleTranscript,
    transcriptSegments,
    isDemo: true,
  };
}
