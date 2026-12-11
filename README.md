# Simple Story Creator

A tool for creating **animated, analogy-driven technical explainers** — the kind of
single-file interactive story told in
[`../hermes-passport-adventure`](../hermes-passport-adventure) ("An Agent and the Very
Important Passport"). It walks you through three stages and produces a self-contained
HTML artifact you can host anywhere or open straight from disk.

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
  store.js             project persistence under DATA_DIR/projects/
  llm.js               Anthropic client wrapper + response parsing
  prompts.js           prompt builders (analogy / storyboard / art / revise)
  svg.js               SVG sanitizer
  exporter.js          project -> single-file story HTML
templates/
  story-template.html  exported story shell
  story-engine.js      data-driven scene player   (shared: preview + export)
  story-styles.css     story styles               (shared: preview + export)
public/                the tool's own UI (index.html, app.js, styles.css)
openshift/             Containerfile + Deployment/Service/Route/PVC/Secret
```

## LLM provider

The tool generates with **Claude on Google Cloud Vertex AI** via the Anthropic Vertex SDK
(`src/llm.js`). Auth is **Google Application Default Credentials (ADC)** — there is **no static
API key**. The provider is isolated to one file, so swapping it is contained.

The server reads:

| Env var                       | Default           | Purpose                                      |
|-------------------------------|-------------------|----------------------------------------------|
| `ANTHROPIC_VERTEX_PROJECT_ID` | —                 | Required — your GCP project id.              |
| `CLOUD_ML_REGION`             | `global`          | Vertex region (e.g. `global`, `us-east5`).   |
| `ANTHROPIC_VERTEX_MODEL`      | `claude-opus-4-8` | Model id on Vertex.                          |
| `VERTEX_MAX_TOKENS`           | `16000`           | Output-token cap per call.                   |
| `PORT`                        | `8080`            | HTTP port.                                   |
| `DATA_DIR`                    | `./data`          | Where project JSON is stored.                |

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

## Run locally

```sh
gcloud auth application-default login     # one-time: provides ADC
cp .env.example .env                       # set ANTHROPIC_VERTEX_PROJECT_ID (+ region/model)
npm install
npm start                                  # http://localhost:8080
```

ADC lets the SDK authenticate with your gcloud identity — no key is stored anywhere. Without a
configured project the UI still runs and you can edit/preview/export by hand; the LLM buttons
return a clear "Vertex not configured" error.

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
