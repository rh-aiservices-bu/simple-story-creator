// Project persistence. One JSON file per project under DATA_DIR/projects/.
// In OpenShift, DATA_DIR points at a mounted PVC so projects survive restarts.

import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

const DATA_DIR = process.env.DATA_DIR || "./data";
const PROJECTS_DIR = path.join(DATA_DIR, "projects");

async function ensureDir() {
  await fs.mkdir(PROJECTS_DIR, { recursive: true });
}

function projectPath(id) {
  // Guard against path traversal: ids we generate are UUIDs, but imports
  // could carry anything, so only allow a safe id charset.
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    throw new Error("Invalid project id");
  }
  return path.join(PROJECTS_DIR, `${id}.json`);
}

export function emptyProject(name = "Untitled story") {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    name,
    createdAt: now,
    updatedAt: now,
    phase: "narrative",
    format: "story", // story | quick | diagram
    subject: { topic: "", coreMessage: "", audience: "", constraints: "" },
    narrative: { candidates: [], chosen: null, notes: "" },
    storyboard: {
      title: "",
      subtitle: "",
      navigationHint:
        "Move through the story at your own pace. Choose a chapter or use Previous and Next.",
      cast: [],
      chapters: [],
      beats: [],
      glossary: [],
    },
  };
}

export async function listProjects() {
  await ensureDir();
  const files = await fs.readdir(PROJECTS_DIR);
  const items = [];
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    try {
      const raw = await fs.readFile(path.join(PROJECTS_DIR, file), "utf8");
      const p = JSON.parse(raw);
      items.push({
        id: p.id,
        name: p.name,
        phase: p.phase,
        updatedAt: p.updatedAt,
        createdAt: p.createdAt,
        topic: p.subject?.topic || "",
        beatCount: p.storyboard?.beats?.length || 0,
      });
    } catch {
      // Skip unreadable/corrupt files rather than failing the whole list.
    }
  }
  items.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  return items;
}

export async function getProject(id) {
  await ensureDir();
  try {
    const raw = await fs.readFile(projectPath(id), "utf8");
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

export async function saveProject(project) {
  await ensureDir();
  if (!project.id) project.id = randomUUID();
  project.updatedAt = new Date().toISOString();
  if (!project.createdAt) project.createdAt = project.updatedAt;
  await fs.writeFile(
    projectPath(project.id),
    JSON.stringify(project, null, 2),
    "utf8",
  );
  return project;
}

export async function createProject(name) {
  const project = emptyProject(name);
  return saveProject(project);
}

export async function deleteProject(id) {
  await ensureDir();
  try {
    await fs.unlink(projectPath(id));
    return true;
  } catch (err) {
    if (err.code === "ENOENT") return false;
    throw err;
  }
}
