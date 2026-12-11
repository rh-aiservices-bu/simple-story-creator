// LLM wrapper for the story-creation tasks, using Claude on Google Cloud
// Vertex AI via the Anthropic Vertex SDK. This is the same model family this
// environment uses (Claude Opus 4.8 on Vertex).
//
// Auth is Google Application Default Credentials (ADC) — no static API key.
//   - Local:      `gcloud auth application-default login`
//   - OpenShift:  a GCP service account (Workload Identity or a mounted SA key
//                 via GOOGLE_APPLICATION_CREDENTIALS). See README.
//
// Env:
//   ANTHROPIC_VERTEX_PROJECT_ID  required — GCP project id
//   CLOUD_ML_REGION              Vertex region (default "global")
//   ANTHROPIC_VERTEX_MODEL       model id (default from ANTHROPIC_DEFAULT_OPUS_MODEL
//                                or "claude-opus-4-8")
//   VERTEX_MAX_TOKENS            output-token cap per call (default 16000)

import { AnthropicVertex } from "@anthropic-ai/vertex-sdk";
import {
  analogiesPrompt,
  refineAnalogyPrompt,
  storyboardPrompt,
  reviseCopyPrompt,
  beatArtPrompt,
  SYSTEM_SVG_REVIEWER,
  validateArtInstruction,
  refineArtTextPrompt,
  factCheckPrompt,
} from "./prompts.js";
import { sanitizeSvg } from "./svg.js";

const PROJECT_ID = process.env.ANTHROPIC_VERTEX_PROJECT_ID;
const REGION = process.env.CLOUD_ML_REGION || "global";
const MODEL =
  process.env.ANTHROPIC_VERTEX_MODEL ||
  process.env.ANTHROPIC_DEFAULT_OPUS_MODEL ||
  "claude-opus-4-8";
const DEFAULT_MAX_TOKENS = Number(process.env.VERTEX_MAX_TOKENS) || 16000;

let _client = null;
function client() {
  // Lazily construct so the server can boot (and serve the UI) even if Vertex
  // isn't configured yet. The SDK resolves ADC automatically.
  if (!_client) {
    _client = new AnthropicVertex({ projectId: PROJECT_ID, region: REGION });
  }
  return _client;
}

export function hasCredentials() {
  // We can't synchronously verify ADC, but a project id is the required config.
  // Missing ADC surfaces as a clear error on the first call.
  return Boolean(PROJECT_ID);
}

async function completeText({ system, user, maxTokens = DEFAULT_MAX_TOKENS }) {
  let response;
  try {
    // Stream and collect the final message. Streaming is required for large
    // max_tokens (the SDK rejects non-streaming requests that could exceed the
    // 10-minute timeout), and it's harmless for small ones.
    const stream = client().messages.stream({
      model: MODEL,
      max_tokens: maxTokens,
      thinking: { type: "adaptive" },
      system,
      messages: [{ role: "user", content: user }],
    });
    response = await stream.finalMessage();
  } catch (err) {
    // Make ADC / permission failures legible instead of a raw stack.
    const msg = `${err?.message || err}`;
    if (/credential|ADC|authenticat|permission|PERMISSION_DENIED|could not load the default/i.test(msg)) {
      throw new Error(
        "Vertex auth failed — ensure Google ADC is set up (gcloud auth application-default login) and the service account can call Vertex. Details: " +
          msg,
      );
    }
    throw err;
  }

  if (response.stop_reason === "refusal") {
    const cat = response.stop_details?.category || "unspecified";
    throw new Error(`The model declined this request (category: ${cat}).`);
  }

  let text = "";
  for (const block of response.content) {
    if (block.type === "text") text += block.text;
  }
  text = text.trim();
  if (!text) throw new Error("The model returned an empty response.");
  return text;
}

// Like completeText, but the user turn carries mixed content (images + text).
async function completeVision({ system, content, maxTokens = DEFAULT_MAX_TOKENS }) {
  let response;
  try {
    const stream = client().messages.stream({
      model: MODEL,
      max_tokens: maxTokens,
      thinking: { type: "adaptive" },
      system,
      messages: [{ role: "user", content }],
    });
    response = await stream.finalMessage();
  } catch (err) {
    const msg = `${err?.message || err}`;
    if (/credential|ADC|authenticat|permission|PERMISSION_DENIED|could not load the default/i.test(msg)) {
      throw new Error("Vertex auth failed — ensure Google ADC is set up. Details: " + msg);
    }
    throw err;
  }
  if (response.stop_reason === "refusal") {
    throw new Error("The model declined this request.");
  }
  let text = "";
  for (const block of response.content) if (block.type === "text") text += block.text;
  text = text.trim();
  if (!text) throw new Error("The model returned an empty response.");
  return text;
}

