# Simple Story Creator

A tool for creating **animated, analogy-driven technical explainers** — the kind of
single-file interactive story told in
[`../hermes-passport-adventure`](../hermes-passport-adventure) ("An Agent and the Very
Important Passport"). It walks you through three stages and produces a self-contained
HTML artifact you can host anywhere or open straight from disk.

## Screenshots

**The exported story** — a self-contained, animated, character-driven explainer (dark chapter
sidebar, rich layered per-scene illustration, captions and "the idea", glossary):

![Exported story](docs/screenshots/exported-story.png)

**The storyboard editor** — a left step menu, editable scenes with generated SVG art, per-scene
tools grouped under the thumbnail (draw/redraw art, expand, motion studio, re-check) with
fact-check/simplicity/text controls alongside, and a live preview that matches the export exactly:

![Storyboard editor](docs/screenshots/storyboard.png)

**Motion studio** — a full keyframe editor (embedded [Animora](https://github.com/itsrajverma/animora),
MIT) that opens a scene with its **existing animations already loaded as editable keyframes** on the
timeline — re-time or author motion, then save animated SMIL back into the story:

![Motion studio](docs/screenshots/motion-studio.png)

**Your stories** — create, import, and resume projects:

![Home](docs/screenshots/home.png)

## How it works

1. **Narrative** — describe the technical subject, the core message, and the audience.
   The tool asks an LLM for several candidate **analogies**, each with a mapping onto the
   real architecture. Refine them, write your own, and pick the one that fits.
2. **Storyboard** — from the chosen analogy the tool generates a storyboard: chapters,
   ordered **scenes** (each with narration captions, a takeaway, and an **SVG scene
   drawing** the LLM produces), and a glossary. Edit every field, reorder/add/delete
   scenes, regenerate art or copy per scene, and watch a **live preview**.
3. **Build** — render the approved storyboard into a single self-contained HTML file
   (animation engine + styles + data + SVG scenes, no external dependencies) and download
   it.

**Save / resume:** every edit autosaves to the server (project JSON on a mounted volume),
so you can close the tab and continue later. You can also **export a project `.json`**
for backup/portability and **import** it on any instance.

## Architecture

- Node.js + Express. The browser SPA never sees the API key — all LLM calls are proxied
  through the backend (`/api/llm/*`).
- The **same** scene engine (`templates/story-engine.js` + `story-styles.css`) powers both
  the in-tool live preview and the exported artifact, so what you preview is what you ship.
- No LLM-written JavaScript is ever executed: the model produces **data** (JSON) and
  **SVG**, and all SVG is sanitized server-side (`src/svg.js`) before it is stored or
  embedded.

```
server.js              Express app (static UI + /api)
src/
  env.js               tiny .env loader (local dev)
  store.js             project persistence under DATA_DIR/projects/
  llm.js               Claude-on-Vertex client wrapper + response parsing
  prompts.js           prompt builders (analogy / storyboard / art / fact-check / refine)
  svg.js               SVG sanitizer (allows SMIL, strips script/handlers/external refs)
  frames.js            optional: render animation frames via headless browser (for the visual check)
  exporter.js          project -> single-file story HTML
templates/
  story-template.html  exported story shell
  story-engine.js      data-driven scene player   (shared: preview + export)
  story-styles.css     story styles               (shared: preview + export)
public/                the tool's own UI (index.html, app.js, styles.css)
openshift/             Containerfile + Deployment/Service/Route/PVC/Secret
```

## Setup & LLM configuration

### The LLM provider

The tool supports **two backends**:

- **Server default — Claude on Google Cloud Vertex AI** via the Anthropic Vertex SDK, authenticated
  with **Google ADC** (no static API key). Configure it once on the server; everyone uses it.
- **Bring-your-own — any OpenAI-compatible endpoint**, chosen per user from the **Model** menu in
  the top bar. Enter an endpoint URL + (optional) API key, click **Connect** to list the available
  models, and pick one. These credentials **stay in your browser tab only** (sessionStorage) — they
  are sent with each request, used once, and **never saved to the server or into a project**. This
  lets a no-auth OpenShift deployment serve everyone: each person points at their own internal
  gateway (e.g. an on-prem/MaaS model server) without needing the server's default account.

All model calls are proxied through the backend (the browser never holds the *default* credentials;
custom credentials are held only in the browser and forwarded per request). The provider logic is
isolated to `src/llm.js`.

**Prerequisites**

- Node.js 20+
- A **Google Cloud project** with the **Vertex AI API enabled** and access to Anthropic Claude
  models on Vertex (enable the model in *Vertex AI → Model Garden* if needed).
- The **gcloud CLI** (for local ADC).

### Configuration (environment variables)

| Env var                       | Default           | Purpose                                             |
|-------------------------------|-------------------|-----------------------------------------------------|
| `ANTHROPIC_VERTEX_PROJECT_ID` | —                 | **Required** — your GCP project id.                 |
| `CLOUD_ML_REGION`             | `global`          | Vertex region (e.g. `global`, `us-east5`).          |
| `ANTHROPIC_VERTEX_MODEL`      | `claude-opus-4-8` | Claude model id on Vertex (override to upgrade).    |
| `VERTEX_MAX_TOKENS`           | `16000`           | Output-token cap per call.                          |
| `CHROME_PATH`                 | auto-detected     | Browser for the optional animation visual-check.    |
| `PORT`                        | `8080`            | HTTP port.                                           |
| `DATA_DIR`                    | `./data`          | Where project JSON is stored (mount a PVC in prod). |

Locally these come from a `.env` file (loaded by `src/env.js`); in OpenShift they're set on the
Deployment. Real credentials are **never** put in `.env` — ADC handles auth (see below).

### Run locally

```sh
# 1. Authenticate to Google Cloud (one-time) — this provides ADC, no key file needed
gcloud auth application-default login

# 2. Configure the app
cp .env.example .env
#    then edit .env and set at least:
#      ANTHROPIC_VERTEX_PROJECT_ID=your-gcp-project-id
#      CLOUD_ML_REGION=global           # or a region like us-east5
#      ANTHROPIC_VERTEX_MODEL=claude-opus-4-8

# 3. Install and run
npm install
npm start                                 # http://localhost:8080
```

ADC lets the SDK authenticate with your gcloud identity — no key is stored anywhere.

**Verify the LLM is wired up:**

- The top-right of the app shows a status dot: green **"LLM ready"** means the project is
  configured, red **"No API key"** means it isn't.
- Or check the health endpoint: `curl -s localhost:8080/api/health` → `{"ok":true,"llm":true}`.

Without a configured project the UI still runs and you can edit/preview/export by hand; the LLM
buttons return a clear "Vertex not configured" error (HTTP 503).

**Choosing / upgrading the model:** set `ANTHROPIC_VERTEX_MODEL` to any Claude model id available
to your project on Vertex (e.g. a newer Opus). Bare model ids, no date suffix.

**Troubleshooting auth:** if LLM calls fail with a credentials/permission error, confirm
`gcloud auth application-default print-access-token` succeeds, that the Vertex AI API is enabled on
the project, and that your identity has the **Vertex AI User** role.

## Features

### Formats

On the analogy-review step you pick a **format** (or ask the model to suggest one):

- **Full story** — a narrated, multi-chapter story with animated character scenes.
- **Quick explainer** — just the essentials in a few simple scenes.
- **Whiteboard diagram** — one diagram **drawn step by step**, like a presenter building it on a
  whiteboard: each step reveals one or two more elements with its own talk track, driven by the same
  step nav / progress bar. Kept deliberately simple (passes the whiteboard test).

### Drawing all scenes at once

The storyboard has a **Draw all scenes** button (top of the page) that generates (and, where
available, auto-checks) the art for every scene. Scenes are drawn **in parallel** (a few at a
time) to save wall-clock time; it can still take a few minutes. Progress shows in the top
activity bar ("Drawing scenes… 4 of 10 done") with a **Cancel** button, each thumbnail updates as
it finishes, and progress is saved after every scene so an interruption never loses work. While a
batch runs the editor is **locked** (only Cancel is active). Click any scene thumbnail (or
**⤢ Expand**) to view its animation large in a pop-out player.

Changing the chosen analogy (on the Narrative step) clears the current storyboard so it can be
rebuilt from the new analogy — you'll be asked to confirm if there's existing work.

### Fact-check

Each scene has a **✓ Fact-check** button, and the storyboard top bar has **✓ Fact-check all**.
It sends the scene's captions + takeaway (with the subject and the chapter's technical note) to the
model and returns a verdict — **Accurate**, **Minor issue**, or **Likely inaccurate** — with a short
explanation and, where needed, a one-click **suggested fix**. The analogy is allowed to simplify;
the check flags only claims that are actually false or misleading about the technology. Fact-check
all runs in parallel and reports how many scenes were flagged.

### Motion & design editing

Each scene offers two ways to change it:

- **Ask AI to change this scene** — free-text instructions (e.g. *"make the character look more
  cartoonish"*, *"use warmer colours"*, *"open the door more slowly"*) that re-render the SVG via
  the model while preserving the scene's existing animations.
- **Motion studio** — a full keyframe editor (timeline, motion paths, easing curves, layers)
  embedded from [**Animora**](https://github.com/itsrajverma/animora) (MIT). Opens the scene with
  its **existing animations loaded as editable keyframes**, lets you re-time or author motion, and
  saves animated **SMIL** back into the story.

> **Embedded Animora** is a fork with an added SMIL importer. On open it imports the scene geometry
> and translates the scene's existing SMIL animations into live, editable Animora keyframes — matched
> to each imported element by DOM node and reconciled against Animora's transform model
> (`src/io/importSmil.ts` detects, `src/io/attachSmil.ts` attaches, wired into `src/io/importSvg.ts`);
> a parent↔iframe bridge (`src/io/embed.ts`) hands the scene in and takes the edited SMIL back on
> save. Translate, opacity, rotate and scale animations round-trip; `animateMotion` is left to
> Animora's own motion-path handling. The built editor is vendored under `public/motion/` (its MIT
> license is kept alongside it). To rebuild: in the fork run `npx vite build --base=/motion/` and
> copy `dist/*` into `public/motion/`.

### Animation check & feedback

When a scene is drawn, the tool can **automatically check the animation**: the server renders
the SMIL animation to a few PNG frames, shows them to the (vision-capable) model, and gets back
a short critique plus an improved SVG — catching issues a static look misses (wrong rotation
pivots, a shadow that bobs with a character, jittery timing). A **✓ Re-check** button re-runs it
on demand.

Each scene also has a **feedback box**: type a suggestion ("open the door more slowly", "the
guest should walk in from the left") and **Apply feedback & re-render** to rewrite the animation
to your direction. The critique/notes appear under the scene.

The automatic visual check and Re-check render frames, which needs a **headless browser**:

- **Locally:** auto-detected if Chrome/Chromium is installed (or set `CHROME_PATH`).
- **OpenShift:** add chromium to the image and set `CHROME_PATH`. Without a browser, the visual
  auto-check is skipped — but the **feedback box still works** (it refines from the SVG source
  and your text direction).

## Deploy on OpenShift

```sh
# 1. Build & push the image (example: OpenShift internal registry)
oc new-build --name simple-story-creator --binary --strategy=docker
oc start-build simple-story-creator --from-dir=. -F \
  --build-arg=CONTAINERFILE=openshift/Containerfile      # or: podman build -f openshift/Containerfile

# 2. Provide GCP credentials for Vertex (see "Vertex auth in-cluster" below)

# 3. Storage + workload + exposure
oc apply -f openshift/pvc.yaml
oc apply -f openshift/deployment.yaml   # edit the image reference / namespace / project id first
oc apply -f openshift/service.yaml
oc apply -f openshift/route.yaml
```

### Vertex auth in-cluster (production — not yet wired)

Local dev uses **your** gcloud ADC, which can't run in a pod. In OpenShift the app needs its
own **GCP service account** with the Vertex AI User role, provided one of two ways:

- **Workload Identity Federation** (preferred — no key files): federate the pod's Kubernetes
  service account to a GCP service account; the SDK picks up ADC automatically. Set only
  `ANTHROPIC_VERTEX_PROJECT_ID` / `CLOUD_ML_REGION` in the deployment.
- **Service-account key file** (simpler, less secure): mount a GCP SA JSON key as a Secret and
  set `GOOGLE_APPLICATION_CREDENTIALS` to its path. `openshift/secret.example.yaml` shows the
  shape; `openshift/deployment.yaml` has the mount commented out — uncomment to use it.

Notes:
- The container runs as a non-root user and writes only to the PVC-mounted `/data`.
- The deployment uses a single replica with `Recreate` strategy because project storage is
  a `ReadWriteOnce` volume. For multiple replicas, switch to `ReadWriteMany` storage.

## Limitations (v1)

- **No narration audio** — captions carry the story. (The reference piece embedded audio;
  this is intentionally left out for now.)
- **No raster image generation** — scene art is LLM-generated **SVG** (vector). There is no
  photographic image model in use.
- **Single-tenant** — no authentication; all projects in one store. Intended for an
  internal/team OpenShift deployment. Put it behind your cluster's auth if needed.
