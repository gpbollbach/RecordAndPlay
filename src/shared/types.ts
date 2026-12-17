export type TestFramework = "playwright-ts" | "playwright-py" | "selenium-py";

export interface ElementMeta {
  tagName: string;
  id: string | null;
  name: string | null;
  dataTestId: string | null;
  ariaLabel: string | null;
  placeholder?: string | null;
  role?: string | null;
  inputType?: string | null;
  innerText: string;
  cssSelector: string;
  outerHTML: string;
}

export interface ScreenshotAnnotation {
  id: string;
  target: "pre" | "post";
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  color: string;
  label?: string;
}

export interface JsErrorMeta {
  kind: "runtime-error" | "unhandled-rejection" | "console-error";
  message: string;
  source?: string | null;
  lineno?: number | null;
  colno?: number | null;
  stack?: string | null;
}

export interface DomSnapshot {
  capturedAt: string;
  title?: string;
  url: string;
  nodeCount?: number;
  truncated?: boolean;
  html: string;
}

export interface RecordedEvent {
  eventId: string;
  timestampMs: number;
  eventType: "click" | "change" | "input" | "submit" | "js-error";
  url: string;
  value: string | null;
  elementMeta: ElementMeta;
  errorMeta?: JsErrorMeta;
  domSnapshot?: DomSnapshot | null;
  screenshotDataUrl?: string | null;
  postScreenshotDataUrl?: string | null;
  annotations?: ScreenshotAnnotation[];
  redactedShots?: ("pre" | "post")[];
  spokenNote?: string;
  expectedAssertion?: string;
}

export interface TranscriptSegment {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  matchedEventId?: string | null;
  detectedAssertion?: string | null;
}

export interface GeneratedTestArtifact {
  framework: TestFramework;
  filename: string;
  savedPath?: string;
  code: string;
  generatedAt: string;
}

export interface SessionBundle {
  sessionId: string;
  recordedAt: string;
  startUrl: string;
  durationMs: number;
  audioMimeType?: string;
  audioBase64?: string;
  audioUrl?: string;
  captureSource?: "manual" | "watch-auto" | "watch-buffer";
  matchedRule?: string | null;
  events: RecordedEvent[];
  manualTranscriptRaw?: string;
  transcriptSegments?: TranscriptSegment[];
  generatedTests?: Partial<Record<TestFramework, GeneratedTestArtifact>>;
  isDemo?: boolean;
}

export interface SessionSummary {
  sessionId: string;
  recordedAt: string;
  startUrl: string;
  durationMs: number;
  eventCount: number;
  hasAudio: boolean;
  hasTranscript: boolean;
  isDemo?: boolean;
}
