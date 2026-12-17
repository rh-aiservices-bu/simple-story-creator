// Simple Story Creator — Express server.
// Serves the tool UI, proxies LLM calls (key stays server-side), persists
// projects, and renders the exported single-file story.

import "./src/env.js"; // must run before modules that read process.env at import time
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  listProjects,
  getProject,
  saveProject,
  createProject,
  deleteProject,
  emptyProject,
} from "./src/store.js";
import * as llm from "./src/llm.js";
import { exportHtml, slugify } from "./src/exporter.js";
import { sanitizeSvg } from "./src/svg.js";
import { renderFrames, browserAvailable } from "./src/frames.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8080;

const app = express();
app.use(express.json({ limit: "8mb" }));

// Serve the tool's own UI.
app.use(express.static(path.join(here, "public")));
// Serve the shared player assets so the live preview === the export.
app.use("/shared", express.static(path.join(here, "templates")));

// Wrap async handlers so rejections become clean 500s.
const h = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => {
    console.error(err);
    res.status(err.statusCode || 500).json({ error: err.message || "Server error" });
  });

// ---- Health & config --------------------------------------------------------

app.get("/api/health", (req, res) => {
  res.json({ ok: true, llm: llm.hasCredentials() });
});

// ---- Projects ---------------------------------------------------------------

app.get("/api/projects", h(async (req, res) => {
  res.json(await listProjects());
}));

app.post("/api/projects", h(async (req, res) => {
  const name = (req.body && req.body.name) || "Untitled story";
  res.status(201).json(await createProject(name));
}));

app.get("/api/projects/:id", h(async (req, res) => {
  const p = await getProject(req.params.id);
  if (!p) return res.status(404).json({ error: "Project not found" });
  res.json(p);
}));

// Re-sanitize every SVG field (beat art + diagram) at the write boundary, so
// no untrusted/tampered SVG is ever stored, embedded in an export, or rendered.
function sanitizeProjectSvgs(project) {
  const sb = project && project.storyboard;
  if (!sb) return;
  if (Array.isArray(sb.beats)) {
    for (const b of sb.beats) {
      if (b && typeof b.svg === "string" && b.svg) b.svg = sanitizeSvg(b.svg);
    }
  }
  if (typeof sb.diagramSvg === "string" && sb.diagramSvg) {
    sb.diagramSvg = sanitizeSvg(sb.diagramSvg);
  }
}

app.put("/api/projects/:id", h(async (req, res) => {
  const incoming = req.body || {};
  incoming.id = req.params.id;
  // Preserve createdAt if the client dropped it.
  const existing = await getProject(req.params.id);
  if (existing && !incoming.createdAt) incoming.createdAt = existing.createdAt;
  sanitizeProjectSvgs(incoming);
  res.json(await saveProject(incoming));
}));

app.post("/api/projects/import", h(async (req, res) => {
  // Accept a project JSON and store it as a NEW project (fresh id).
  const incoming = req.body || {};
  const fresh = emptyProject(incoming.name || "Imported story");
  const merged = {
    ...fresh,
    ...incoming,
    id: fresh.id,
    createdAt: fresh.createdAt,
    updatedAt: fresh.updatedAt,
  };
  // Re-sanitize all SVG (beats + diagram) carried in from an untrusted file.
  sanitizeProjectSvgs(merged);
  res.status(201).json(await saveProject(merged));
}));

app.delete("/api/projects/:id", h(async (req, res) => {
  const ok = await deleteProject(req.params.id);
  res.json({ deleted: ok });
}));

// ---- LLM --------------------------------------------------------------------

// A valid custom provider supplied by the browser (endpoint + model; key optional
// for keyless gateways). Credentials are used for this request only, never stored.
function llmFromReq(req) {
  const l = req.body && req.body.llm;
  if (l && typeof l === "object" && l.endpoint && l.model) {
    return {
      endpoint: String(l.endpoint),
      apiKey: l.apiKey ? String(l.apiKey) : "",
      model: String(l.model),
    };
  }
  return null;
}

// A request is served if it carries a custom provider OR the server has a default.
function requireLlm(req, res) {
  if (llmFromReq(req) || llm.hasCredentials()) return true;
  res.status(503).json({
    error:
      "No model configured. Set a custom endpoint in the app (Model menu), or configure the server default (ANTHROPIC_VERTEX_PROJECT_ID + Google ADC).",
  });
  return false;
}

// List models for a custom OpenAI-compatible endpoint (for the Model picker).
app.post("/api/llm/models", h(async (req, res) => {
  const { endpoint, apiKey } = req.body || {};
  if (!endpoint) return res.status(400).json({ error: "An endpoint URL is required." });
  try {
    const models = await llm.listModels({ endpoint: String(endpoint), apiKey: apiKey ? String(apiKey) : "" });
    res.json({ models });
  } catch (err) {
    res.status(502).json({ error: `Could not list models: ${err.message || err}` });
  }
}));

app.post("/api/llm/analogies", h(async (req, res) => {
  if (!requireLlm(req, res)) return;
  const { subject, count } = req.body || {};
  res.json({ candidates: await llm.generateAnalogies(subject || {}, count, llmFromReq(req)) });
}));

