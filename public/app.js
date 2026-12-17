/* Simple Story Creator — tool UI (vanilla JS SPA). */
(function () {
  "use strict";

  // ---- tiny helpers ---------------------------------------------------------
  const $ = (sel, root = document) => root.querySelector(sel);
  const view = $("#view");
  const saveStatus = $("#save-status");

  // Line-icon set reused from the motion-editor prototype, for a cohesive look.
  const GLYPHS = {
    help: "M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2.3Q12 12.5 12 14m0 3v.1",
    folder: "M3 18V5q0-1 1-1h6l2 3h8v3M3 19l2-9h17l-2 9Z",
    down: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
    film: "M3 4h18v16H3ZM3 8h18M3 16h18M9 4v4m6-4v4M9 16v4m6-4v4",
    board: "M3 4h18v13H3Zm9 13v4m-4 0h8M7 12l3-3 3 2 4-4",
    undo: "M9 5 4 10l5 5m-5-5h10a6 6 0 0 1 6 6v3",
    redo: "m15 5 5 5-5 5m5-5H10a6 6 0 0 0-6 6v3",
    expand: "M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5",
    edit: "M4 16 16 4q1-1 2 0l2 2q1 1 0 2L8 20l-5 1Zm10-10 4 4",
    close: "M6 6l12 12M6 18 18 6",
    play: "M6 3 20 12 6 21Z",
    pause: "M6 4h4v16H6Zm8 0h4v16h-4Z",
    restart: "M3 10a9 9 0 1 1 1 7M3 4v6h6",
    prev: "m15 6-6 6 6 6",
    next: "m9 6 6 6-6 6",
    export: "M14 4h6v6m0-6-10 10m9-1v7H4V5h7",
    plus: "M12 5v14M5 12h14",
    check: "m5 12 4 4L19 6",
    sparkle: "M12 3v5m0 8v5M3 12h5m8 0h5M6.5 6.5l3 3m5 5 3 3m0-11-3 3m-5 5-3 3",
    sliders: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
    checkDoc: "M5 3h14v18H5zM9 8h6M9 12h6M8.5 16.5l1.5 1.5 3-3",
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14m6 13 4 4",
  };
  function iconEl(name) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "ico");
    svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(ns, "path");
    const attrs = {
      d: GLYPHS[name] || "",
      fill: name === "play" || name === "pause" ? "currentColor" : "none",
      stroke: "currentColor",
      "stroke-width": "1.8",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    };
    for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v);
    svg.append(p);
    return svg;
  }

  function h(tag, attrs = {}, ...kids) {
    const node = document.createElement(tag);
    let iconName = null;
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "icon") iconName = v;
      else if (k === "class") node.className = v;
      else if (k === "html") node.innerHTML = v;
      else if (k.startsWith("on") && typeof v === "function")
        node.addEventListener(k.slice(2), v);
      else if (k === "value") node.value = v;
      else if (v === true) node.setAttribute(k, "");
      else node.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      node.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
    }
    if (iconName && GLYPHS[iconName]) node.prepend(iconEl(iconName));
    return node;
  }

  let toastTimer = null;
  function toast(msg, isErr) {
    const el = $("#toast");
    el.textContent = msg;
    el.className = "toast" + (isErr ? " err" : "");
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), isErr ? 5000 : 2600);
  }

  // Global activity indicator: an indeterminate bar + "what's happening" label
  // with elapsed seconds (our LLM calls aren't streamed, so time is the signal).
  let activityTimer = null;
  let activityStart = 0;
  let activityLabel = "";
  function renderActivityText() {
    const secs = Math.floor((Date.now() - activityStart) / 1000);
    $("#activity-text").textContent = activityLabel + (secs >= 2 ? ` · ${secs}s` : "");
  }
  function setActivity(label, onCancel) {
    activityLabel = label;
    activityStart = Date.now();
    $("#activity").hidden = false;
    renderActivityText();
    clearInterval(activityTimer);
    activityTimer = setInterval(renderActivityText, 1000);
    const cancel = $("#activity-cancel");
    if (onCancel) {
      cancel.hidden = false;
      cancel.onclick = onCancel;
    } else {
      cancel.hidden = true;
      cancel.onclick = null;
    }
  }
  function clearActivity() {
    clearInterval(activityTimer);
    activityTimer = null;
    const el = $("#activity");
    if (el) el.hidden = true;
    const cancel = $("#activity-cancel");
    if (cancel) {
      cancel.hidden = true;
      cancel.onclick = null;
    }
  }

  // Mark a scene busy with a step label (shown in the preview stage + top bar).
  function beatBusy(b, label) {
    state.drawing.add(b.id);
    state.drawingLabel[b.id] = label;
    setActivity(label);
    refreshPreview();
  }
  function beatStep(b, label) {
    state.drawingLabel[b.id] = label;
    setActivity(label);
    refreshPreview();
  }
  function beatClear(b) {
    state.drawing.delete(b.id);
    delete state.drawingLabel[b.id];
    clearActivity();
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      headers: { "Content-Type": "application/json" },
      ...opts,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  // ---- state ----------------------------------------------------------------
  const state = {
    project: null,
    candidates: [],
    drawing: new Set(),
    drawingLabel: {}, // per-beat current step label, keyed by beat id
    serverLlm: false, // server has a default (Vertex) model
    browser: false, // server can render animation frames (headless browser)
    llm: null, // custom provider override {endpoint, apiKey, model} — browser only
    feedback: {}, // transient per-beat feedback drafts, keyed by beat id
    factCheck: {}, // transient per-beat fact-check results, keyed by beat id
    simplicity: {}, // transient per-beat simplicity results, keyed by beat id
    pendingArt: {}, // transient proposed art revision awaiting Apply/Keep, by beat id
    wb: { boxes: 6, words: 8 }, // adjustable whiteboard-test thresholds
    batchRunning: false,
    batchCancel: false,
  };

  let saveTimer = null;
  function scheduleSave() {
    saveStatus.textContent = "Saving…";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(doSave, 700);
  }
  // Flush any pending (debounced) autosave now — call before export so the
  // server has the latest edits.
  async function flushSave() {
    clearTimeout(saveTimer);
    await doSave();
  }
  async function doSave() {
    if (!state.project) return;
    try {
      const saved = await api(`/api/projects/${state.project.id}`, {
        method: "PUT",
        body: state.project,
      });
      state.project.updatedAt = saved.updatedAt;
      saveStatus.textContent = "Saved";
    } catch (err) {
      saveStatus.textContent = "Save failed";
      toast(err.message, true);
    }
  }

  // ---- LLM provider / availability ------------------------------------------
  function llmReady() {
    return !!state.llm || state.serverLlm;
  }
  function canFeedback() {
    return llmReady();
  }
  function canVisualCheck() {
    return state.browser && llmReady();
  }
  // Attach the custom provider to an LLM request body when one is configured.
  function withLlm(body) {
    return state.llm ? { ...body, llm: state.llm } : body;
  }

  function updateLlmStatus() {
    const el = $("#llm-status");
    if (!el) return;
    if (state.llm) {
      el.className = "llm-status ok";
      el.textContent = "Model: " + state.llm.model;
      el.title = "Custom endpoint (" + state.llm.endpoint + ")";
    } else if (state.serverLlm) {
      el.className = "llm-status ok";
      el.textContent = "LLM ready";
      el.title = "Default server model";
    } else {
      el.className = "llm-status off";
      el.textContent = "No model";
      el.title = "Configure a model via the Model menu";
    }
  }

  async function refreshCaps() {
    try {
      const caps = await api("/api/llm/animation-capabilities");
      state.browser = !!caps.browser;
      state.serverLlm = !!caps.serverLlm;
    } catch {
      state.browser = false;
      state.serverLlm = false;
    }
    updateLlmStatus();
  }

  // Custom provider lives in the browser tab only (sessionStorage), never on the
  // server or in saved projects.
  function loadLlmOverride() {
    try {
      const s = sessionStorage.getItem("ssc.llm");
      if (s) {
        const o = JSON.parse(s);
        if (o && o.endpoint && o.model) state.llm = o;
      }
    } catch {
      /* ignore */
    }
  }
  function saveLlmOverride() {
    try {
      if (state.llm) sessionStorage.setItem("ssc.llm", JSON.stringify(state.llm));
      else sessionStorage.removeItem("ssc.llm");
    } catch {
      /* ignore */
    }
  }

  // ===========================================================================
  // HOME
  // ===========================================================================
  async function renderHome() {
    state.project = null;
    saveStatus.textContent = "";
    clearActivity();
    view.innerHTML = "";
    const projects = await api("/api/projects").catch((e) => {
      toast(e.message, true);
      return [];
    });

    const head = h(
      "div",
      { class: "home-head" },
      h("div", {}, h("h1", {}, "Your stories"), h("div", { class: "muted" }, "Create animated, analogy-driven technical explainers.")),
      h(
        "div",
        { class: "row" },
        h("button", { class: "btn", icon: "folder", onclick: importProject }, "Import project…"),
        h("button", { class: "btn btn-primary", icon: "plus", onclick: newProject }, "New story"),
      ),
    );
    view.appendChild(head);

    if (!projects.length) {
      view.appendChild(
        h("div", { class: "empty" }, "No stories yet. Click “New story” to begin."),
      );
      return;
    }

    const grid = h("div", { class: "project-grid" });
    for (const p of projects) {
      grid.appendChild(
        h(
          "div",
          { class: "project-card", onclick: () => openProject(p.id) },
          h(
            "button",
            {
              class: "del",
              title: "Delete",
              onclick: (e) => {
                e.stopPropagation();
                deleteProject(p);
              },
            },
            "×",
          ),
          h("h3", {}, p.name || "Untitled story"),
          h("div", { class: "meta" }, p.topic ? p.topic : "No subject yet"),
          h("div", { class: "meta" }, `${p.beatCount} scene${p.beatCount === 1 ? "" : "s"} · ${timeago(p.updatedAt)}`),
          h("span", { class: "phase-chip" }, phaseLabel(p.phase)),
        ),
      );
    }
    view.appendChild(grid);
  }

  function phaseLabel(phase) {
    return { narrative: "Narrative", storyboard: "Storyboard", built: "Built" }[phase] || phase;
  }
  function timeago(iso) {
    if (!iso) return "";
    const d = (Date.now() - new Date(iso).getTime()) / 1000;
    if (d < 60) return "just now";
    if (d < 3600) return `${Math.floor(d / 60)}m ago`;
    if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
    return `${Math.floor(d / 86400)}d ago`;
  }

  async function newProject() {
    const name = prompt("Name your story", "Untitled story");
    if (name === null) return;
    const p = await api("/api/projects", { method: "POST", body: { name: name || "Untitled story" } });
    openProjectObj(p);
  }

  function importProject() {
    const input = h("input", { type: "file", accept: "application/json" });
    input.addEventListener("change", async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const incoming = JSON.parse(text);
        const p = await api("/api/projects/import", { method: "POST", body: incoming });
        toast("Project imported");
        openProjectObj(p);
      } catch (err) {
        toast("Import failed: " + err.message, true);
      }
    });
    input.click();
  }

  async function deleteProject(p) {
    if (!confirm(`Delete “${p.name}”? This cannot be undone.`)) return;
    await api(`/api/projects/${p.id}`, { method: "DELETE" });
    toast("Deleted");
    renderHome();
  }

  async function openProject(id) {
    const p = await api(`/api/projects/${id}`);
    openProjectObj(p);
  }
  function openProjectObj(p) {
    state.project = p;
    state.candidates = p.narrative?.candidates || [];
    renderEditor();
  }

  // ===========================================================================
  // EDITOR shell
  // ===========================================================================
  function goPhase(phase) {
    if (state.batchRunning) return toast("Cancel the batch first", true);
    state.project.phase = phase;
    scheduleSave();
    renderEditor();
  }

  function goHome() {
    if (state.batchRunning) return toast("Cancel the batch first", true);
    renderHome();
  }

  function renderEditor() {
    const p = state.project;
    view.innerHTML = "";

    const shell = h("div", { class: "editor" });
    view.appendChild(shell);

    // ---- Left nav ----
    const nav = h("aside", { class: "editor-nav" });
    nav.appendChild(
      h("button", { class: "btn btn-sm editor-back", icon: "prev", onclick: goHome }, "All stories"),
    );
    nav.appendChild(h("div", { class: "editor-nav-eyebrow" }, "STEPS"));

    const phases = [
      ["narrative", "Narrative", "Shape the analogy"],
      ["storyboard", "Storyboard", "Scenes & art"],
      ["built", "Build", "Export the page"],
    ];
    const order = ["narrative", "storyboard", "built"];
    const curIdx = order.indexOf(p.phase);
    const steps = h("div", { class: "editor-steps" });
    phases.forEach(([key, label, sub], i) => {
      const active = p.phase === key;
      const done = i < curIdx;
      const badge = h("span", { class: "es-badge" + (done ? " done" : active ? " active" : "") }, done ? "✓" : String(i + 1));
      const text = h(
        "span",
        { class: "es-text" },
        h("span", { class: "es-label" }, label),
        h("span", { class: "es-sub" }, sub),
      );
      steps.appendChild(
        h(
          "button",
          { class: "editor-step" + (active ? " active" : "") + (done ? " done" : ""), onclick: () => goPhase(key) },
          badge,
          text,
        ),
      );
    });
    nav.appendChild(steps);
    nav.appendChild(
      h(
        "div",
        { class: "editor-nav-foot" },
        h("button", { class: "btn btn-sm", icon: "export", onclick: exportProjectJson }, "Export project"),
      ),
    );
    shell.appendChild(nav);

    // ---- Main ----
    const main = h("div", { class: "editor-main" });
    main.appendChild(
      h("input", {
        class: "title-input editor-title",
        type: "text",
        value: p.name || "",
        placeholder: "Untitled story",
        oninput: (e) => { p.name = e.target.value; scheduleSave(); },
      }),
    );
    const body = h("div", {});
    main.appendChild(body);
    shell.appendChild(main);

    if (p.phase === "narrative") renderNarrative(body);
    else if (p.phase === "storyboard") renderStoryboard(body);
    else renderBuild(body);
  }

  // ===========================================================================
  // PHASE 1 — NARRATIVE
  // ===========================================================================
  function renderNarrative(root) {
    const p = state.project;
    const s = p.subject;

    const field = (key, label, placeholder, textarea) => {
      const input = textarea
        ? h("textarea", { placeholder, oninput: (e) => { s[key] = e.target.value; scheduleSave(); } })
        : h("input", { type: "text", placeholder, value: s[key] || "", oninput: (e) => { s[key] = e.target.value; scheduleSave(); } });
      if (textarea) input.value = s[key] || "";
      return h("label", { class: "field" }, h("span", {}, label), input);
    };

    const form = h(
      "div",
      { class: "card", style: "max-width:820px" },
      h("h2", {}, "What are we explaining?"),
      field("topic", "Technical subject", "e.g. How SPIFFE/SPIRE, Keycloak and MCP control an AI agent's access"),
      field("coreMessage", "Core message to remember", "e.g. The agent needs its own badge — and permission to act for you"),
      field("audience", "Audience", "e.g. Engineers new to workload identity"),
      field("constraints", "Constraints / must-get-right (optional)", "e.g. Don't imply mTLS alone authorizes the user", true),
      h(
        "div",
        { class: "row" },
        h(
          "button",
          { class: "btn btn-primary", icon: "sparkle", onclick: (e) => suggestAnalogies(e.target) },
          "Suggest analogies",
        ),
        h("button", { class: "btn", onclick: addOwnAnalogy }, "Write my own"),
      ),
    );
    root.appendChild(form);

    const candWrap = h("div", { id: "cand-wrap" });
    root.appendChild(candWrap);
    renderCandidates(candWrap);
  }

  async function suggestAnalogies(btn) {
    const p = state.project;
    if (!p.subject.topic) return toast("Add a technical subject first", true);
    busy(btn, true, "Thinking…");
    setActivity("Thinking up analogies…");
    try {
      const { candidates } = await api("/api/llm/analogies", {
        method: "POST",
        body: withLlm({ subject: p.subject, count: 4 }),
      });
      state.candidates = candidates;
      p.narrative.candidates = candidates;
      scheduleSave();
      renderCandidates($("#cand-wrap"));
    } catch (err) {
      toast(err.message, true);
    } finally {
      clearActivity();
      busy(btn, false, "Suggest analogies");
    }
  }

  function addOwnAnalogy() {
    const cand = {
      id: "cand-own-" + Date.now(),
      title: "My analogy",
      pitch: "",
      mapping: [],
      breaksDown: "",
      own: true,
    };
    state.candidates.unshift(cand);
    state.project.narrative.candidates = state.candidates;
    scheduleSave();
    renderCandidates($("#cand-wrap"));
  }

  function renderCandidates(root) {
    root.innerHTML = "";
    const p = state.project;
    if (!state.candidates.length) return;
    root.appendChild(h("h2", { style: "margin-top:24px" }, "Choose an analogy"));
    const grid = h("div", { class: "cand-grid" });
    state.candidates.forEach((c) => grid.appendChild(candCard(c)));
    root.appendChild(grid);
  }

  function candCard(c) {
    const p = state.project;
    const chosen = p.narrative.chosen && p.narrative.chosen.id === c.id;

    const titleEl = c.own
      ? h("input", { type: "text", value: c.title, oninput: (e) => { c.title = e.target.value; scheduleSave(); } })
      : h("h3", {}, c.title);
    const pitchEl = c.own
      ? h("textarea", { placeholder: "Describe the analogy…", oninput: (e) => { c.pitch = e.target.value; scheduleSave(); } })
      : h("p", { class: "pitch" }, c.pitch);
    if (c.own) pitchEl.value = c.pitch || "";

    const kids = [titleEl, pitchEl];

    if (c.mapping && c.mapping.length) {
      const table = h(
        "table",
        {},
        h("tr", {}, h("th", {}, "In the analogy"), h("th", {}, "In reality"), h("th", {}, "Establishes")),
        ...c.mapping.map((row) =>
          h("tr", {}, h("td", {}, row[0] || ""), h("td", {}, row[1] || ""), h("td", {}, row[2] || "")),
        ),
      );
      kids.push(table);
    }
    if (c.breaksDown) kids.push(h("p", { class: "breaks" }, "Weakness: " + c.breaksDown));

    kids.push(
      h(
        "div",
        { class: "cand-actions" },
        h(
          "button",
          { class: "btn btn-accent btn-sm", onclick: () => chooseAnalogy(c) },
          chosen ? "✓ Chosen — continue" : "Use this analogy",
        ),
        !c.own &&
          h("button", { class: "btn btn-sm", onclick: (e) => refineCandidate(c, e.target) }, "Refine…"),
      ),
    );

    return h("div", { class: "cand" + (chosen ? " chosen" : "") }, ...kids);
  }

  async function refineCandidate(c, btn) {
    const instruction = prompt("How should this analogy change?");
    if (!instruction) return;
    busy(btn, true, "Refining…");
    setActivity("Refining the analogy…");
    try {
      const { candidate } = await api("/api/llm/refine-analogy", {
        method: "POST",
        body: withLlm({ subject: state.project.subject, candidate: c, instruction }),
      });
      const idx = state.candidates.findIndex((x) => x.id === c.id);
      candidate.id = c.id;
      state.candidates[idx] = candidate;
      state.project.narrative.candidates = state.candidates;
      if (state.project.narrative.chosen?.id === c.id)
        state.project.narrative.chosen = candidate;
      scheduleSave();
      renderCandidates($("#cand-wrap"));
    } catch (err) {
      toast(err.message, true);
    } finally {
      clearActivity();
      busy(btn, false, "Refine…");
    }
  }

  function resetStoryboard() {
    const sb = state.project.storyboard;
    sb.title = "";
    sb.subtitle = "";
    sb.cast = [];
    sb.chapters = [];
    sb.beats = [];
    sb.glossary = [];
  }

  function chooseAnalogy(c) {
    const prev = state.project.narrative.chosen;
    const changed = !prev || prev.id !== c.id || prev.title !== c.title;
    const hasWork =
      (state.project.storyboard.beats || []).length > 0 ||
      (state.project.storyboard.chapters || []).length > 0;
    if (changed && hasWork) {
      if (
        !confirm(
          "Changing the analogy will clear the current storyboard — scenes, art, cast and glossary — so it can be rebuilt from the new analogy. Continue?",
        )
      )
        return;
    }
    state.project.narrative.chosen = JSON.parse(JSON.stringify(c));
    if (changed) resetStoryboard();
    scheduleSave();
    goPhase("storyboard");
  }

  // ===========================================================================
  // PHASE 2 — STORYBOARD
  // ===========================================================================
  function renderAnalogyReview(root) {
    const chosen = state.project.narrative.chosen;
    if (!Array.isArray(chosen.mapping)) chosen.mapping = [];

    const card = h("div", { class: "card", style: "max-width:880px" });
    card.appendChild(h("h2", {}, "Review your analogy"));
    card.appendChild(
      h("p", { class: "muted", style: "margin-top:-6px" },
        "Confirm how the analogy maps to the real system before generating scenes. Getting this right keeps the story faithful — e.g. note when one character plays several roles rather than being split into separate people."),
    );
    card.appendChild(h("h3", { style: "margin:6px 0 2px" }, chosen.title || "Untitled analogy"));

    const pitch = h("textarea", { oninput: (e) => { chosen.pitch = e.target.value; scheduleSave(); } });
    pitch.value = chosen.pitch || "";
    card.appendChild(h("label", { class: "field" }, h("span", {}, "Analogy description"), pitch));

    card.appendChild(
      h("div", { class: "row", style: "justify-content:space-between;align-items:center" },
        h("span", { style: "font-weight:600;font-size:13px" }, "Mapping — analogy → real system"),
        canFeedback() &&
          h("button", { class: "btn btn-sm", icon: "sparkle", onclick: (e) => analyzeAnalogy(e.target) }, chosen.mapping.length ? "Re-analyze" : "Analyze my analogy"),
      ),
    );

    const mapWrap = h("div", { class: "map-editor" });
    const mapInput = (row, idx) =>
      h("input", { type: "text", value: row[idx] || "", oninput: (e) => { row[idx] = e.target.value; scheduleSave(); } });
    if (chosen.mapping.length) {
      mapWrap.appendChild(h("div", { class: "map-row map-head" }, h("span", {}, "In the analogy"), h("span", {}, "In the real system"), h("span", {}, "Establishes"), h("span", {})));
      chosen.mapping.forEach((row, i) => {
        if (!Array.isArray(row)) return;
        mapWrap.appendChild(
          h("div", { class: "map-row" },
            mapInput(row, 0), mapInput(row, 1), mapInput(row, 2),
            h("button", { class: "btn btn-sm btn-danger", onclick: () => { chosen.mapping.splice(i, 1); scheduleSave(); renderEditor(); } }, "×"),
          ),
        );
      });
    } else {
      mapWrap.appendChild(h("p", { class: "muted", style: "font-size:13px" }, "No mapping yet. Click “Analyze my analogy” to have the model propose one (and flag any element that represents several things), or add rows manually."));
    }
    card.appendChild(mapWrap);
    card.appendChild(h("button", { class: "btn btn-sm", onclick: () => { chosen.mapping.push(["", "", ""]); scheduleSave(); renderEditor(); } }, "+ Add mapping row"));

    const notes = h("textarea", {
      placeholder: "The single point of the analogy, and anything to preserve — e.g. “It's the SAME person who buys, rents, or hires a car depending on the situation; don't split them into different people.”",
      oninput: (e) => { chosen.notes = e.target.value; scheduleSave(); },
    });
    notes.value = chosen.notes || "";
    card.appendChild(h("label", { class: "field", style: "margin-top:14px" }, h("span", {}, "The point & notes to preserve"), notes));

    // Format selection — don't lock everyone into the full multi-chapter shape.
    if (!state.project.format) state.project.format = "story";
    card.appendChild(h("h3", { style: "margin:16px 0 4px" }, "Format"));
    const fmtRow = h("div", { class: "format-row" });
    const FORMATS = [
      ["story", "Full story", "Narrated, multi-chapter, several scenes."],
      ["quick", "Quick explainer", "Just the essentials — a few simple scenes."],
      ["diagram", "Whiteboard diagram", "One diagram drawn step by step, with a talk track."],
    ];
    FORMATS.forEach(([key, label, desc]) => {
      const sel = state.project.format === key;
      fmtRow.appendChild(
        h("button", { class: "format-card" + (sel ? " sel" : ""), onclick: () => { state.project.format = key; scheduleSave(); renderEditor(); } },
          h("div", { class: "fmt-label" }, label),
          h("div", { class: "fmt-desc" }, desc)),
      );
    });
    card.appendChild(fmtRow);
    if (canFeedback())
      card.appendChild(h("button", { class: "btn btn-sm", icon: "sparkle", style: "margin-top:8px", onclick: (e) => suggestFormat(e.target) }, "Suggest a format"));

    card.appendChild(
      h("div", { class: "row", style: "margin-top:16px" },
        h("button", { class: "btn btn-primary", icon: "sparkle", onclick: (e) => generateStoryboard(e.target) }, "Generate storyboard"),
        h("button", { class: "btn", onclick: () => goPhase("narrative") }, "← Back to narrative"),
      ),
    );
    root.appendChild(card);
  }

  async function suggestFormat(btn) {
    busy(btn, true, "Thinking…");
    setActivity("Suggesting a format…");
    try {
      const r = await api("/api/llm/suggest-format", {
        method: "POST",
        body: withLlm({ subject: state.project.subject, chosen: state.project.narrative.chosen }),
      });
      state.project.format = ["story", "quick", "diagram"].includes(r.format) ? r.format : "story";
      scheduleSave();
      const label = { story: "Full story", quick: "Quick explainer", diagram: "Whiteboard diagram" }[state.project.format];
      toast(`Suggested: ${label}${r.reason ? " — " + r.reason : ""}`);
    } catch (err) {
      toast(err.message, true);
    } finally {
      clearActivity();
      busy(btn, false, "✦ Suggest a format");
      renderEditor();
    }
  }

  async function analyzeAnalogy(btn) {
    const chosen = state.project.narrative.chosen;
    busy(btn, true, "Analyzing…");
    setActivity("Analyzing the analogy…");
    try {
      const r = await api("/api/llm/analyze-analogy", {
        method: "POST",
        body: withLlm({ subject: state.project.subject, candidate: chosen }),
      });
      if (Array.isArray(r.mapping) && r.mapping.length) chosen.mapping = r.mapping;
      if (r.notes && !(chosen.notes || "").trim()) chosen.notes = r.notes;
      scheduleSave();
      toast("Analogy analyzed — review the mapping and the point");
    } catch (err) {
      toast(err.message, true);
    } finally {
      clearActivity();
      busy(btn, false, "✦ Analyze my analogy");
      renderEditor();
    }
  }

  function renderStoryboard(root) {
    const p = state.project;
    const sb = p.storyboard;
    if (!Array.isArray(sb.cast)) sb.cast = [];

    if (!p.narrative.chosen) {
      root.appendChild(
        h("div", { class: "card" }, h("p", {}, "Choose an analogy first."), h("button", { class: "btn btn-primary", onclick: () => goPhase("narrative") }, "← Back to narrative")),
      );
      return;
    }

    if (!sb.beats.length) {
      renderAnalogyReview(root);
      return;
    }

    if (sb.mode === "diagram") {
      renderDiagramEditor(root);
      return;
    }

    const layout = h("div", { class: "sb-layout" });
    const left = h("div", {});
    const right = h(
      "div",
      { class: "preview-pane" },
      h(
        "div",
        { class: "row", style: "margin-bottom:8px" },
        h("h2", { style: "margin:0" }, "Live preview"),
        h("div", { class: "spacer" }),
        h("button", { class: "btn btn-sm", icon: "restart", onclick: refreshPreview }, "Refresh"),
      ),
      h("div", { class: "preview-host", id: "preview-host" }),
    );
    layout.appendChild(left);
    layout.appendChild(right);
    root.appendChild(layout);

    // Prominent top action: draw the art for every scene at once.
    const remaining = sb.beats.filter((b) => !b.svg).length;
    left.appendChild(
      h(
        "div",
        { class: "sb-actionbar" },
        h(
          "button",
          { class: "btn btn-accent", icon: "sparkle", onclick: () => drawAllScenes() },
          remaining ? `Draw all scenes (${remaining} to draw)` : "Redraw all scenes",
        ),
        canFeedback() &&
          h("button", { class: "btn", icon: "checkDoc", onclick: () => factCheckAll() }, "Fact-check all"),
        canFeedback() &&
          h("button", { class: "btn", icon: "board", onclick: () => simplicityCheckAll() }, "Simplicity all"),
        h(
          "span",
          { class: "muted", style: "font-size:13px" },
          remaining
            ? `${remaining} scene${remaining === 1 ? "" : "s"} still need art`
            : "All scenes have art",
        ),
      ),
    );

    // Title / subtitle
    left.appendChild(
      h(
        "div",
        { class: "card", style: "margin-bottom:18px" },
        labeledInput("Story title", sb.title, (v) => { sb.title = v; scheduleSave(); }),
        labeledInput("Subtitle", sb.subtitle, (v) => { sb.subtitle = v; scheduleSave(); }),
      ),
    );

    // Cast of recurring characters
    left.appendChild(renderCastEditor());

    // Chapters + beats, grouped
    left.appendChild(h("h2", {}, "Scenes"));
    sb.chapters.forEach((ch) => left.appendChild(renderChapterGroup(ch)));

    left.appendChild(
      h(
        "div",
        { class: "row", style: "margin:8px 0 24px" },
        h("button", { class: "btn btn-sm", onclick: addBeat }, "+ Add scene"),
        h("button", { class: "btn btn-sm", onclick: addChapter }, "+ Add chapter"),
        h("button", { class: "btn btn-sm", onclick: (e) => generateStoryboard(e.target, true) }, "↻ Regenerate all"),
      ),
    );

    // Glossary
    left.appendChild(renderGlossaryEditor());

    // Approve
    left.appendChild(
      h(
        "div",
        { class: "row", style: "margin-top:20px" },
        h("button", { class: "btn btn-primary", icon: "check", onclick: () => goPhase("built") }, "Approve & build"),
      ),
    );

    refreshPreview();
  }

  function labeledInput(label, value, onchange, textarea) {
    const input = textarea
      ? h("textarea", { oninput: (e) => onchange(e.target.value) })
      : h("input", { type: "text", value: value || "", oninput: (e) => onchange(e.target.value) });
    if (textarea) input.value = value || "";
    return h("label", { class: "field" }, h("span", {}, label), input);
  }

  function renderChapterGroup(ch) {
    const sb = state.project.storyboard;
    const beats = sb.beats.filter((b) => b.chapterId === ch.id);
    const details = h("details", { class: "chapter-group", open: true });
    details.appendChild(
      h("summary", {}, `▸ ${ch.label || ch.id} (${beats.length})`),
    );

    details.appendChild(
      h(
        "div",
        { class: "chapter-edit" },
        labeledInput("Chapter label", ch.label, (v) => { ch.label = v; scheduleSave(); refreshPreview(); }),
        labeledInput("Question this chapter answers", ch.question, (v) => { ch.question = v; scheduleSave(); refreshPreview(); }),
        labeledInput("Technical title", ch.technicalTitle, (v) => { ch.technicalTitle = v; scheduleSave(); refreshPreview(); }),
        labeledInput("Technical note", ch.technicalNote, (v) => { ch.technicalNote = v; scheduleSave(); refreshPreview(); }, true),
        h("div", { class: "row" }, h("button", { class: "btn btn-sm btn-danger", onclick: () => deleteChapter(ch) }, "Delete chapter")),
      ),
    );

    beats.forEach((b) => details.appendChild(renderBeat(b)));
    return details;
  }

  function renderBeat(b) {
    const p = state.project;
    const sb = p.storyboard;
    const idx = sb.beats.indexOf(b);

    const thumb = h("div", { class: "thumb", "data-beat-id": b.id });
    if (state.drawing.has(b.id)) {
      thumb.innerHTML = '<div class="ph"><span class="thumb-spin"></span></div>';
    } else if (b.svg) {
      thumb.innerHTML = b.svg;
      thumb.classList.add("clickable");
      thumb.title = "Click to expand";
      thumb.appendChild(h("span", { class: "thumb-expand" }, "⤢"));
      thumb.addEventListener("click", () => openScenePreview(b));
    } else {
      thumb.appendChild(h("div", { class: "ph" }, b.artNote || "No art yet"));
    }

    const chapterSel = h(
      "select",
      { onchange: (e) => { b.chapterId = e.target.value; scheduleSave(); renderEditor(); } },
      ...sb.chapters.map((c) => {
        const o = h("option", { value: c.id }, c.label || c.id);
        if (c.id === b.chapterId) o.selected = true;
        return o;
      }),
    );

    const fields = h(
      "div",
      { class: "caption-row" },
      inlineInput("Scene title", b.title, (v) => { b.title = v; }),
      inlineInput("Caption line 1", b.captionOne, (v) => { b.captionOne = v; delete state.factCheck[b.id]; delete state.simplicity[b.id]; }),
      inlineInput("Caption line 2", b.captionTwo, (v) => { b.captionTwo = v; delete state.factCheck[b.id]; delete state.simplicity[b.id]; }),
      inlineInput("Takeaway", b.takeaway, (v) => { b.takeaway = v; delete state.factCheck[b.id]; delete state.simplicity[b.id]; }),
      inlineInput("Art note (what the scene shows)", b.artNote, (v) => { b.artNote = v; }, true),
      h("div", { class: "row", style: "font-size:13px" }, h("span", { class: "muted" }, "Chapter:"), chapterSel),
      h(
        "div",
        { class: "beat-actions" },
        h("button", { class: "btn btn-sm btn-accent", onclick: (e) => regenArt(b, e.target, thumb) }, b.svg ? "↻ Art" : "✎ Draw art"),
        b.svg && h("button", { class: "btn btn-sm", icon: "expand", onclick: () => openScenePreview(b) }, "Expand"),
        b.svg && h("button", { class: "btn btn-sm", icon: "edit", onclick: () => openMotionEditor(b) }, "Edit motion"),
        b.svg && h("button", { class: "btn btn-sm", icon: "film", onclick: () => openAnimora(b) }, "Motion studio"),
        b.svg && canVisualCheck() &&
          h("button", { class: "btn btn-sm", onclick: (e) => recheckArt(b, e.target, thumb) }, "✓ Re-check"),
        h("button", { class: "btn btn-sm", onclick: (e) => regenCopy(b, e.target) }, "↻ Text"),
        canFeedback() &&
          h("button", { class: "btn btn-sm", onclick: (e) => factCheckBeat(b, e.target) }, "✓ Fact-check"),
        canFeedback() &&
          h("button", { class: "btn btn-sm", onclick: (e) => simplicityCheckBeat(b, e.target) }, "◇ Simplicity"),
        h("button", { class: "btn btn-sm", onclick: () => moveBeat(idx, -1) }, "↑"),
        h("button", { class: "btn btn-sm", onclick: () => moveBeat(idx, 1) }, "↓"),
        h("button", { class: "btn btn-sm btn-danger", onclick: () => deleteBeat(b) }, "Delete"),
      ),
    );

    if (b._lastCritique) {
      fields.appendChild(
        h("div", { class: "beat-critique" }, h("strong", {}, "Animation check: "), b._lastCritique),
      );
    }

    appendReviewChips(fields, b);

    // Non-destructive proposed art revision (from Re-check): show before/after.
    const pend = state.pendingArt[b.id];
    if (pend) {
      const before = h("div", { class: "art-propose-cell" }, h("span", { class: "art-propose-label" }, "Current"));
      before.insertAdjacentHTML("beforeend", b.svg || "");
      const after = h("div", { class: "art-propose-cell" }, h("span", { class: "art-propose-label" }, "Proposed"));
      after.insertAdjacentHTML("beforeend", pend.svg || "");
      fields.appendChild(
        h(
          "div",
          { class: "art-propose" },
          h("div", { class: "art-propose-note" }, h("strong", {}, "Proposed change: "), pend.critique),
          h("div", { class: "art-propose-pair" }, before, after),
          h(
            "div",
            { class: "row", style: "margin-top:8px" },
            h("button", { class: "btn btn-sm btn-accent", onclick: () => applyArtProposal(b) }, "Apply change"),
            h("button", { class: "btn btn-sm", onclick: () => discardArtProposal(b) }, "Keep original"),
          ),
        ),
      );
    }

    // Ask AI to change this scene — free-text design/motion edits via the model.
    if (b.svg && canFeedback()) {
      const ta = h("textarea", {
        class: "feedback-input",
        placeholder:
          "Describe a change — e.g. “make the character look more cartoonish”, “use warmer colours”, “add a wagging tail”, “open the door more slowly”",
        oninput: (e) => {
          state.feedback[b.id] = e.target.value;
        },
      });
      ta.value = state.feedback[b.id] || "";
      fields.appendChild(
        h(
          "div",
          { class: "feedback-box" },
          h("div", { class: "feedback-label", icon: "sparkle" }, "Ask AI to change this scene"),
          ta,
          h(
            "div",
            { class: "row" },
            h("button", { class: "btn btn-sm btn-accent", icon: "sparkle", onclick: (e) => applyFeedback(b, e.target, thumb) }, "Apply with AI"),
          ),
        ),
      );
    }

    return h("div", { class: "beat" }, thumb, fields);
  }

  function inlineInput(label, value, onchange, textarea) {
    const input = textarea
      ? h("textarea", { placeholder: label, oninput: (e) => { onchange(e.target.value); scheduleSave(); } })
      : h("input", { type: "text", placeholder: label, value: value || "", oninput: (e) => { onchange(e.target.value); scheduleSave(); } });
    if (textarea) input.value = value || "";
    // Refresh preview on blur to avoid thrashing while typing.
    input.addEventListener("blur", refreshPreview);
    return input;
  }

  // -- storyboard mutations --
  // In diagram mode, keep the SVG's <g data-step> groups aligned with beat order.
  // `mutate(svg, groups)` mutates the parsed SVG; afterwards data-step numbers are
  // renumbered 1..N in document order to match the beats.
  function withDiagramSvg(mutate) {
    const sb = state.project.storyboard;
    if (sb.mode !== "diagram" || !sb.diagramSvg) return;
    try {
      const doc = new DOMParser().parseFromString(sb.diagramSvg, "image/svg+xml");
      const svg = doc.querySelector("svg");
      if (!svg || doc.querySelector("parsererror")) return;
      const groups = Array.from(svg.querySelectorAll("[data-step]"));
      mutate(svg, groups);
      Array.from(svg.querySelectorAll("[data-step]")).forEach((g, i) => g.setAttribute("data-step", String(i + 1)));
      sb.diagramSvg = new XMLSerializer().serializeToString(svg);
    } catch {
      /* leave diagram as-is on any parse issue */
    }
  }

  function addBeat() {
    const sb = state.project.storyboard;
    if (sb.mode === "diagram") {
      sb.beats.push({ id: "step-" + Date.now(), chapterId: sb.chapters[0]?.id || "diagram", title: "New step", captionOne: "", captionTwo: "", takeaway: "", svg: "" });
      // New whiteboard steps start as an empty (narration-only) group.
      withDiagramSvg((svg) => { const g = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "g"); g.setAttribute("data-step", "x"); svg.appendChild(g); });
      scheduleSave();
      renderEditor();
      return;
    }
    const chId = sb.chapters[0]?.id || "";
    sb.beats.push({
      id: "beat-" + Date.now(),
      chapterId: chId,
      title: "New scene",
      captionOne: "",
      captionTwo: "",
      takeaway: "",
      artNote: "",
      svg: "",
    });
    scheduleSave();
    renderEditor();
  }
  function deleteBeat(b) {
    if (!confirm("Delete this scene?")) return;
    const sb = state.project.storyboard;
    const idx = sb.beats.indexOf(b);
    sb.beats = sb.beats.filter((x) => x !== b);
    if (idx >= 0) withDiagramSvg((svg, groups) => { if (groups[idx]) groups[idx].remove(); });
    scheduleSave();
    renderEditor();
  }
  function moveBeat(idx, dir) {
    const sb = state.project.storyboard;
    const j = idx + dir;
    if (j < 0 || j >= sb.beats.length) return;
    const [item] = sb.beats.splice(idx, 1);
    sb.beats.splice(j, 0, item);
    withDiagramSvg((svg, groups) => {
      const a = groups[idx], b = groups[j];
      if (a && b) {
        const marker = svg.ownerDocument.createComment("");
        a.parentNode.replaceChild(marker, a);
        b.parentNode.replaceChild(a, b);
        marker.parentNode.replaceChild(b, marker);
      }
    });
    scheduleSave();
    renderEditor();
  }
  function addChapter() {
    const sb = state.project.storyboard;
    sb.chapters.push({
      id: "ch-" + Date.now(),
      label: "New chapter",
      question: "",
      technicalTitle: "",
      technicalNote: "",
      sources: [],
    });
    scheduleSave();
    renderEditor();
  }
  function deleteChapter(ch) {
    const sb = state.project.storyboard;
    if (sb.beats.some((b) => b.chapterId === ch.id)) {
      if (!confirm("This chapter has scenes. Delete the chapter and move its scenes to the first chapter?")) return;
      const fallback = sb.chapters.find((c) => c.id !== ch.id)?.id || "";
      sb.beats.forEach((b) => { if (b.chapterId === ch.id) b.chapterId = fallback; });
    }
    sb.chapters = sb.chapters.filter((c) => c !== ch);
    scheduleSave();
    renderEditor();
  }

  function renderCastEditor() {
    const sb = state.project.storyboard;
    const wrap = h(
      "details",
      { class: "card", style: "margin-bottom:18px" },
      h("summary", { class: "card-summary" }, `Cast — recurring characters (${sb.cast.length})`),
      h("div", { class: "muted", style: "font-size:13px;margin:6px 0 10px" }, "Kept visually consistent across every scene's art. Edit a character's look to change it everywhere you redraw."),
    );
    sb.cast.forEach((c) => {
      const visual = h("textarea", {
        class: "cast-visual",
        placeholder: "Visual description — colours, shape, features (reused for consistent art)",
        oninput: (e) => { c.visual = e.target.value; scheduleSave(); },
      });
      visual.value = c.visual || "";
      wrap.appendChild(
        h(
          "div",
          { class: "cast-item" },
          h(
            "div",
            { class: "row" },
            h("input", { type: "text", value: c.name || "", placeholder: "Name", oninput: (e) => { c.name = e.target.value; scheduleSave(); } }),
            h("input", { type: "text", value: c.role || "", placeholder: "Role (what they represent)", oninput: (e) => { c.role = e.target.value; scheduleSave(); } }),
            h("button", { class: "btn btn-sm btn-danger", onclick: () => { sb.cast = sb.cast.filter((x) => x !== c); scheduleSave(); renderEditor(); } }, "×"),
          ),
          visual,
        ),
      );
    });
    wrap.appendChild(h("button", { class: "btn btn-sm", onclick: () => { sb.cast.push({ name: "", role: "", visual: "" }); scheduleSave(); renderEditor(); } }, "+ Add character"));
    return wrap;
  }

  // Append fact-check + simplicity verdict chips (shared by scene & diagram-step editors).
  function appendReviewChips(fields, b) {
    const fc = state.factCheck[b.id];
    if (fc) {
      const meta = {
        ok: ["fc-ok", "Accurate"],
        minor: ["fc-minor", "Minor issue"],
        wrong: ["fc-wrong", "Likely inaccurate"],
      }[fc.verdict] || ["fc-minor", "Checked"];
      const row = h(
        "div",
        { class: "beat-factcheck " + meta[0] },
        h("span", { class: "fc-chip" }, meta[1]),
        fc.note ? h("span", { class: "fc-note" }, " " + fc.note) : null,
      );
      const actions = h("div", { class: "row", style: "margin-top:6px" });
      if (fc.fix) actions.appendChild(h("button", { class: "btn btn-sm btn-accent", onclick: () => applyFactFix(b) }, "Apply suggested fix"));
      actions.appendChild(h("button", { class: "btn btn-sm", onclick: () => { delete state.factCheck[b.id]; renderEditor(); } }, "Dismiss"));
      row.appendChild(actions);
      fields.appendChild(row);
    }

    const sc = state.simplicity[b.id];
    if (sc) {
      const meta = { ok: ["fc-ok", "Clear"], busy: ["fc-minor", "Too busy"] }[sc.verdict] || ["fc-minor", "Checked"];
      const row = h(
        "div",
        { class: "beat-factcheck " + meta[0] },
        h("span", { class: "fc-chip" }, meta[1]),
        sc.note ? h("span", { class: "fc-note" }, " " + sc.note) : null,
      );
      const actions = h("div", { class: "row", style: "margin-top:6px" });
      if (sc.fix) actions.appendChild(h("button", { class: "btn btn-sm btn-accent", onclick: () => applySimplicityFix(b) }, "Apply simpler wording"));
      if (sc.artAdvice && b.svg) actions.appendChild(h("button", { class: "btn btn-sm", onclick: (e) => simplifyArt(b, sc.artAdvice, e.target) }, "Simplify art"));
      actions.appendChild(h("button", { class: "btn btn-sm", onclick: () => { delete state.simplicity[b.id]; renderEditor(); } }, "Dismiss"));
      row.appendChild(actions);
      fields.appendChild(row);
    }
  }

  // Inspect the ACTUAL cumulative diagram, step by step (the whiteboard test).
  function analyzeDiagram(sb, maxBoxes, maxWords) {
    const out = { steps: [], finalBoxes: 0, finalWords: 0, finalLabels: 0, warnings: [] };
    if (!sb.diagramSvg) return out;
    let doc;
    try {
      doc = new DOMParser().parseFromString(sb.diagramSvg, "image/svg+xml");
    } catch {
      return out;
    }
    const svg = doc.querySelector("svg");
    if (!svg || doc.querySelector("parsererror")) return out;
    const vb = (svg.getAttribute("viewBox") || "0 0 1280 720").split(/\s+/).map(Number);
    const area = (vb[2] || 1280) * (vb[3] || 720);
    const isBg = (r) => {
      const w = +r.getAttribute("width") || 0;
      const hgt = +r.getAttribute("height") || 0;
      return w * hgt > area * 0.6; // full-canvas background rect
    };
    const wordCount = (els) => els.reduce((s, t) => s + (t.textContent || "").trim().split(/\s+/).filter(Boolean).length, 0);
    const groups = Array.from(svg.querySelectorAll("[data-step]")).sort(
      (a, b) => (+a.getAttribute("data-step") || 0) - (+b.getAttribute("data-step") || 0),
    );
    groups.forEach((g, idx) => {
      const rects = Array.from(g.querySelectorAll("rect")).filter((r) => !isBg(r));
      const texts = Array.from(g.querySelectorAll("text"));
      out.finalBoxes += rects.length;
      out.finalLabels += texts.length;
      out.finalWords += wordCount(texts);
      const beat = sb.beats[idx];
      const addsContent = rects.length + texts.length > 0;
      const narrated = beat && ((beat.captionOne || "").trim() || (beat.captionTwo || "").trim());
      const w = [];
      if (addsContent && beat && !narrated) w.push("reveals content but has no narration");
      out.steps.push({ step: idx + 1, title: beat ? beat.title : "", boxes: rects.length, words: wordCount(texts), warnings: w });
    });
    if (out.finalBoxes > maxBoxes) out.warnings.push(`${out.finalBoxes} boxes — over the ${maxBoxes}-box whiteboard limit`);
    if (out.finalWords > maxWords) out.warnings.push(`${out.finalWords} label words — over the ${maxWords}-word limit`);
    return out;
  }

  function renderWhiteboardCheck(sb) {
    const card = h("details", { class: "card", style: "margin-bottom:18px" });
    card.appendChild(h("summary", { class: "card-summary" }, "Whiteboard test"));
    card.appendChild(h("div", { class: "muted", style: "font-size:13px;margin:6px 0 10px" }, "Inspects the actual diagram as it builds. Keep it glanceable — few boxes, few words, every step narrated."));
    const boxesIn = h("input", { type: "number", min: "1", value: String(state.wb.boxes), style: "width:70px", oninput: (e) => { state.wb.boxes = Math.max(1, +e.target.value || 6); renderEditor(); } });
    const wordsIn = h("input", { type: "number", min: "1", value: String(state.wb.words), style: "width:70px", oninput: (e) => { state.wb.words = Math.max(1, +e.target.value || 8); renderEditor(); } });
    card.appendChild(
      h("div", { class: "row", style: "gap:16px;margin-bottom:10px" },
        h("label", { style: "font-size:12px" }, "Max boxes ", boxesIn),
        h("label", { style: "font-size:12px" }, "Max label words ", wordsIn),
      ),
    );
    const a = analyzeDiagram(sb, state.wb.boxes, state.wb.words);
    const okBoxes = a.finalBoxes <= state.wb.boxes;
    const okWords = a.finalWords <= state.wb.words;
    card.appendChild(
      h("div", { class: "metrics-row" },
        h("div", { class: "metric " + (okBoxes ? "ok" : "warn") }, h("b", {}, String(a.finalBoxes)), " boxes"),
        h("div", { class: "metric " + (okWords ? "ok" : "warn") }, h("b", {}, String(a.finalWords)), " label words"),
        h("div", { class: "metric" }, h("b", {}, String(a.steps.length)), " steps"),
      ),
    );
    const flagged = a.steps.filter((s) => s.warnings.length);
    if (a.warnings.length || flagged.length) {
      const ul = h("ul", { class: "wb-warnings" });
      a.warnings.forEach((w) => ul.appendChild(h("li", {}, w)));
      flagged.forEach((s) => ul.appendChild(h("li", {}, `Step ${s.step} (${s.title || "untitled"}): ${s.warnings.join("; ")}`)));
      card.appendChild(ul);
    } else {
      card.appendChild(h("div", { class: "muted", style: "font-size:13px" }, "✓ Passes the whiteboard test at these thresholds."));
    }
    return card;
  }

  // Hide the diagram and prompt the author (or a colleague) to recall it.
  function toggleRecall() {
    const host = $("#preview-host");
    if (!host) return;
    const existing = host.querySelector(".recall-overlay");
    if (existing) {
      existing.remove();
      return;
    }
    const ov = h(
      "div",
      { class: "recall-overlay" },
      h("strong", {}, "Can you redraw it from memory?"),
      h("p", {}, "Which steps did you see? What connected them?"),
      h("button", { class: "btn btn-sm", onclick: () => ov.remove() }, "Show the diagram"),
    );
    host.appendChild(ov);
  }

  // ---- Diagram (whiteboard) editor ------------------------------------------
  function renderDiagramEditor(root) {
    const p = state.project;
    const sb = p.storyboard;
    const layout = h("div", { class: "sb-layout" });
    const left = h("div", {});
    const right = h(
      "div",
      { class: "preview-pane" },
      h("div", { class: "row", style: "margin-bottom:8px" },
        h("h2", { style: "margin:0" }, "Live preview"),
        h("div", { class: "spacer" }),
        h("button", { class: "btn btn-sm", icon: "search", onclick: toggleRecall }, "Test recall"),
        h("button", { class: "btn btn-sm", icon: "restart", onclick: refreshPreview }, "Refresh")),
      h("div", { class: "preview-host", id: "preview-host" }),
    );
    layout.appendChild(left);
    layout.appendChild(right);
    root.appendChild(layout);

    left.appendChild(
      h("div", { class: "sb-actionbar" },
        h("button", { class: "btn btn-accent", icon: "restart", onclick: (e) => generateStoryboard(e.target, true) }, "Regenerate diagram"),
        canFeedback() && h("button", { class: "btn", icon: "checkDoc", onclick: () => factCheckAll() }, "Fact-check all"),
        canFeedback() && h("button", { class: "btn", icon: "board", onclick: () => simplicityCheckAll() }, "Simplicity all"),
        h("span", { class: "muted", style: "font-size:13px" }, `${sb.beats.length} step${sb.beats.length === 1 ? "" : "s"} · a diagram drawn in sequence`),
      ),
    );

    left.appendChild(
      h("div", { class: "card", style: "margin-bottom:18px" },
        labeledInput("Title", sb.title, (v) => { sb.title = v; scheduleSave(); }),
        labeledInput("Subtitle", sb.subtitle, (v) => { sb.subtitle = v; scheduleSave(); }),
      ),
    );

    left.appendChild(renderWhiteboardCheck(sb));

    left.appendChild(h("h2", {}, "Steps (revealed in order)"));
    sb.beats.forEach((b, idx) => left.appendChild(renderDiagramStep(b, idx)));
    left.appendChild(
      h("div", { class: "row", style: "margin:8px 0 20px" },
        h("button", { class: "btn btn-sm", onclick: () => addBeat() }, "+ Add step"),
      ),
    );

    left.appendChild(renderGlossaryEditor());
    left.appendChild(
      h("div", { class: "row", style: "margin-top:20px" },
        h("button", { class: "btn btn-primary", icon: "check", onclick: () => goPhase("built") }, "Approve & build"),
      ),
    );
    refreshPreview();
  }

  function renderDiagramStep(b, idx) {
    const card = h("div", { class: "card", style: "margin-bottom:10px" });
    card.appendChild(inlineInput("Step title", b.title, (v) => { b.title = v; }));
    card.appendChild(inlineInput("Caption line 1", b.captionOne, (v) => { b.captionOne = v; delete state.factCheck[b.id]; delete state.simplicity[b.id]; }));
    card.appendChild(inlineInput("Caption line 2", b.captionTwo, (v) => { b.captionTwo = v; delete state.factCheck[b.id]; delete state.simplicity[b.id]; }));
    card.appendChild(inlineInput("Takeaway", b.takeaway, (v) => { b.takeaway = v; delete state.factCheck[b.id]; delete state.simplicity[b.id]; }));
    card.appendChild(
      h("div", { class: "beat-actions" },
        h("button", { class: "btn btn-sm", onclick: (e) => regenCopy(b, e.target) }, "↻ Text"),
        canFeedback() && h("button", { class: "btn btn-sm", onclick: (e) => factCheckBeat(b, e.target) }, "✓ Fact-check"),
        canFeedback() && h("button", { class: "btn btn-sm", onclick: (e) => simplicityCheckBeat(b, e.target) }, "◇ Simplicity"),
        h("button", { class: "btn btn-sm", onclick: () => moveBeat(idx, -1) }, "↑"),
        h("button", { class: "btn btn-sm", onclick: () => moveBeat(idx, 1) }, "↓"),
        h("button", { class: "btn btn-sm btn-danger", onclick: () => deleteBeat(b) }, "Delete"),
      ),
    );
    appendReviewChips(card, b);
    return card;
  }

  function renderGlossaryEditor() {
    const sb = state.project.storyboard;
    const wrap = h("div", { class: "card", style: "margin-top:20px" }, h("h2", {}, "Glossary"));
    sb.glossary.forEach((g) => {
      wrap.appendChild(
        h(
          "div",
          { class: "gloss-item" },
          h("input", { type: "text", value: g.term, placeholder: "Term", oninput: (e) => { g.term = e.target.value; scheduleSave(); } }),
          h("input", { type: "text", value: g.def, placeholder: "Definition", oninput: (e) => { g.def = e.target.value; scheduleSave(); } }),
          h("button", { class: "btn btn-sm btn-danger", onclick: () => { sb.glossary = sb.glossary.filter((x) => x !== g); scheduleSave(); renderEditor(); } }, "×"),
        ),
      );
    });
    wrap.appendChild(h("button", { class: "btn btn-sm", onclick: () => { sb.glossary.push({ term: "", def: "" }); scheduleSave(); renderEditor(); } }, "+ Add term"));
    return wrap;
  }

  async function generateStoryboard(btn, regen) {
    const p = state.project;
    if (regen && !confirm("Regenerate the whole storyboard? This replaces all scenes and loses current art.")) return;
    busy(btn, true, "Generating…");
    setActivity(p.format === "diagram" ? "Designing the whiteboard diagram…" : "Designing the storyboard…");
    try {
      if (p.format === "diagram") {
        const d = await api("/api/llm/diagram", {
          method: "POST",
          body: withLlm({ subject: p.subject, chosen: p.narrative.chosen }),
        });
        p.storyboard.mode = "diagram";
        p.storyboard.title = d.title || p.storyboard.title || p.name;
        p.storyboard.subtitle = d.subtitle || "";
        p.storyboard.diagramSvg = d.svg;
        p.storyboard.cast = [];
        p.storyboard.chapters = [{ id: "diagram", label: "The walkthrough", question: "", technicalTitle: "", technicalNote: "", sources: [] }];
        p.storyboard.beats = (d.steps || []).map((s, i) => ({ id: "step-" + i, chapterId: "diagram", title: s.title, captionOne: s.captionOne, captionTwo: s.captionTwo, takeaway: s.takeaway, svg: "" }));
        p.storyboard.glossary = d.glossary || [];
        scheduleSave();
        renderEditor();
        toast("Diagram generated");
        return;
      }
      p.storyboard.mode = "story";
      p.storyboard.diagramSvg = "";
      const { storyboard } = await api("/api/llm/storyboard", {
        method: "POST",
        body: withLlm({ subject: p.subject, chosen: p.narrative.chosen, format: p.format || "story" }),
      });
      p.storyboard.title = storyboard.title || p.storyboard.title;
      p.storyboard.subtitle = storyboard.subtitle || p.storyboard.subtitle;
      p.storyboard.cast = storyboard.cast || [];
      p.storyboard.chapters = storyboard.chapters;
      p.storyboard.beats = storyboard.beats;
      p.storyboard.glossary = storyboard.glossary;
      scheduleSave();
      renderEditor();
      toast("Storyboard generated — now draw the scene art");
    } catch (err) {
      toast(err.message, true);
    } finally {
      clearActivity();
      busy(btn, false, "Generate storyboard");
    }
  }

  function apiRefine(b, feedback) {
    return api("/api/llm/refine-art", {
      method: "POST",
      body: withLlm({
        subject: state.project.subject,
        chosen: state.project.narrative.chosen,
        beat: b,
        feedback: feedback || "",
        cast: state.project.storyboard.cast || [],
      }),
    });
  }

  async function regenArt(b, btn, thumb) {
    const twoStep = canVisualCheck();
    busy(btn, true, "Drawing…");
    if (thumb) thumb.innerHTML = '<div class="ph"><span class="thumb-spin"></span></div>';
    beatBusy(b, twoStep ? "Drawing the scene… (step 1 of 2)" : "Drawing the scene…");
    try {
      const { svg } = await api("/api/llm/beat-art", {
        method: "POST",
        body: withLlm({
          subject: state.project.subject,
          chosen: state.project.narrative.chosen,
          beat: b,
          cast: state.project.storyboard.cast || [],
        }),
      });
      b.svg = svg;
      delete state.pendingArt[b.id];
      if (thumb) thumb.innerHTML = svg;
      scheduleSave();
      // Automatically run the visual animation check when a browser is available.
      if (twoStep) {
        busy(btn, true, "Checking…");
        beatStep(b, "Reviewing the animation… (step 2 of 2)");
        try {
          const r = await apiRefine(b, "");
          b.svg = r.svg;
          b._lastCritique = r.critique || "Looks good.";
          if (thumb) thumb.innerHTML = r.svg;
          scheduleSave();
          toast("Scene drawn & auto-checked");
        } catch (e) {
          toast("Scene drawn; auto-check skipped: " + e.message);
        }
      } else {
        toast("Scene drawn");
      }
    } catch (err) {
      if (thumb) thumb.innerHTML = '<div class="ph">' + (b.artNote || "No art yet") + "</div>";
      toast(err.message, true);
    } finally {
      beatClear(b);
      busy(btn, false, b.svg ? "↻ Art" : "✎ Draw art");
      renderEditor();
    }
  }

  async function recheckArt(b, btn) {
    busy(btn, true, "Checking…");
    beatBusy(b, "Reviewing the animation…");
    try {
      const r = await apiRefine(b, "");
      // Non-destructive: propose the change; the author chooses Apply or Keep.
      state.pendingArt[b.id] = { critique: r.critique || "No notable issues found.", svg: r.svg };
      toast("Review ready — Apply or keep the original");
    } catch (err) {
      toast(err.message, true);
    } finally {
      beatClear(b);
      busy(btn, false, "✓ Re-check");
      renderEditor();
    }
  }

  function applyArtProposal(b) {
    const p = state.pendingArt[b.id];
    if (!p) return;
    b.svg = p.svg;
    b._lastCritique = p.critique;
    delete state.pendingArt[b.id];
    scheduleSave();
    refreshPreview();
    renderEditor();
    toast("Applied the proposed change");
  }
  function discardArtProposal(b) {
    delete state.pendingArt[b.id];
    renderEditor();
    toast("Kept the original");
  }

  async function applyFeedback(b, btn) {
    const fb = (state.feedback[b.id] || "").trim();
    if (!fb) return toast("Type some feedback first", true);
    busy(btn, true, "Re-rendering…");
    beatBusy(b, "Applying your feedback…");
    try {
      const r = await apiRefine(b, fb);
      b.svg = r.svg;
      delete state.pendingArt[b.id];
      b._lastCritique = r.critique || "Applied: " + fb;
      state.feedback[b.id] = "";
      scheduleSave();
      toast("Feedback applied");
    } catch (err) {
      toast(err.message, true);
    } finally {
      beatClear(b);
      busy(btn, false, "Apply feedback & re-render");
      renderEditor();
    }
  }

  function openScenePreview(b) {
    if (!b.svg) return;
    const stage = h("div", { class: "scene-modal-stage" });
    stage.innerHTML = b.svg;
    function replay() {
      const s = stage.querySelector("svg");
      if (s && s.setCurrentTime) {
        try { s.setCurrentTime(0); if (s.unpauseAnimations) s.unpauseAnimations(); } catch {}
      }
    }
    const box = h(
      "div",
      { class: "scene-modal-box" },
      h(
        "div",
        { class: "scene-modal-head" },
        h("strong", {}, b.title || "Scene"),
        h(
          "div",
          { class: "row" },
          h("button", { class: "btn btn-sm", onclick: replay }, "↺ Replay"),
          h("button", { class: "btn btn-sm", onclick: close }, "✕ Close"),
        ),
      ),
      stage,
      (b.captionOne || b.captionTwo) &&
        h(
          "div",
          { class: "scene-modal-caps" },
          h("p", { class: "c1" }, b.captionOne || ""),
          b.captionTwo && h("p", { class: "c2" }, b.captionTwo),
        ),
    );
    const modal = h(
      "div",
      { class: "scene-modal", onclick: (e) => { if (e.target === modal) close(); } },
      box,
    );
    function onKey(e) { if (e.key === "Escape") close(); }
    function close() {
      document.removeEventListener("keydown", onKey);
      modal.remove();
    }
    document.addEventListener("keydown", onKey);
    document.body.appendChild(modal);
  }

  // ---- Model settings (choose default vs custom endpoint) -------------------
  function openModelSettings() {
    const cur = state.llm;
    const endpoint = h("input", { type: "text", placeholder: "https://my-gateway.example.com/v1", value: cur?.endpoint || "" });
    const apiKey = h("input", { type: "password", placeholder: "API key (optional for keyless gateways)", value: cur?.apiKey || "" });
    const modelSel = h("select", {}, h("option", { value: "" }, "— connect to list models —"));
    if (cur?.model) {
      const o = h("option", { value: cur.model }, cur.model);
      o.selected = true;
      modelSel.appendChild(o);
    }

    const radioDefault = h("input", { type: "radio", name: "ssc-prov" });
    const radioCustom = h("input", { type: "radio", name: "ssc-prov" });

    async function connect(e) {
      const ep = endpoint.value.trim();
      if (!ep) return toast("Enter an endpoint URL first", true);
      busy(e.target, true, "Connecting…");
      try {
        const { models } = await api("/api/llm/models", {
          method: "POST",
          body: { endpoint: ep, apiKey: apiKey.value.trim() },
        });
        modelSel.innerHTML = "";
        modelSel.appendChild(h("option", { value: "" }, "— pick a model —"));
        models.forEach((m) => modelSel.appendChild(h("option", { value: m }, m)));
        if (cur?.model && models.includes(cur.model)) modelSel.value = cur.model;
        toast(`Found ${models.length} model${models.length === 1 ? "" : "s"}`);
      } catch (err) {
        toast(err.message, true);
      } finally {
        busy(e.target, false, "Connect & list models");
      }
    }

    const customBox = h(
      "div",
      { class: "model-custom" },
      h("label", { class: "field" }, h("span", {}, "Endpoint URL"), endpoint),
      h("label", { class: "field" }, h("span", {}, "API key"), apiKey),
      h("div", { class: "row" }, h("button", { class: "btn btn-sm", onclick: connect }, "Connect & list models")),
      h("label", { class: "field" }, h("span", {}, "Model"), modelSel),
    );

    function setMode(custom) {
      radioCustom.checked = custom;
      radioDefault.checked = !custom;
      customBox.classList.toggle("dim", !custom);
    }
    radioDefault.addEventListener("change", () => setMode(false));
    radioCustom.addEventListener("change", () => setMode(true));

    function save() {
      if (radioCustom.checked) {
        const ep = endpoint.value.trim();
        const md = modelSel.value;
        if (!ep) return toast("Enter an endpoint URL", true);
        if (!md) return toast("Connect and pick a model", true);
        state.llm = { endpoint: ep, apiKey: apiKey.value.trim(), model: md };
      } else {
        if (!state.serverLlm) return toast("No server default is configured — set up a custom endpoint", true);
        state.llm = null;
      }
      saveLlmOverride();
      updateLlmStatus();
      close();
      toast("Model settings saved");
      if (state.project) renderEditor(); // refresh gated buttons
    }

    const box = h(
      "div",
      { class: "modal-box modal-narrow" },
      h("div", { class: "modal-head" }, h("strong", {}, "Model"), h("button", { class: "btn btn-sm", onclick: () => close() }, "✕")),
      h(
        "div",
        { class: "modal-body" },
        h("p", { class: "muted", style: "font-size:13px;margin-top:0" }, "Choose which model generates your stories. Custom credentials stay in this browser tab only — never saved to the server or your project."),
        h("label", { class: "radio-row" }, radioDefault, h("span", {}, state.serverLlm ? "Server default (Claude on Vertex)" : "Server default (not configured)")),
        h("label", { class: "radio-row" }, radioCustom, h("span", {}, "Custom OpenAI-compatible endpoint")),
        customBox,
        h("div", { class: "row", style: "margin-top:16px;justify-content:flex-end" }, h("button", { class: "btn", onclick: () => close() }, "Cancel"), h("button", { class: "btn btn-primary", onclick: save }, "Save")),
      ),
    );
    const modal = h("div", { class: "modal", onclick: (e) => { if (e.target === modal) close(); } }, box);
    function onKey(e) { if (e.key === "Escape") close(); }
    function close() { document.removeEventListener("keydown", onKey); modal.remove(); }
    document.addEventListener("keydown", onKey);
    document.body.appendChild(modal);
    setMode(!!cur);
  }

  // ---- Motion editor (retime a scene's SVG animations) ----------------------
  const SMIL_SEL = "animate,animateTransform,animateMotion,set";
  function animSeconds(v) {
    const m = /^(\d+(?:\.\d*)?|\.\d+)(ms|s)?$/.exec((v || "").trim());
    return m ? Number(m[1]) / (m[2] === "ms" ? 1000 : 1) : NaN;
  }
  // List a scene's animations with timing + whether we can safely retime them.
  function scanAnims(root) {
    return Array.from(root.querySelectorAll(SMIL_SEL)).map((a, i) => {
      const start = a.hasAttribute("begin") ? animSeconds(a.getAttribute("begin")) : 0;
      const dur = animSeconds(a.getAttribute("dur"));
      const rep = a.getAttribute("repeatCount") || "1";
      const loop = rep === "indefinite";
      const ref = a.getAttribute("href") || a.getAttribute("xlink:href");
      const target = ref ? root.querySelector("#" + CSS.escape(ref.slice(1))) : a.parentElement;
      const name =
        a.getAttribute("data-name") ||
        target?.closest("[data-name]")?.getAttribute("data-name") ||
        target?.querySelector(":scope > title")?.textContent ||
        a.getAttribute("id") ||
        (a.localName === "animateTransform" ? a.getAttribute("type") : a.getAttribute("attributeName")) ||
        "Object " + (i + 1);
      const values = (a.getAttribute("values") || "a;b").split(";");
      const ease = a.getAttribute("calcMode") || (a.localName === "animateMotion" ? "paced" : "linear");
      const editable =
        Number.isFinite(start) && Number.isFinite(dur) && dur > 0 && start + dur <= 600 &&
        !a.hasAttribute("end") && !a.hasAttribute("repeatDur") && !a.hasAttribute("min") && !a.hasAttribute("max") &&
        (loop || +rep === 1) &&
        a.localName !== "set" &&
        values.length === 2 &&
        !a.hasAttribute("keyPoints") &&
        (!a.hasAttribute("keyTimes") || /^0\s*;\s*1$/.test(a.getAttribute("keyTimes"))) &&
        ["linear", "spline"].includes(ease);
      return { a, name, start: Number.isFinite(start) ? start : 0, dur: Number.isFinite(dur) ? dur : 0, loop, ease, editable };
    });
  }

  function openMotionEditor(b) {
    if (!b.svg) return toast("Draw the art first", true);
    let sel = -1;
    let playing = false;
    let raf = 0;
    let t = 0;

    const canvas = h("div", { class: "motion-canvas" });
    canvas.innerHTML = b.svg;
    const svg = canvas.querySelector("svg");
    if (!svg || !svg.pauseAnimations) return toast("This scene has no editable SVG.", true);
    try { svg.pauseAnimations(); svg.setCurrentTime(0); } catch {}

    let anims = scanAnims(svg);
    const span = () => Math.max(7, ...anims.map((m) => (m.loop ? m.dur : m.start + m.dur)).filter(Number.isFinite), 0);

    const timeline = h("div", { class: "motion-timeline" });
    const inspector = h("div", { class: "motion-inspector" });
    const clock = h("span", { class: "motion-clock" }, "0.0s");
    const scrub = h("input", { type: "range", min: "0", max: "1000", value: "0", class: "motion-scrub" });
    const playBtn = h("button", { class: "btn btn-sm" }, "▶ Play");

    const liveSvg = svg;

    function drawTimeline() {
      timeline.innerHTML = "";
      const sp = span();
      anims.forEach((m, i) => {
        const bar = h("div", { class: "motion-bar" + (m.editable ? "" : " locked") });
        const pct = (x) => (x / sp) * 100 + "%";
        bar.style.left = pct(m.loop ? 0 : m.start);
        bar.style.width = m.loop ? "100%" : pct(m.dur);
        const track = h("div", { class: "motion-track" }, bar);
        const row = h(
          "div",
          { class: "motion-row" + (i === sel ? " sel" : "") + (m.editable ? "" : " locked"), onclick: () => { sel = m.editable ? i : sel; drawTimeline(); drawInspector(); } },
          h("span", { class: "motion-name" }, (m.editable ? "" : "🔒 ") + m.name),
          track,
        );
        timeline.appendChild(row);
      });
      const ph = h("div", { class: "motion-playhead" });
      ph.style.left = (t / span()) * 100 + "%";
      timeline.appendChild(ph);
    }

    function setTime(nt) {
      t = Math.max(0, Math.min(nt, span()));
      try { liveSvg.setCurrentTime(t); } catch {}
      clock.textContent = t.toFixed(1) + "s";
      scrub.value = String(Math.round((t / span()) * 1000));
      const ph = timeline.querySelector(".motion-playhead");
      if (ph) ph.style.left = (t / span()) * 100 + "%";
    }
    function tick() {
      if (!playing) return;
      t += 1 / 60;
      if (t >= span()) { setPlay(false); setTime(span()); return; }
      setTime(t);
      raf = requestAnimationFrame(tick);
    }
    function setPlay(v) {
      playing = v;
      playBtn.textContent = playing ? "❚❚ Pause" : "▶ Play";
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      try { playing ? liveSvg.unpauseAnimations() : liveSvg.pauseAnimations(); } catch {}
      if (playing) raf = requestAnimationFrame(tick);
    }

    function drawInspector() {
      inspector.innerHTML = "";
      const m = anims[sel];
      if (!m) {
        inspector.appendChild(h("p", { class: "muted", style: "font-size:13px" }, "Select an animation in the timeline to retime it. 🔒 rows use timing this editor can't change safely and stay read-only."));
        return;
      }
      inspector.appendChild(h("h3", { style: "margin:0 0 10px" }, m.name));
      const startIn = h("input", { type: "number", step: "0.05", min: "0", value: String(round2(m.start)) });
      const durIn = h("input", { type: "number", step: "0.05", min: "0.1", value: String(round2(m.dur)) });
      const loopCb = h("input", { type: "checkbox" });
      loopCb.checked = m.loop;
      const easeSel = h("select", {},
        h("option", { value: "linear" }, "Linear"),
        h("option", { value: "spline" }, "Smooth (ease-in-out)"),
      );
      easeSel.value = m.ease === "spline" ? "spline" : "linear";

      function apply() {
        const s = Math.max(0, +startIn.value || 0);
        const d = Math.max(0.1, +durIn.value || 0.1);
        m.a.setAttribute("begin", s + "s");
        m.a.setAttribute("dur", d + "s");
        if (loopCb.checked) { m.a.setAttribute("repeatCount", "indefinite"); m.a.removeAttribute("fill"); }
        else { m.a.setAttribute("repeatCount", "1"); m.a.setAttribute("fill", "freeze"); }
        if (easeSel.value === "spline") { m.a.setAttribute("calcMode", "spline"); m.a.setAttribute("keyTimes", "0;1"); m.a.setAttribute("keySplines", "0.42 0 0.58 1"); }
        else { m.a.removeAttribute("calcMode"); m.a.removeAttribute("keyTimes"); m.a.removeAttribute("keySplines"); }
        // Update our in-memory record and redraw; SMIL resamples via setTime.
        m.start = s; m.dur = d; m.loop = loopCb.checked; m.ease = easeSel.value;
        drawTimeline();
        setTime(Math.min(t, span()));
      }
      [startIn, durIn].forEach((el) => el.addEventListener("change", apply));
      loopCb.addEventListener("change", apply);
      easeSel.addEventListener("change", apply);

      inspector.appendChild(h("label", { class: "motion-field" }, h("span", {}, "Start (s)"), startIn));
      inspector.appendChild(h("label", { class: "motion-field" }, h("span", {}, "Duration (s)"), durIn));
      inspector.appendChild(h("label", { class: "motion-field" }, h("span", {}, "Easing"), easeSel));
      inspector.appendChild(h("label", { class: "motion-check" }, loopCb, h("span", {}, "Loop forever")));
    }

    function save() {
      setPlay(false);
      b.svg = new XMLSerializer().serializeToString(liveSvg);
      delete state.pendingArt[b.id];
      scheduleSave();
      refreshPreview();
      renderEditor();
      close();
      toast("Motion saved");
    }

    const box = h(
      "div",
      { class: "modal-box motion-box" },
      h("div", { class: "modal-head" },
        h("strong", {}, "Edit motion — " + (b.title || "scene")),
        h("div", { class: "row" },
          h("button", { class: "btn btn-sm", onclick: () => close() }, "Cancel"),
          h("button", { class: "btn btn-sm btn-primary", onclick: save }, "Save motion"),
        ),
      ),
      h("div", { class: "motion-body" },
        canvas,
        h("div", { class: "motion-transport" }, playBtn, scrub, clock),
        h("div", { class: "motion-lower" }, timeline, inspector),
      ),
    );
    const modal = h("div", { class: "modal", onclick: (e) => { if (e.target === modal) close(); } }, box);
    function onKey(e) { if (e.key === "Escape") close(); }
    function close() { setPlay(false); document.removeEventListener("keydown", onKey); modal.remove(); }
    document.addEventListener("keydown", onKey);
    scrub.addEventListener("input", () => { setPlay(false); setTime((+scrub.value / 1000) * span()); });
    playBtn.addEventListener("click", () => setPlay(!playing));
    document.body.appendChild(modal);
    drawTimeline();
    drawInspector();
    setTime(0);
  }
  function round2(n) { return Math.round(n * 100) / 100; }

  // Full motion/design studio: the embedded Animora editor (same-origin iframe).
  // Hands the scene SVG in and takes the edited animated (SMIL) SVG back on save.
  function openAnimora(b) {
    if (!b.svg) return toast("Draw the art first", true);
    const frame = h("iframe", { class: "animora-frame", src: "/motion/?embed=1", title: "Motion studio" });
    function onMsg(e) {
      if (e.origin !== location.origin) return;
      const d = e.data || {};
      if (d.source !== "animora") return;
      if (d.type === "animora:ready") {
        frame.contentWindow.postMessage({ type: "animora:load", svg: b.svg, name: b.title || "Scene" }, location.origin);
      } else if (d.type === "animora:loaded") {
        if (d.detectedAnimations) toast(`Loaded. ${d.detectedAnimations} existing animation(s) detected — re-author here if needed.`);
      } else if (d.type === "animora:save" && typeof d.svg === "string") {
        b.svg = d.svg;
        delete state.pendingArt[b.id];
        scheduleSave(); // server sanitizes the SVG on save
        refreshPreview();
        renderEditor();
        toast("Motion saved from studio");
        close();
      } else if (d.type === "animora:error") {
        toast("Studio: " + d.message, true);
      }
    }
    function onKey(e) { if (e.key === "Escape") close(); }
    function close() {
      window.removeEventListener("message", onMsg);
      document.removeEventListener("keydown", onKey);
      modal.remove();
    }
    const box = h(
      "div",
      { class: "modal-box animora-box" },
      h("div", { class: "modal-head" }, h("strong", {}, "Motion studio — " + (b.title || "scene")), h("button", { class: "btn btn-sm", onclick: () => close() }, "Close")),
      frame,
    );
    const modal = h("div", { class: "modal", onclick: (e) => { if (e.target === modal) close(); } }, box);
    window.addEventListener("message", onMsg);
    document.addEventListener("keydown", onKey);
    document.body.appendChild(modal);
  }

  function cancelBatch() {
    state.batchCancel = true;
    setActivity("Finishing the current scene, then stopping…");
  }

  const BATCH_CONCURRENCY = 3; // scenes drawn in parallel

  function thumbFor(id) {
    const sel = window.CSS && CSS.escape ? CSS.escape(id) : id.replace(/"/g, '\\"');
    return view.querySelector('.thumb[data-beat-id="' + sel + '"]');
  }

  async function drawAllScenes() {
    if (state.batchRunning) return;
    const sb = state.project.storyboard;
    let todo = sb.beats.filter((b) => !b.svg);
    const redraw = todo.length === 0;
    if (redraw) {
      if (!sb.beats.length) return toast("Add some scenes first", true);
      if (!confirm(`All ${sb.beats.length} scenes already have art. Redraw every one?`)) return;
      todo = sb.beats.slice();
    }
    const twoStep = canVisualCheck();
    const total = todo.length;

    state.batchRunning = true;
    state.batchCancel = false;
    document.body.classList.add("batch-busy"); // lock editing + navigation
    todo.forEach((b) => state.drawing.add(b.id));
    renderEditor();

    let done = 0;
    let failed = 0;
    let next = 0;
    const updateActivity = () =>
      setActivity(
        `Drawing scenes… ${done} of ${total} done` + (failed ? ` (${failed} failed)` : ""),
        cancelBatch,
      );
    updateActivity();

    // Serialize saves so concurrent workers don't race overlapping PUTs.
    let saveChain = Promise.resolve();
    const serialSave = () => {
      saveChain = saveChain.then(() => doSave().catch(() => {}));
      return saveChain;
    };

    async function worker() {
      while (!state.batchCancel) {
        const i = next++;
        if (i >= total) return;
        const b = todo[i];
        try {
          const { svg } = await api("/api/llm/beat-art", {
            method: "POST",
            body: withLlm({
              subject: state.project.subject,
              chosen: state.project.narrative.chosen,
              beat: b,
              cast: sb.cast || [],
            }),
          });
          b.svg = svg;
          const t1 = thumbFor(b.id);
          if (t1) t1.innerHTML = svg;
          if (twoStep && !state.batchCancel) {
            try {
              const r = await apiRefine(b, "");
              b.svg = r.svg;
              b._lastCritique = r.critique || "Looks good.";
              const t2 = thumbFor(b.id);
              if (t2) t2.innerHTML = r.svg;
            } catch {
              /* keep the drawn art if the auto-check fails */
            }
          }
          serialSave();
          done++;
        } catch (err) {
          failed++;
          toast(`A scene failed: ${err.message}`, true);
        } finally {
          state.drawing.delete(b.id);
          if (!b.svg) {
            const t = thumbFor(b.id);
            if (t) t.innerHTML = '<div class="ph">' + (b.artNote || "No art yet") + "</div>";
          }
          updateActivity();
        }
      }
    }

    const workers = [];
    for (let w = 0; w < Math.min(BATCH_CONCURRENCY, total); w++) workers.push(worker());
    await Promise.all(workers);
    await saveChain;

    const cancelled = state.batchCancel;
    state.batchRunning = false;
    state.batchCancel = false;
    todo.forEach((b) => state.drawing.delete(b.id));
    document.body.classList.remove("batch-busy");
    clearActivity();
    renderEditor();
    toast(
      cancelled
        ? `Stopped — ${done} of ${total} drawn`
        : `Done — ${done} scene${done === 1 ? "" : "s"} drawn${failed ? `, ${failed} failed` : ""}`,
    );
  }

  function apiFactCheck(b) {
    const chapter =
      (state.project.storyboard.chapters || []).find((c) => c.id === b.chapterId) || {};
    return api("/api/llm/fact-check", {
      method: "POST",
      body: withLlm({
        subject: state.project.subject,
        chosen: state.project.narrative.chosen,
        beat: b,
        chapter,
      }),
    });
  }

  async function factCheckBeat(b, btn) {
    busy(btn, true, "Checking…");
    setActivity("Fact-checking the scene…");
    try {
      const r = await apiFactCheck(b);
      state.factCheck[b.id] = r;
      toast(
        r.verdict === "ok" ? "Looks accurate" : "Possible accuracy issue — see note",
        r.verdict === "wrong",
      );
    } catch (err) {
      toast(err.message, true);
    } finally {
      clearActivity();
      busy(btn, false, "✓ Fact-check");
      renderEditor();
    }
  }

  function applyFactFix(b) {
    const fc = state.factCheck[b.id];
    if (!fc || !fc.fix) return;
    Object.assign(b, fc.fix);
    delete state.factCheck[b.id];
    scheduleSave();
    refreshPreview();
    renderEditor();
    toast("Applied suggested fix");
  }

  async function factCheckAll() {
    if (state.batchRunning) return;
    const sb = state.project.storyboard;
    const items = sb.beats.slice();
    if (!items.length) return toast("No scenes to check", true);
    state.batchRunning = true;
    state.batchCancel = false;
    document.body.classList.add("batch-busy");
    renderEditor();
    let done = 0;
    let failed = 0;
    let flagged = 0;
    let next = 0;
    const total = items.length;
    const upd = () =>
      setActivity(
        `Fact-checking… ${done} of ${total} done` + (flagged ? ` · ${flagged} flagged` : ""),
        cancelBatch,
      );
    upd();
    async function worker() {
      while (!state.batchCancel) {
        const i = next++;
        if (i >= total) return;
        const b = items[i];
        try {
          const r = await apiFactCheck(b);
          state.factCheck[b.id] = r;
          if (r.verdict !== "ok") flagged++;
          done++;
        } catch {
          failed++;
        } finally {
          upd();
        }
      }
    }
    const ws = [];
    for (let w = 0; w < Math.min(3, total); w++) ws.push(worker());
    await Promise.all(ws);
    const cancelled = state.batchCancel;
    state.batchRunning = false;
    state.batchCancel = false;
    document.body.classList.remove("batch-busy");
    clearActivity();
    renderEditor();
    toast(
      cancelled
        ? `Stopped — ${done} checked`
        : `Checked ${done} · ${flagged} flagged${failed ? `, ${failed} failed` : ""}`,
      flagged > 0,
    );
  }

  // ---- Simplicity check (whiteboard test) -----------------------------------
  function apiSimplicity(b) {
    return api("/api/llm/simplicity-check", {
      method: "POST",
      body: withLlm({ subject: state.project.subject, beat: b }),
    });
  }

  async function simplicityCheckBeat(b, btn) {
    busy(btn, true, "Checking…");
    setActivity("Checking simplicity…");
    try {
      const r = await apiSimplicity(b);
      state.simplicity[b.id] = r;
      toast(r.verdict === "ok" ? "Nice and clear" : "This scene could be simpler", r.verdict === "busy");
    } catch (err) {
      toast(err.message, true);
    } finally {
      clearActivity();
      busy(btn, false, "◇ Simplicity");
      renderEditor();
    }
  }

  function applySimplicityFix(b) {
    const sc = state.simplicity[b.id];
    if (!sc || !sc.fix) return;
    Object.assign(b, sc.fix);
    delete state.simplicity[b.id];
    scheduleSave();
    refreshPreview();
    renderEditor();
    toast("Applied simpler wording");
  }

  async function simplifyArt(b, advice, btn) {
    if (!b.svg) return toast("Draw the art first", true);
    busy(btn, true, "Simplifying…");
    beatBusy(b, "Simplifying the art…");
    try {
      const r = await apiRefine(b, advice || "Simplify this scene: fewer elements, pass the whiteboard test.");
      b.svg = r.svg;
      delete state.pendingArt[b.id];
      b._lastCritique = r.critique || "Simplified the art.";
      scheduleSave();
      toast("Art simplified");
    } catch (err) {
      toast(err.message, true);
    } finally {
      beatClear(b);
      busy(btn, false, "Simplify art");
      renderEditor();
    }
  }

  async function simplicityCheckAll() {
    if (state.batchRunning) return;
    const sb = state.project.storyboard;
    const items = sb.beats.slice();
    if (!items.length) return toast("No scenes to check", true);
    state.batchRunning = true;
    state.batchCancel = false;
    document.body.classList.add("batch-busy");
    renderEditor();
    let done = 0, failed = 0, flagged = 0, next = 0;
    const total = items.length;
    const upd = () => setActivity(`Checking simplicity… ${done} of ${total} done` + (flagged ? ` · ${flagged} flagged` : ""), cancelBatch);
    upd();
    async function worker() {
      while (!state.batchCancel) {
        const i = next++;
        if (i >= total) return;
        const b = items[i];
        try {
          const r = await apiSimplicity(b);
          state.simplicity[b.id] = r;
          if (r.verdict !== "ok") flagged++;
          done++;
        } catch {
          failed++;
        } finally {
          upd();
        }
      }
    }
    const ws = [];
    for (let w = 0; w < Math.min(3, total); w++) ws.push(worker());
    await Promise.all(ws);
    const cancelled = state.batchCancel;
    state.batchRunning = false;
    state.batchCancel = false;
    document.body.classList.remove("batch-busy");
    clearActivity();
    renderEditor();
    toast(cancelled ? `Stopped — ${done} checked` : `Checked ${done} · ${flagged} could be simpler${failed ? `, ${failed} failed` : ""}`, flagged > 0);
  }

  async function regenCopy(b, btn) {
    const instruction = prompt("How should this scene's text change?", "Make the captions punchier");
    if (!instruction) return;
    busy(btn, true, "Rewriting…");
    setActivity("Rewriting the scene text…");
    try {
      const { beat } = await api("/api/llm/revise-copy", {
        method: "POST",
        body: withLlm({ subject: state.project.subject, chosen: state.project.narrative.chosen, beat: b, instruction }),
      });
      Object.assign(b, beat);
      scheduleSave();
      renderEditor();
      toast("Scene text updated");
    } catch (err) {
      toast(err.message, true);
    } finally {
      clearActivity();
      busy(btn, false, "↻ Text");
    }
  }

  // -- preview --
  function storyFromProject(p) {
    const sb = p.storyboard;
    return {
      title: sb.title || p.name,
      subtitle: sb.subtitle,
      navigationHint: sb.navigationHint,
      mode: sb.mode || "story",
      diagramSvg: sb.diagramSvg || "",
      chapters: sb.chapters,
      beats: sb.beats,
      glossary: sb.glossary,
    };
  }
  let previewInst = null;
  function refreshPreview() {
    const host = $("#preview-host");
    if (!host || !window.StoryPlayer) return;
    let startIndex = 0;
    if (previewInst && previewInst.index) {
      try { startIndex = previewInst.index(); } catch { startIndex = 0; }
    }
    if (previewInst) previewInst.destroy();
    previewInst = window.StoryPlayer.mount(host, storyFromProject(state.project), {
      autoplay: false,
      startIndex,
      drawing: (id) => state.drawing.has(id),
      drawingLabel: (id) => state.drawingLabel[id],
    });
  }

  // ===========================================================================
  // PHASE 3 — BUILD
  // ===========================================================================
  function renderBuild(root) {
    const p = state.project;
    root.appendChild(
      h(
        "div",
        { class: "row", style: "margin-bottom:14px" },
        h("button", { class: "btn btn-primary", icon: "board", onclick: (e) => buildStory(e.target) }, "Build / Rebuild"),
        h("button", { class: "btn btn-accent", id: "dl-html", icon: "down", onclick: downloadHtml, disabled: true }, "Download HTML"),
        h("button", { class: "btn", icon: "prev", onclick: () => goPhase("storyboard") }, "Back to storyboard"),
      ),
    );
    const frameWrap = h("div", { id: "build-wrap" });
    root.appendChild(frameWrap);
    // Auto-build on entry.
    buildStory(null);
  }

  async function buildStory(btn) {
    if (btn) busy(btn, true, "Building…");
    setActivity("Building the story file…");
    try {
      await flushSave(); // ensure the export reflects the latest unsaved edits
      const { html } = await api(`/api/projects/${state.project.id}/export`, { method: "POST" });
      state._builtHtml = html;
      const wrap = $("#build-wrap");
      wrap.innerHTML = "";
      const frame = h("iframe", { class: "build-frame", title: "Story preview" });
      wrap.appendChild(frame);
      state._buildFrame = frame;
      frame.addEventListener("load", () => {
        fitBuildFrame(frame);
        // Re-measure after fonts/SVG settle.
        setTimeout(() => fitBuildFrame(frame), 300);
        setTimeout(() => fitBuildFrame(frame), 1000);
      });
      frame.srcdoc = html;
      const dl = $("#dl-html");
      if (dl) dl.disabled = false;
      saveStatus.textContent = "Saved";
    } catch (err) {
      toast(err.message, true);
    } finally {
      clearActivity();
      if (btn) busy(btn, false, "Build / Rebuild");
    }
  }

  // Size the build iframe to fit its content so the whole story page is visible.
  function fitBuildFrame(frame) {
    if (!frame || !frame.isConnected) return;
    try {
      const doc = frame.contentDocument;
      if (!doc || !doc.body) return;
      const h2 = Math.max(
        doc.documentElement.scrollHeight,
        doc.body.scrollHeight,
      );
      if (h2 && Math.abs(h2 - frame.clientHeight) > 2) {
        frame.style.height = h2 + "px";
      }
    } catch {
      /* cross-origin shouldn't happen for srcdoc; ignore */
    }
  }

  function downloadHtml() {
    if (!state._builtHtml) return;
    const name = (state.project.storyboard.title || state.project.name || "story")
      .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "story";
    downloadBlob(state._builtHtml, name + ".html", "text/html");
  }

  function exportProjectJson() {
    const p = state.project;
    const name = (p.name || "story").toLowerCase().replace(/[^a-z0-9]+/g, "-") || "story";
    downloadBlob(JSON.stringify(p, null, 2), name + ".sscproj.json", "application/json");
  }

  function downloadBlob(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = h("a", { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---- busy helper ----------------------------------------------------------
  function busy(btn, on, label) {
    if (!btn) return;
    if (on) {
      btn.disabled = true;
      btn.classList.add("busy");
      btn.innerHTML = '<span class="spinner"></span>' + (label || "Working…");
    } else {
      btn.disabled = false;
      btn.classList.remove("busy");
      btn.textContent = label || "Done";
    }
  }

  // ---- boot -----------------------------------------------------------------
  $("#brand").addEventListener("click", () => {
    if (state.batchRunning) return toast("Cancel the batch first", true);
    renderHome();
  });
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state._buildFrame) fitBuildFrame(state._buildFrame);
    }, 150);
  });
  $("#model-btn").addEventListener("click", openModelSettings);
  loadLlmOverride();
  updateLlmStatus();
  refreshCaps();
  renderHome();
})();
