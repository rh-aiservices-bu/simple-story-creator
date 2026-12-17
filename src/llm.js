// LLM wrapper with two backends:
//   - DEFAULT: Claude on Google Cloud Vertex AI (server-side ADC, no API key).
//   - CUSTOM:  any OpenAI-compatible endpoint, supplied PER REQUEST by the user
//              (endpoint + key + model). Credentials live in the user's browser,
//              are sent with each request, used once, and never persisted here.
//
// A request carries a custom provider as `llm = { endpoint, apiKey, model }`.
// When absent, the default Vertex backend is used.

import { AnthropicVertex } from "@anthropic-ai/vertex-sdk";
import OpenAI from "openai";
import {
  analogiesPrompt,
  refineAnalogyPrompt,
  analyzeAnalogyPrompt,
  suggestFormatPrompt,
  diagramPrompt,
  storyboardPrompt,
  reviseCopyPrompt,
  beatArtPrompt,
  SYSTEM_SVG_REVIEWER,
  validateArtInstruction,
  refineArtTextPrompt,
  factCheckPrompt,
  simplicityCheckPrompt,
} from "./prompts.js";
import { sanitizeSvg } from "./svg.js";

const PROJECT_ID = process.env.ANTHROPIC_VERTEX_PROJECT_ID;
const REGION = process.env.CLOUD_ML_REGION || "global";
const VERTEX_MODEL =
  process.env.ANTHROPIC_VERTEX_MODEL ||
  process.env.ANTHROPIC_DEFAULT_OPUS_MODEL ||
  "claude-opus-4-8";
const DEFAULT_MAX_TOKENS = Number(process.env.VERTEX_MAX_TOKENS) || 16000;

let _vertex = null;
function vertex() {
  if (!_vertex) _vertex = new AnthropicVertex({ projectId: PROJECT_ID, region: REGION });
  return _vertex;
}

// The server has a usable DEFAULT backend when a Vertex project is configured.
export function hasCredentials() {
  return Boolean(PROJECT_ID);
}

function openaiClient(llm) {
  return new OpenAI({
    apiKey: llm.apiKey || "not-needed",
    baseURL: llm.endpoint,
    // Custom gateways can be slow; give them room.
    timeout: 120000,
    maxRetries: 1,
  });
}

// List the models a custom OpenAI-compatible endpoint offers (ids only).
export async function listModels(llm) {
  if (!llm || !llm.endpoint) throw new Error("An endpoint is required to list models.");
  const client = openaiClient(llm);
  const res = await client.models.list();
  const data = res?.data || res?.body?.data || [];
  const ids = data.map((m) => m.id).filter(Boolean);
  ids.sort((a, b) => a.localeCompare(b));
  return ids;
}

// ---- Core completion (provider-aware) --------------------------------------

async function complete({ system, user, content, maxTokens = DEFAULT_MAX_TOKENS, llm }) {
  if (llm && llm.endpoint && llm.model) {
    return completeOpenAI({ system, user, content, maxTokens, llm });
  }
  return completeVertex({ system, user, content, maxTokens });
}

async function completeVertex({ system, user, content, maxTokens }) {
  if (!PROJECT_ID) {
    throw new Error("No default model configured (set ANTHROPIC_VERTEX_PROJECT_ID) and no custom endpoint supplied.");
  }
  const userContent = content != null ? content : user;
  let response;
  try {
    const stream = vertex().messages.stream({
      model: VERTEX_MODEL,
      max_tokens: maxTokens,
      thinking: { type: "adaptive" },
      system,
      messages: [{ role: "user", content: userContent }],
    });
    response = await stream.finalMessage();
  } catch (err) {
    const msg = `${err?.message || err}`;
    if (/credential|ADC|authenticat|permission|PERMISSION_DENIED|could not load the default/i.test(msg)) {
      throw new Error(
        "Vertex auth failed — ensure Google ADC is set up (gcloud auth application-default login) and the service account can call Vertex. Details: " + msg,
      );
    }
    throw err;
  }
  if (response.stop_reason === "refusal") {
    const cat = response.stop_details?.category || "unspecified";
    throw new Error(`The model declined this request (category: ${cat}).`);
  }
  let text = "";
  for (const block of response.content) if (block.type === "text") text += block.text;
  text = text.trim();
  if (!text) throw new Error("The model returned an empty response.");
  return text;
}

