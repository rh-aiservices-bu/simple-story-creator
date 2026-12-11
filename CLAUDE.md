# Working in this repo

Simple Story Creator is a **Node.js + Express** tool for authoring animated, analogy-driven
technical explainers and exporting them as single self-contained HTML files. See
[`README.md`](./README.md) for the full picture.

## Layout

- `server.js` — Express app: serves `public/` (the tool UI), `/shared` (the player assets),
  and the `/api/*` endpoints. LLM calls are proxied here so the API key stays server-side.
- `src/store.js` — project persistence (one JSON file per project under `DATA_DIR`).
- `src/llm.js` — Claude-on-Vertex wrapper (Anthropic Vertex SDK). Auth is Google ADC (no API
  key). Streams every request (`messages.stream().finalMessage()`) so large `max_tokens` works.
  Instructs the model to return JSON (or raw `<svg>`) and parses it robustly.
- `src/prompts.js` — all prompt text/builders live here.
- `src/svg.js` — **sanitizes all model-produced SVG** before it is stored or embedded. SMIL
  animation elements (`animate`/`animateTransform`/`animateMotion`/`set`/`mpath`) are allowed
  (declarative, no script); `script`/`style`/`foreignObject`/handlers/external refs are stripped.
- `src/frames.js` — optional: renders an animated SVG to PNG frames via a headless browser
  (detected, or `CHROME_PATH`) so the model can "watch" and critique the animation.
- `src/exporter.js` — turns a project into the exported HTML using `templates/`.
- `templates/story-engine.js` + `story-styles.css` — the **shared** scene player, used by
  BOTH the live preview (`public/app.js`) and the export (`src/exporter.js`).
- `public/` — the SPA (vanilla JS, no framework).

## Key invariants

- **The player is shared.** Edit `templates/story-engine.js` / `story-styles.css` once; both
  the preview and the export get it. Don't fork a second copy.
- **Never execute model output as code.** The LLM returns data (JSON) and SVG only. All SVG
  must pass through `sanitizeSvg` (`src/svg.js`). If you add a new art/HTML path, sanitize it.
- **Keep the export self-contained.** `src/exporter.js` inlines the engine, styles, data, and
  SVG into one file with no external references — the download/offline use depends on it.
- **Minimal dependencies** — `express` + `@anthropic-ai/vertex-sdk` only. Don't add a build step
  or a frontend framework without good reason.
- **OpenShift-friendly:** read config from env (`PORT`, `DATA_DIR`, `ANTHROPIC_VERTEX_PROJECT_ID`,
  `CLOUD_ML_REGION`, `ANTHROPIC_VERTEX_MODEL`), write only under `DATA_DIR`, run as non-root.

## LLM / provider guidance

Generation goes through Claude on Vertex AI (`src/llm.js`) with `ANTHROPIC_VERTEX_PROJECT_ID` /
`CLOUD_ML_REGION` / `ANTHROPIC_VERTEX_MODEL` (default `claude-opus-4-8`). Auth is Google ADC:
local dev uses `gcloud auth application-default login`; in-cluster needs a GCP service account
(Workload Identity preferred, or a mounted SA key via `GOOGLE_APPLICATION_CREDENTIALS`). All
requests stream so large `max_tokens` (e.g. the 32k storyboard call) don't trip the SDK's
non-streaming timeout guard. Keep the wrapper provider-shaped — everything else is agnostic.

## Verifying changes

```sh
node --check server.js && node --check public/app.js   # quick syntax check
npm start                                               # then exercise the 3 phases
```

A fast end-to-end smoke test without a live key: create a project, PUT a storyboard with at
least one beat (and an inline `svg`), `POST /api/projects/:id/export`, and confirm the
returned HTML renders (the engine mounts into `#story`). The LLM endpoints return `503` when
`ANTHROPIC_VERTEX_PROJECT_ID` is unset — that is expected, not a bug.
