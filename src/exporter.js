// Render a project's storyboard into one self-contained HTML artifact.
// The exported file inlines the shared engine + styles and the story data, so
// it has no external dependencies and can be opened directly from disk.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES = path.join(here, "..", "templates");

let _cache = null;
async function assets() {
  if (_cache) return _cache;
  const [template, engine, styles] = await Promise.all([
    fs.readFile(path.join(TEMPLATES, "story-template.html"), "utf8"),
    fs.readFile(path.join(TEMPLATES, "story-engine.js"), "utf8"),
    fs.readFile(path.join(TEMPLATES, "story-styles.css"), "utf8"),
  ]);
  _cache = { template, engine, styles };
  return _cache;
}

function slugify(s) {
  return (
    String(s || "story")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "story"
  );
}

// Build the STORY object the player consumes from a project's storyboard.
export function storyFromProject(project) {
  const sb = project.storyboard || {};
  return {
    title: sb.title || project.name || "Untitled story",
    subtitle: sb.subtitle || "",
    navigationHint: sb.navigationHint || "",
    mode: sb.mode || "story",
    diagramSvg: sb.diagramSvg || "",
    chapters: (sb.chapters || []).map((c) => ({
      id: c.id,
      label: c.label,
      question: c.question,
      technicalTitle: c.technicalTitle,
      technicalNote: c.technicalNote,
      sources: c.sources || [],
    })),
    beats: (sb.beats || []).map((b) => ({
      id: b.id,
      chapterId: b.chapterId,
      title: b.title,
      captionOne: b.captionOne,
      captionTwo: b.captionTwo,
      takeaway: b.takeaway,
      svg: b.svg || "",
    })),
    glossary: (sb.glossary || []).map((g) => ({ term: g.term, def: g.def })),
  };
}

function fill(template, replacements) {
  let out = template;
  for (const [key, value] of Object.entries(replacements)) {
    // Replace all occurrences of the {{KEY}} token with a literal string.
    out = out.split(`{{${key}}}`).join(value);
  }
  return out;
}

export async function exportHtml(project) {
  const { template, engine, styles } = await assets();
  const story = storyFromProject(project);
  const title = story.title;
  const filename = slugify(title) + ".html";

  // Embed the JSON safely inside a <script> tag: escape the only sequence that
  // could close the tag early. JSON has no raw </script> otherwise.
  const storyJson = JSON.stringify(story).replace(/<\//g, "<\\/");

  return fill(template, {
    TITLE: escapeHtml(title),
    NAV_HINT: escapeHtml(story.navigationHint || ""),
    FILENAME: filename,
    STYLES: styles,
    ENGINE: engine,
    STORY_JSON: storyJson,
  });
}

function escapeHtml(s) {
  return String(s == null ? "" : s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[
        c
      ]),
  );
}

export { slugify };