async function completeOpenAI({ system, user, content, maxTokens, llm }) {
  const client = openaiClient(llm);
  let userMsg;
  if (Array.isArray(content)) {
    // Convert Anthropic-style vision blocks to OpenAI chat content parts.
    userMsg = content.map((block) => {
      if (block.type === "text") return { type: "text", text: block.text };
      if (block.type === "image" && block.source?.type === "base64") {
        return {
          type: "image_url",
          image_url: { url: `data:${block.source.media_type};base64,${block.source.data}` },
        };
      }
      return { type: "text", text: "" };
    });
  } else {
    userMsg = content != null ? content : user;
  }
  let response;
  try {
    response = await client.chat.completions.create({
      model: llm.model,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userMsg },
      ],
    });
  } catch (err) {
    throw new Error(`Custom model request failed: ${err?.message || err}`);
  }
  const choice = response.choices?.[0];
  if (!choice) throw new Error("The custom model returned no choices.");
  if (choice.message?.refusal) {
    throw new Error(`The model declined this request: ${choice.message.refusal}`);
  }
  if (choice.finish_reason === "content_filter") {
    throw new Error("The request was blocked by the provider's content filter.");
  }
  const text = (choice.message?.content || "").trim();
  if (!text) throw new Error("The custom model returned an empty response.");
  return text;
}

// ---- JSON / vision helpers --------------------------------------------------

