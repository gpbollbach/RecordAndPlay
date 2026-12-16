import "dotenv/config";
import express from "express";
import fs from "fs";
import http from "http";
import path from "path";
import JSZip from "jszip";
import { createServer as createViteServer } from "vite";
import { generateTestCode, parseManualTranscript } from "./src/shared/generator.ts";
import { buildIpadRecorderInlineScript } from "./src/shared/ipadRecorderScript.ts";
import type { SessionBundle, SessionSummary, TestFramework } from "./src/shared/types.ts";
import { createSampleSession } from "./server/sampleSession.ts";

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = process.cwd();
const RECORDINGS_DIR = path.join(ROOT_DIR, "recordings");
const GENERATED_TESTS_DIR = path.join(ROOT_DIR, "generated_tests");
const EXTENSION_DIR = path.join(ROOT_DIR, "extension");

function ensureDirs(): void {
  fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
  fs.mkdirSync(GENERATED_TESTS_DIR, { recursive: true });
}

function sanitizeSessionId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  return cleaned || `rec_${Date.now()}`;
}

function getSessionDir(sessionId: string): string {
  return path.join(RECORDINGS_DIR, sanitizeSessionId(sessionId));
}

function writeSessionToDisk(bundle: SessionBundle): SessionBundle {
  ensureDirs();
  const safeId = sanitizeSessionId(bundle.sessionId);
  const dir = getSessionDir(safeId);
  fs.mkdirSync(dir, { recursive: true });

  const stored: SessionBundle = {
    ...bundle,
    sessionId: safeId,
  };

  if (bundle.audioBase64 && bundle.audioBase64.length > 0) {
    const cleanB64 = bundle.audioBase64.replace(/^data:audio\/[^;]+;base64,/, "");
    const audioPath = path.join(dir, "audio.webm");
    fs.writeFileSync(audioPath, Buffer.from(cleanB64, "base64"));
    stored.audioUrl = `/api/recordings/${encodeURIComponent(safeId)}/audio`;
    // Keep session.json compact once audio.webm is written separately
    delete stored.audioBase64;
  }

  fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify(stored, null, 2), "utf8");
  return stored;
}

function readSessionFromDisk(sessionId: string): SessionBundle | null {
  const dir = getSessionDir(sessionId);
  const jsonPath = path.join(dir, "session.json");
  if (!fs.existsSync(jsonPath)) return null;
  const raw = fs.readFileSync(jsonPath, "utf8");
  const parsed = JSON.parse(raw) as SessionBundle;
  const audioPath = path.join(dir, "audio.webm");
  if (fs.existsSync(audioPath)) {
    parsed.audioUrl = `/api/recordings/${encodeURIComponent(parsed.sessionId)}/audio`;
  }
  return parsed;
}

function listSessionsOnDisk(): SessionSummary[] {
  ensureDirs();
  const entries = fs.readdirSync(RECORDINGS_DIR, { withFileTypes: true });
  const summaries: SessionSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const jsonPath = path.join(RECORDINGS_DIR, entry.name, "session.json");
    if (!fs.existsSync(jsonPath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as SessionBundle;
      const hasAudioFile = fs.existsSync(path.join(RECORDINGS_DIR, entry.name, "audio.webm"));
      summaries.push({
        sessionId: parsed.sessionId || entry.name,
        recordedAt: parsed.recordedAt || new Date().toISOString(),
        startUrl: parsed.startUrl || parsed.events?.[0]?.url || "",
        durationMs: parsed.durationMs || 0,
        eventCount: parsed.events?.length || 0,
        hasAudio: Boolean(hasAudioFile || parsed.audioBase64),
        hasTranscript: Boolean(parsed.manualTranscriptRaw?.trim()),
        isDemo: Boolean(parsed.isDemo),
      });
    } catch {
      // Skip malformed directory
    }
  }

  summaries.sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
  return summaries;
}

function seedDemoSessionIfEmpty(): void {
  ensureDirs();
  const existing = listSessionsOnDisk();
  if (existing.length === 0) {
    const sample = createSampleSession();
    writeSessionToDisk(sample);
  }
}