// Extract the first JSON value (object or array) from a text blob, tolerating
// stray prose or accidental code fences.
function extractJson(text) {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();

  try {
    return JSON.parse(t);
  } catch {
    /* fall through to bracket scan */
  }

  const start = t.search(/[[{]/);
  if (start === -1) throw new Error("No JSON found in model response.");
  const open = t[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < t.length; i++) {
    const ch = t[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return JSON.parse(t.slice(start, i + 1));
    }
  }
  throw new Error("Could not parse JSON from model response.");
}

async function completeJson(prompt, maxTokens) {
  const text = await completeText({ ...prompt, maxTokens });
  return extractJson(text);
}

// ---- Public API -------------------------------------------------------------

export async function generateAnalogies(subject, count = 4) {
  const data = await completeJson(analogiesPrompt(subject, count));
  const candidates = Array.isArray(data) ? data : data.candidates || [];
  return candidates.map((c, i) => ({
    id: `cand-${Date.now()}-${i}`,
    title: c.title || `Analogy ${i + 1}`,
    pitch: c.pitch || "",
    mapping: Array.isArray(c.mapping) ? c.mapping : [],
    breaksDown: c.breaksDown || "",
  }));
}

export async function refineAnalogy(subject, candidate, instruction) {
  const c = await completeJson(
    refineAnalogyPrompt(subject, candidate, instruction),
  );
  return {
    id: candidate.id || `cand-${Date.now()}`,
    title: c.title || candidate.title,
    pitch: c.pitch || candidate.pitch,
    mapping: Array.isArray(c.mapping) ? c.mapping : candidate.mapping || [],
    breaksDown: c.breaksDown || candidate.breaksDown || "",
  };
}

export async function generateStoryboard(subject, chosen) {
  const data = await completeJson(storyboardPrompt(subject, chosen), 32000);
  const chapters = (data.chapters || []).map((ch, i) => ({
    id: ch.id || `ch-${i}`,
    label: ch.label || `Chapter ${i + 1}`,
    question: ch.question || "",
    technicalTitle: ch.technicalTitle || "",
    technicalNote: ch.technicalNote || "",
    sources: Array.isArray(ch.sources) ? ch.sources : [],
  }));
  const chapterIds = new Set(chapters.map((c) => c.id));
  const fallbackChapter = chapters[0]?.id || "";
  const beats = (data.beats || []).map((b, i) => ({
    id: b.id || `beat-${i}`,
    chapterId: chapterIds.has(b.chapterId) ? b.chapterId : fallbackChapter,
    title: b.title || `Scene ${i + 1}`,
    captionOne: b.captionOne || "",
    captionTwo: b.captionTwo || "",
    takeaway: b.takeaway || "",
    artNote: b.artNote || "",
    svg: "",
  }));
  const glossary = (data.glossary || [])
    .filter((g) => g && g.term)
    .map((g) => ({ term: g.term, def: g.def || "" }));
  const cast = (data.cast || [])
    .filter((c) => c && c.name)
    .map((c) => ({ name: c.name, role: c.role || "", visual: c.visual || "" }));
  return {
    title: data.title || "",
    subtitle: data.subtitle || "",
    cast,
    chapters,
    beats,
    glossary,
  };
}

export async function factCheckBeat(subject, chosen, beat, chapter) {
  const data = await completeJson(factCheckPrompt(subject, chosen, beat, chapter));
  const verdict = ["ok", "minor", "wrong"].includes(data.verdict) ? data.verdict : "minor";
  let fix = null;
  if (data.fix && typeof data.fix === "object") {
    fix = {};
    for (const k of ["captionOne", "captionTwo", "takeaway"]) {
      if (typeof data.fix[k] === "string" && data.fix[k].trim()) fix[k] = data.fix[k];
    }
    if (!Object.keys(fix).length) fix = null;
  }
  return { verdict, note: data.note || "", fix };
}

export async function reviseBeatCopy(subject, chosen, beat, instruction) {
  const c = await completeJson(
    reviseCopyPrompt(subject, chosen, beat, instruction),
  );
  return {
    title: c.title ?? beat.title,
    captionOne: c.captionOne ?? beat.captionOne,
    captionTwo: c.captionTwo ?? beat.captionTwo,
    takeaway: c.takeaway ?? beat.takeaway,
    artNote: c.artNote ?? beat.artNote,
  };
}

export async function generateBeatArt(subject, chosen, beat, palette, cast) {
  const text = await completeText({
    ...beatArtPrompt(subject, chosen, beat, palette, cast),
    maxTokens: 16000,
  });
  const svg = sanitizeSvg(text);
  if (!svg) throw new Error("The model did not return usable SVG.");
  return svg;
}

function parseCritiqueAndSvg(text) {
  const critMatch = text.match(/<critique>([\s\S]*?)<\/critique>/i);
  const critique = critMatch ? critMatch[1].trim() : "";
  const svg = sanitizeSvg(text);
  if (!svg) throw new Error("The reviewer did not return usable SVG.");
  return { critique, svg };
}

// Vision path: show rendered animation frames to the model, optionally with the
// author's feedback, and get a critique + improved SVG.
// `frames` is [{ t, media_type, data(base64) }] from src/frames.js.
export async function refineArtFromFrames(subject, chosen, beat, frames, feedback, cast) {
  const times = frames.map((f) => f.t);
  const content = [
    ...frames.map((f) => ({
      type: "image",
      source: { type: "base64", media_type: f.media_type, data: f.data },
    })),
    {
      type: "text",
      text: validateArtInstruction(subject, chosen, beat, beat.svg || "", times, feedback, cast),
    },
  ];
  const text = await completeVision({
    system: SYSTEM_SVG_REVIEWER,
    content,
    maxTokens: 16000,
  });
  return parseCritiqueAndSvg(text);
}

// Text-only path (no browser): apply the author's feedback to the SVG source.
export async function refineArtFromText(subject, chosen, beat, feedback, cast) {
  const text = await completeText({
    ...refineArtTextPrompt(subject, chosen, beat, beat.svg || "", feedback, cast),
    maxTokens: 16000,
  });
  return parseCritiqueAndSvg(text);
}