function extractJson(text) {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch {
    /* fall through */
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

async function completeJson(prompt, { maxTokens, llm } = {}) {
  const text = await complete({ ...prompt, maxTokens, llm });
  return extractJson(text);
}

function parseCritiqueAndSvg(text) {
  const critMatch = text.match(/<critique>([\s\S]*?)<\/critique>/i);
  const critique = critMatch ? critMatch[1].trim() : "";
  const svg = sanitizeSvg(text);
  if (!svg) throw new Error("The reviewer did not return usable SVG.");
  return { critique, svg };
}

// ---- Public API (each accepts an optional `llm` provider override) ----------

export async function generateAnalogies(subject, count = 4, llm) {
  const data = await completeJson(analogiesPrompt(subject, count), { llm });
  const candidates = Array.isArray(data) ? data : data.candidates || [];
  return candidates.map((c, i) => ({
    id: `cand-${Date.now()}-${i}`,
    title: c.title || `Analogy ${i + 1}`,
    pitch: c.pitch || "",
    mapping: Array.isArray(c.mapping) ? c.mapping : [],
    breaksDown: c.breaksDown || "",
  }));
}

export async function refineAnalogy(subject, candidate, instruction, llm) {
  const c = await completeJson(refineAnalogyPrompt(subject, candidate, instruction), { llm });
  return {
    id: candidate.id || `cand-${Date.now()}`,
    title: c.title || candidate.title,
    pitch: c.pitch || candidate.pitch,
    mapping: Array.isArray(c.mapping) ? c.mapping : candidate.mapping || [],
    breaksDown: c.breaksDown || candidate.breaksDown || "",
  };
}

export async function analyzeAnalogy(subject, candidate, llm) {
  const data = await completeJson(analyzeAnalogyPrompt(subject, candidate), { llm });
  return {
    mapping: Array.isArray(data.mapping) ? data.mapping : [],
    notes: data.notes || "",
  };
}

export async function suggestFormat(subject, chosen, llm) {
  const data = await completeJson(suggestFormatPrompt(subject, chosen), { llm });
  const format = ["story", "quick", "diagram"].includes(data.format) ? data.format : "story";
  return { format, reason: data.reason || "" };
}

export async function generateStoryboard(subject, chosen, format, llm) {
  const data = await completeJson(storyboardPrompt(subject, chosen, format), { maxTokens: 32000, llm });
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
  return { title: data.title || "", subtitle: data.subtitle || "", cast, chapters, beats, glossary };
}

export async function generateDiagram(subject, chosen, llm) {
  const text = await complete({ ...diagramPrompt(subject, chosen), maxTokens: 20000, llm });
  const pick = (tag) => {
    const m = text.match(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "i"));
    return m ? m[1].trim() : "";
  };
  const title = pick("title");
  const subtitle = pick("subtitle");
  let steps = [];
  try { steps = JSON.parse(pick("steps") || "[]"); } catch { steps = []; }
  let glossary = [];
  try { glossary = JSON.parse(pick("glossary") || "[]"); } catch { glossary = []; }
  const svg = sanitizeSvg(text);
  if (!svg) throw new Error("The model did not return a usable diagram SVG.");
  steps = (Array.isArray(steps) ? steps : []).map((s, i) => ({
    title: s.title || `Step ${i + 1}`,
    captionOne: s.captionOne || "",
    captionTwo: s.captionTwo || "",
    takeaway: s.takeaway || "",
  }));
  if (!steps.length) steps = [{ title: "The diagram", captionOne: "", captionTwo: "", takeaway: "" }];
  glossary = (Array.isArray(glossary) ? glossary : [])
    .filter((g) => g && g.term)
    .map((g) => ({ term: g.term, def: g.def || "" }));
  return { title, subtitle, steps, glossary, svg };
}

export async function factCheckBeat(subject, chosen, beat, chapter, llm) {
  const data = await completeJson(factCheckPrompt(subject, chosen, beat, chapter), { llm });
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

export async function simplicityCheckBeat(subject, beat, llm) {
  const data = await completeJson(simplicityCheckPrompt(subject, beat), { llm });
  const verdict = data.verdict === "busy" ? "busy" : "ok";
  let fix = null;
  if (data.fix && typeof data.fix === "object") {
    fix = {};
    for (const k of ["captionOne", "captionTwo", "takeaway"]) {
      if (typeof data.fix[k] === "string" && data.fix[k].trim()) fix[k] = data.fix[k];
    }
    if (!Object.keys(fix).length) fix = null;
  }
  return { verdict, note: data.note || "", fix, artAdvice: typeof data.artAdvice === "string" ? data.artAdvice.trim() : "" };
}

export async function reviseBeatCopy(subject, chosen, beat, instruction, llm) {
  const c = await completeJson(reviseCopyPrompt(subject, chosen, beat, instruction), { llm });
  return {
    title: c.title ?? beat.title,
    captionOne: c.captionOne ?? beat.captionOne,
    captionTwo: c.captionTwo ?? beat.captionTwo,
    takeaway: c.takeaway ?? beat.takeaway,
    artNote: c.artNote ?? beat.artNote,
  };
}

export async function generateBeatArt(subject, chosen, beat, palette, cast, llm) {
  const text = await complete({ ...beatArtPrompt(subject, chosen, beat, palette, cast), maxTokens: 28000, llm });
  const svg = sanitizeSvg(text);
  if (!svg) throw new Error("The model did not return usable SVG.");
  return svg;
}

export async function refineArtFromFrames(subject, chosen, beat, frames, feedback, cast, llm) {
  const times = frames.map((f) => f.t);
  const content = [
    ...frames.map((f) => ({
      type: "image",
      source: { type: "base64", media_type: f.media_type, data: f.data },
    })),
    { type: "text", text: validateArtInstruction(subject, chosen, beat, beat.svg || "", times, feedback, cast) },
  ];
  const text = await complete({ system: SYSTEM_SVG_REVIEWER, content, maxTokens: 28000, llm });
  return parseCritiqueAndSvg(text);
}

export async function refineArtFromText(subject, chosen, beat, feedback, cast, llm) {
  const text = await complete({ ...refineArtTextPrompt(subject, chosen, beat, beat.svg || "", feedback, cast), maxTokens: 28000, llm });
  return parseCritiqueAndSvg(text);
}