async function startServer(): Promise<void> {
  seedDemoSessionIfEmpty();
  const app = express();

  // CORS for Chrome Extension (chrome-extension://*) and cross-origin clients
  app.use((req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: "60mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "voicetest-studio-express" });
  });

  app.get("/api/sessions", (_req, res) => {
    res.json({ sessions: listSessionsOnDisk() });
  });

  app.get("/api/sessions/:id", (req, res) => {
    const session = readSessionFromDisk(req.params.id);
    if (!session) {
      res.status(404).json({ error: "Session nicht gefunden." });
      return;
    }
    res.json({ session });
  });

  app.get("/api/recordings/:id/audio", (req, res) => {
    const audioPath = path.join(getSessionDir(req.params.id), "audio.webm");
    if (!fs.existsSync(audioPath)) {
      res.status(404).json({ error: "Keine Audiodatei für diese Session vorhanden." });
      return;
    }
    res.setHeader("Content-Type", "audio/webm");
    fs.createReadStream(audioPath).pipe(res);
  });

  const handleIngestSession = (req: express.Request, res: express.Response) => {
    const body = req.body as Partial<SessionBundle> | undefined;
    if (!body || !Array.isArray(body.events)) {
      res.status(400).json({ error: "Ungültiges Session-Format: 'events' Array fehlt." });
      return;
    }

    const sessionId = sanitizeSessionId(
      body.sessionId || `rec_${new Date().toISOString().replace(/[:.]/g, "-")}`
    );

    const incomingEvents = body.events;
    const rawTranscript = body.manualTranscriptRaw || "";
    const parsedSegments =
      body.transcriptSegments && body.transcriptSegments.length > 0
        ? body.transcriptSegments
        : parseManualTranscript(rawTranscript, incomingEvents, body.durationMs || 0);

    const bundle: SessionBundle = {
      sessionId,
      recordedAt: body.recordedAt || new Date().toISOString(),
      startUrl: body.startUrl || incomingEvents[0]?.url || "",
      durationMs: Number(body.durationMs || 0),
      audioMimeType: body.audioMimeType || "audio/webm",
      audioBase64: body.audioBase64 || "",
      events: incomingEvents,
      manualTranscriptRaw: rawTranscript,
      transcriptSegments: parsedSegments,
      isDemo: Boolean(body.isDemo),
    };

    const requestedFramework = (
      (req.query.framework as TestFramework) ||
      (process.env.TARGET_FRAMEWORK as TestFramework) ||
      "playwright-ts"
    );

    const generated = generateTestCode(bundle, requestedFramework);
    const savedTestPath = path.join(GENERATED_TESTS_DIR, generated.filename);
    fs.writeFileSync(savedTestPath, generated.code, "utf8");

    bundle.generatedTests = {
      [generated.framework]: {
        ...generated,
        savedPath: `./generated_tests/${generated.filename}`,
        generatedAt: new Date().toISOString(),
      },
    };

    const stored = writeSessionToDisk(bundle);

    res.status(201).json({
      ok: true,
      sessionId: stored.sessionId,
      savedDir: `./recordings/${stored.sessionId}`,
      savedTestPath: `./generated_tests/${generated.filename}`,
      code: generated.code,
      session: stored,
    });
  };

  app.post("/api/sessions", handleIngestSession);
  app.post("/api/generate-test", handleIngestSession);

  app.put("/api/sessions/:id/transcript", (req, res) => {
    const existing = readSessionFromDisk(req.params.id);
    if (!existing) {
      res.status(404).json({ error: "Session nicht gefunden." });
      return;
    }

    const { manualTranscriptRaw, events } = req.body as {
      manualTranscriptRaw?: string;
      events?: SessionBundle["events"];
    };

    const updatedEvents = Array.isArray(events) ? events : existing.events;
    const rawText =
      typeof manualTranscriptRaw === "string"
        ? manualTranscriptRaw
        : existing.manualTranscriptRaw || "";

    const updated: SessionBundle = {
      ...existing,
      events: updatedEvents,
      manualTranscriptRaw: rawText,
      transcriptSegments: parseManualTranscript(rawText, updatedEvents, existing.durationMs),
    };

    const stored = writeSessionToDisk(updated);
    res.json({ ok: true, session: stored });
  });

  app.post("/api/sessions/:id/generate", (req, res) => {
    const existing = readSessionFromDisk(req.params.id);
    if (!existing) {
      res.status(404).json({ error: "Session nicht gefunden." });
      return;
    }

    const { framework = "playwright-ts", testName } = req.body as {
      framework?: TestFramework;
      testName?: string;
    };

    const generated = generateTestCode(existing, framework, testName);
    const savedTestPath = path.join(GENERATED_TESTS_DIR, generated.filename);
    fs.writeFileSync(savedTestPath, generated.code, "utf8");

    const updated: SessionBundle = {
      ...existing,
      generatedTests: {
        ...(existing.generatedTests || {}),
        [framework]: {
          ...generated,
          savedPath: `./generated_tests/${generated.filename}`,
          generatedAt: new Date().toISOString(),
        },
      },
    };
    writeSessionToDisk(updated);

    res.json({
      ok: true,
      framework,
      filename: generated.filename,
      savedPath: `./generated_tests/${generated.filename}`,
      code: generated.code,
    });
  });

  app.delete("/api/sessions/:id", (req, res) => {
    const dir = getSessionDir(req.params.id);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    res.json({ ok: true });
  });

  app.get("/api/extension.zip", async (_req, res) => {
    if (!fs.existsSync(EXTENSION_DIR)) {
      res.status(404).json({ error: "Extension-Verzeichnis nicht gefunden." });
      return;
    }
    const zip = new JSZip();
    const files = fs.readdirSync(EXTENSION_DIR);
    for (const fileName of files) {
      const fullPath = path.join(EXTENSION_DIR, fileName);
      if (fs.statSync(fullPath).isFile()) {
        zip.file(fileName, fs.readFileSync(fullPath));
      }
    }
    const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", 'attachment; filename="recordandplay-extension.zip"');
    res.send(buffer);
  });

  app.get("/api/ipad-recorder.js", (_req, res) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.send(buildIpadRecorderInlineScript());
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== "production") {
    const hmrDisabled = process.env.DISABLE_HMR === "true";
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`VoiceTest Studio running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start VoiceTest Studio server:", err);
  process.exit(1);
});