app.post("/api/llm/refine-analogy", h(async (req, res) => {
  if (!requireLlm(req, res)) return;
  const { subject, candidate, instruction } = req.body || {};
  res.json({
    candidate: await llm.refineAnalogy(subject || {}, candidate || {}, instruction || "", llmFromReq(req)),
  });
}));

app.post("/api/llm/analyze-analogy", h(async (req, res) => {
  if (!requireLlm(req, res)) return;
  const { subject, candidate } = req.body || {};
  res.json(await llm.analyzeAnalogy(subject || {}, candidate || {}, llmFromReq(req)));
}));

app.post("/api/llm/suggest-format", h(async (req, res) => {
  if (!requireLlm(req, res)) return;
  const { subject, chosen } = req.body || {};
  res.json(await llm.suggestFormat(subject || {}, chosen || {}, llmFromReq(req)));
}));

app.post("/api/llm/diagram", h(async (req, res) => {
  if (!requireLlm(req, res)) return;
  const { subject, chosen } = req.body || {};
  res.json(await llm.generateDiagram(subject || {}, chosen || {}, llmFromReq(req)));
}));

app.post("/api/llm/storyboard", h(async (req, res) => {
  if (!requireLlm(req, res)) return;
  const { subject, chosen, format } = req.body || {};
  res.json({ storyboard: await llm.generateStoryboard(subject || {}, chosen || {}, format || "story", llmFromReq(req)) });
}));

app.post("/api/llm/revise-copy", h(async (req, res) => {
  if (!requireLlm(req, res)) return;
  const { subject, chosen, beat, instruction } = req.body || {};
  res.json({
    beat: await llm.reviseBeatCopy(subject || {}, chosen || {}, beat || {}, instruction || "", llmFromReq(req)),
  });
}));

app.post("/api/llm/fact-check", h(async (req, res) => {
  if (!requireLlm(req, res)) return;
  const { subject, chosen, beat, chapter } = req.body || {};
  res.json(await llm.factCheckBeat(subject || {}, chosen || {}, beat || {}, chapter || {}, llmFromReq(req)));
}));

app.post("/api/llm/simplicity-check", h(async (req, res) => {
  if (!requireLlm(req, res)) return;
  const { subject, beat } = req.body || {};
  res.json(await llm.simplicityCheckBeat(subject || {}, beat || {}, llmFromReq(req)));
}));

app.post("/api/llm/beat-art", h(async (req, res) => {
  if (!requireLlm(req, res)) return;
  const { subject, chosen, beat, palette, cast } = req.body || {};
  res.json({
    svg: await llm.generateBeatArt(subject || {}, chosen || {}, beat || {}, palette, cast, llmFromReq(req)),
  });
}));

// Capabilities the client combines with its own provider state:
//   browser:   the server can render animation frames (needs a headless browser)
//   serverLlm: the server has a default (Vertex) model configured
app.get("/api/llm/animation-capabilities", h(async (req, res) => {
  res.json({ browser: await browserAvailable(), serverLlm: llm.hasCredentials() });
}));

// Refine a scene's animation. If a browser is available, render frames and do a
// vision-based pass; otherwise, if feedback text is given, refine from source.
// `feedback` is optional author direction; without it this is an auto-critique.
app.post("/api/llm/refine-art", h(async (req, res) => {
  if (!requireLlm(req, res)) return;
  const provider = llmFromReq(req);
  const { subject, chosen, beat, feedback, cast } = req.body || {};
  const svg = beat && beat.svg;
  if (!svg) return res.status(400).json({ error: "This scene has no art to refine yet." });

  if (await browserAvailable()) {
    const frames = await renderFrames(svg);
    const out = await llm.refineArtFromFrames(subject || {}, chosen || {}, beat, frames, feedback, cast, provider);
    return res.json(out);
  }
  if (feedback && feedback.trim()) {
    const out = await llm.refineArtFromText(subject || {}, chosen || {}, beat, feedback, cast, provider);
    return res.json(out);
  }
  res
    .status(501)
    .json({
      error:
        "Automatic visual check needs a headless browser (set CHROME_PATH). You can still type feedback to re-render.",
    });
}));

// ---- Export -----------------------------------------------------------------

app.post("/api/projects/:id/export", h(async (req, res) => {
  const project = await getProject(req.params.id);
  if (!project) return res.status(404).json({ error: "Project not found" });
  const html = await exportHtml(project);
  // Mark built and remember when; harmless if it fails.
  project.phase = "built";
  await saveProject(project).catch(() => {});
  if (req.query.download) {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${slugify(project.storyboard?.title || project.name)}.html"`,
    );
    return res.send(html);
  }
  res.json({ html });
}));

app.listen(PORT, () => {
  console.log(`Simple Story Creator listening on http://localhost:${PORT}`);
  if (!llm.hasCredentials()) {
    console.warn(
      "WARNING: ANTHROPIC_VERTEX_PROJECT_ID is not set — LLM features will return 503 until Vertex is configured.",
    );
  }
});
