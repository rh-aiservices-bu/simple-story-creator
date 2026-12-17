/* Simple Story Creator — data-driven scene player.
 *
 * One engine, two homes:
 *   - the tool's live preview (public/app.js mounts it)
 *   - the exported single-file artifact (exporter.js inlines it)
 *
 * It consumes a STORY object:
 *   { title, subtitle, navigationHint,
 *     chapters: [{id,label,question,technicalTitle,technicalNote,sources:[[name,url]]}],
 *     beats:    [{id,chapterId,title,captionOne,captionTwo,takeaway,svg}],
 *     glossary: [{term,def}] }
 *
 * No story content is ever executed as code: SVG is injected as markup only.
 */
(function (global) {
  "use strict";

  function el(tag, cls, html) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html != null) node.innerHTML = html;
    return node;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  const ICONS = {
    check:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>',
    book:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h11a1 1 0 0 1 1 1v15H6a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1z"/><path d="M9 8h5M9 12h4"/></svg>',
    idea:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 1 4 10.5c-.6.6-1 1.3-1 2.1H9c0-.8-.4-1.5-1-2.1A6 6 0 0 1 12 3z"/></svg>',
    chevron:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
    download:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 21h16"/></svg>',
  };

  function mount(root, story, options) {
    const opts = options || {};
    const beatDuration = Math.max(2, opts.beatDuration || 7);
    const reduceMotion =
      global.matchMedia &&
      global.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const beats = Array.isArray(story.beats) ? story.beats : [];
    const chapters = Array.isArray(story.chapters) ? story.chapters : [];
    const glossary = Array.isArray(story.glossary) ? story.glossary : [];
    // Diagram mode: one shared SVG revealed step by step (whiteboard style).
    const diagramMode = story.mode === "diagram" && !!story.diagramSvg;

    const chapterFor = (beat) =>
      chapters.find((c) => c.id === beat.chapterId) || null;
    const beatsOf = (chId) =>
      beats.map((b, i) => (b.chapterId === chId ? i : -1)).filter((i) => i >= 0);

    root.innerHTML = "";
    root.className = "sp";
    root.setAttribute("tabindex", "0");

    // ---- Header --------------------------------------------------------------
    const header = el("header", "sp-topbar");
    const brand = el("div", "sp-brand");
    brand.appendChild(el("span", "sp-logo", "◆"));
    const brandText = el("div", "sp-brand-text");
    brandText.appendChild(el("div", "sp-brand-title", esc(story.title || "Untitled story")));
    if (story.subtitle)
      brandText.appendChild(el("div", "sp-brand-sub", esc(story.subtitle)));
    brand.appendChild(brandText);
    header.appendChild(brand);
    if (opts.showDownload) {
      const dl = el("a", "sp-dl", ICONS.download + "<span>Download HTML</span>");
      dl.id = "download-self";
      dl.setAttribute("download", opts.downloadName || "story.html");
      dl.href = "#";
      header.appendChild(dl);
    }
    root.appendChild(header);

    const body = el("div", "sp-body");
    root.appendChild(body);

    // ---- Sidebar -------------------------------------------------------------
    const nav = el("nav", "sp-nav");
    nav.setAttribute("aria-label", "Chapters");
    nav.appendChild(el("div", "sp-nav-eyebrow", "THE STORY"));
    if (story.navigationHint)
      nav.appendChild(el("div", "sp-nav-intro", esc(story.navigationHint)));
    const navList = el("div", "sp-nav-list");
    nav.appendChild(navList);
    const navFoot = el("div", "sp-nav-foot");
    navFoot.innerHTML =
      '<span class="sp-key">←</span><span class="sp-key">→</span> to navigate';
    nav.appendChild(navFoot);
    body.appendChild(nav);

    // ---- Main ----------------------------------------------------------------
    const main = el("section", "sp-main");
    body.appendChild(main);

    const mainHead = el("div", "sp-main-head");
    const eyebrow = el("div", "sp-eyebrow");
    const counter = el("div", "sp-counter");
    const counterText = el("span", "sp-counter-text");
    const counterBar = el("div", "sp-counter-bar");
    const counterFill = el("i");
    counterBar.appendChild(counterFill);
    counter.appendChild(counterText);
    counter.appendChild(counterBar);
    mainHead.appendChild(eyebrow);
    mainHead.appendChild(counter);
    main.appendChild(mainHead);

    const stepTitle = el("h2", "sp-step-title");
    main.appendChild(stepTitle);

    const stage = el("div", "sp-stage");
    const layerA = el("div", "sp-layer");
    const layerB = el("div", "sp-layer");
    stage.appendChild(layerA);
    stage.appendChild(layerB);
    main.appendChild(stage);

    const capCard = el("div", "sp-caption-card");
    const cap1 = el("p", "sp-cap1");
    const cap2 = el("p", "sp-cap2");
    const idea = el("div", "sp-idea");
    capCard.append(cap1, cap2, idea);
    main.appendChild(capCard);

    const controls = el("div", "sp-controls");
    const btnPlay = el("button", "sp-btn sp-btn-primary");
    const btnReplay = el("button", "sp-btn", "↺ Replay");
    const btnPrev = el("button", "sp-btn", "‹ Previous");
    const btnNext = el("button", "sp-btn sp-btn-dark", "Next ›");
    controls.append(btnPlay, btnReplay, el("div", "sp-spacer"), btnPrev, btnNext);
    main.appendChild(controls);

    const progress = el("div", "sp-progress");
    const progressFill = el("div", "sp-progress-fill");
    progress.appendChild(progressFill);
    main.appendChild(progress);

    const subrow = el("div", "sp-subrow");
    const playNote = el("span", "sp-playnote");
    const autoWrap = el("label", "sp-auto");
    const autoBox = el("input");
    autoBox.type = "checkbox";
    autoBox.checked = !reduceMotion && opts.autoplay !== false;
    autoWrap.appendChild(autoBox);
    autoWrap.appendChild(document.createTextNode(" Auto-advance"));
    subrow.append(playNote, autoWrap);
    main.appendChild(subrow);

    const tech = el("details", "sp-tech");
    const techSum = el("summary", "sp-tech-sum");
    techSum.innerHTML =
      '<span class="sp-tech-chevron">' + ICONS.chevron + "</span> Behind the analogy";
    tech.appendChild(techSum);
    const techBody = el("div", "sp-tech-body");
    tech.appendChild(techBody);
    main.appendChild(tech);

    // ---- Glossary overlay ----------------------------------------------------
    const gloss = el("div", "sp-gloss");
    gloss.hidden = true;
    body.appendChild(gloss);

    // ---- State ---------------------------------------------------------------
    let current = 0;
    let playing = false;
    let autoAdvance = autoBox.checked;
    let activeLayer = layerA;
    let idleLayer = layerB;
    let rafId = null;
    let beatStart = 0;
    const visited = new Set();

    // ---- Nav rendering -------------------------------------------------------
    function buildNav() {
      navList.innerHTML = "";
      chapters.forEach((ch, idx) => {
        const chBeats = beatsOf(ch.id);
        const active = chBeats.includes(current);
        const complete = chBeats.length > 0 && chBeats.every((i) => visited.has(i));
        const row = el("div", "sp-nav-block" + (active ? " active" : ""));
        const btn = el("button", "sp-ch");
        const badge = complete
          ? '<span class="sp-ch-badge done">' + ICONS.check + "</span>"
          : '<span class="sp-ch-badge">' + (idx + 1) + "</span>";
        btn.innerHTML =
          badge + '<span class="sp-ch-label">' + esc(ch.label || ch.id) + "</span>";
        btn.addEventListener("click", () => {
          if (chBeats.length) select(chBeats[0]);
        });
        row.appendChild(btn);
        if (active) {
          const ul = el("ul", "sp-steps");
          chBeats.forEach((i) => {
            const li = el("li");
            const sb = el("button", i === current ? "cur" : "");
            sb.textContent = beats[i].title || "Scene " + (i + 1);
            sb.addEventListener("click", () => select(i));
            li.appendChild(sb);
            ul.appendChild(li);
          });
          row.appendChild(ul);
        }
        navList.appendChild(row);
      });
      if (glossary.length) {
        const g = el("div", "sp-nav-block sp-nav-gloss");
        const gb = el("button", "sp-ch");
        gb.innerHTML =
          '<span class="sp-ch-badge ghost">' + ICONS.book + "</span>" +
          '<span class="sp-ch-label">Glossary</span>';
        gb.addEventListener("click", openGlossary);
        g.appendChild(gb);
        navList.appendChild(g);
      }
    }

    function renderTech(beat) {
      const ch = chapterFor(beat);
      if (!ch) {
        techBody.innerHTML = "";
        return;
      }
      let html = "";
      if (ch.question) html += '<p class="sp-q">' + esc(ch.question) + "</p>";
      if (ch.technicalTitle) html += "<h4>" + esc(ch.technicalTitle) + "</h4>";
      if (ch.technicalNote) html += "<p>" + esc(ch.technicalNote) + "</p>";
      const sources = Array.isArray(ch.sources) ? ch.sources : [];
      if (sources.length) {
        html +=
          '<ul class="sp-sources">' +
          sources
            .map((s) => {
              const name = Array.isArray(s) ? s[0] : s.name;
              const url = Array.isArray(s) ? s[1] : s.url;
              if (!url) return "";
              return (
                '<li><a href="' + esc(url) +
                '" target="_blank" rel="noopener noreferrer">' +
                esc(name || url) + "</a></li>"
              );
            })
            .join("") +
          "</ul>";
      }
      techBody.innerHTML = html;
    }

    function setupDiagram() {
      layerA.innerHTML = story.diagramSvg;
      layerA.classList.add("show");
      layerA.querySelectorAll("[data-step]").forEach((g) => {
        g.style.opacity = "0";
        g.style.visibility = "hidden";
      });
    }
    // Reveal all diagram groups up to the current step; animate the newest one.
    function revealDiagram() {
      layerA.querySelectorAll("[data-step]").forEach((g) => {
        const s = parseInt(g.getAttribute("data-step"), 10) || 0;
        if (s <= current + 1) {
          g.style.visibility = "visible";
          g.style.opacity = "1";
          if (s === current + 1 && !reduceMotion) {
            g.classList.remove("sp-reveal");
            void g.getBoundingClientRect();
            g.classList.add("sp-reveal");
          }
        } else {
          g.style.opacity = "0";
          g.style.visibility = "hidden";
        }
      });
    }

    function showArt(beat) {
      if (diagramMode) {
        revealDiagram();
        return;
      }
      if (beat.svg) {
        idleLayer.innerHTML = beat.svg;
      } else if (opts.drawing && opts.drawing(beat.id)) {
        const label =
          (opts.drawingLabel && opts.drawingLabel(beat.id)) || "Drawing this scene…";
        idleLayer.innerHTML =
          '<div class="sp-loading"><span class="sp-spin"></span>' + esc(label) + "</div>";
      } else {
        idleLayer.innerHTML =
          '<div class="sp-noart">' + esc(beat.title || "No art yet") + "</div>";
      }
      const svgEl = idleLayer.querySelector("svg");
      const hasSmil = !!(
        svgEl && svgEl.querySelector("animate,animateTransform,animateMotion,set")
      );
      idleLayer.classList.toggle("sp-kb", !reduceMotion && !!svgEl && !hasSmil);
      void idleLayer.offsetWidth;
      activeLayer.classList.remove("show");
      idleLayer.classList.add("show");
      const tmp = activeLayer;
      activeLayer = idleLayer;
      idleLayer = tmp;
    }

    // ---- SMIL motion control -------------------------------------------------
    const currentSvg = () => activeLayer.querySelector("svg");
    function startMotion() {
      const s = currentSvg();
      if (!s || !s.unpauseAnimations) return;
      try { s.setCurrentTime(0); s.unpauseAnimations(); } catch {}
    }
    function pauseMotion() {
      const s = currentSvg();
      if (!s || !s.pauseAnimations) return;
      try { s.pauseAnimations(); } catch {}
    }
    function finalFrame() {
      const s = currentSvg();
      if (!s || !s.pauseAnimations) return;
      try { s.pauseAnimations(); s.setCurrentTime(100000); } catch {}
    }
    function applySceneMotion() {
      if (diagramMode) return;
      if (reduceMotion) finalFrame();
      else if (playing) startMotion();
      else finalFrame();
    }

    // ---- Selection / playback ------------------------------------------------
    function select(index) {
      if (!beats.length) return;
      current = Math.max(0, Math.min(index, beats.length - 1));
      visited.add(current);
      const beat = beats[current];
      const ch = chapterFor(beat);
      showArt(beat);
      eyebrow.textContent = (ch && ch.label ? ch.label : "").toUpperCase();
      stepTitle.textContent = beat.title || "";
      cap1.textContent = beat.captionOne || "";
      cap2.textContent = beat.captionTwo || "";
      cap2.style.display = beat.captionTwo ? "" : "none";
      if (beat.takeaway) {
        idea.innerHTML =
          '<span class="sp-idea-icon">' + ICONS.idea +
          '</span><span><strong>The idea:</strong> ' + esc(beat.takeaway) + "</span>";
        idea.style.display = "";
      } else {
        idea.style.display = "none";
      }
      counterText.textContent = "Step " + (current + 1) + " of " + beats.length;
      counterFill.style.width = ((current + 1) / beats.length) * 100 + "%";
      btnPrev.disabled = current === 0;
      btnNext.textContent = current === beats.length - 1 ? "Start again" : "Next ›";
      renderTech(beat);
      buildNav();
      beatStart = performance.now();
      progressFill.style.width = "0%";
      applySceneMotion();
      if (playing) tick(beatStart);
    }

    function tick(now) {
      if (!playing) return;
      const pct = Math.min(1, (now - beatStart) / 1000 / beatDuration);
      progressFill.style.width = pct * 100 + "%";
      if (pct >= 1) {
        if (autoAdvance && current < beats.length - 1) return select(current + 1);
        return setPlaying(false);
      }
      rafId = requestAnimationFrame(tick);
    }

    function setPlaying(value) {
      playing = Boolean(value);
      btnPlay.innerHTML = playing ? "❚❚ Pause" : "▶ Play";
      stage.classList.toggle("playing", playing);
      playNote.textContent = autoAdvance
        ? "The story advances automatically. Pause any time."
        : "Each step waits for you.";
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
      if (playing) {
        const shown = parseFloat(progressFill.style.width) || 0;
        beatStart = performance.now() - (shown / 100) * beatDuration * 1000;
        rafId = requestAnimationFrame(tick);
      }
      if (!diagramMode) {
        if (reduceMotion) finalFrame();
        else if (playing) startMotion();
        else pauseMotion();
      }
    }

    // ---- Glossary ------------------------------------------------------------
    function openGlossary() {
      gloss.innerHTML =
        '<div class="sp-gloss-head"><h3>Glossary</h3>' +
        '<button class="sp-btn" data-close>Close</button></div>' +
        '<dl class="sp-gloss-list">' +
        glossary.map((g) => "<dt>" + esc(g.term) + "</dt><dd>" + esc(g.def) + "</dd>").join("") +
        "</dl>";
      gloss.querySelector("[data-close]").addEventListener("click", () => {
        gloss.hidden = true;
        body.classList.remove("gloss-open");
      });
      gloss.hidden = false;
      body.classList.add("gloss-open");
    }

    // ---- Events --------------------------------------------------------------
    btnPrev.addEventListener("click", () => { setPlaying(false); select(current - 1); });
    btnNext.addEventListener("click", () => {
      setPlaying(false);
      select(current >= beats.length - 1 ? 0 : current + 1);
    });
    btnPlay.addEventListener("click", () => setPlaying(!playing));
    btnReplay.addEventListener("click", () => { progressFill.style.width = "0%"; beatStart = performance.now(); setPlaying(true); });
    autoBox.addEventListener("change", () => {
      autoAdvance = autoBox.checked;
      setPlaying(playing);
    });
    root.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
      if (e.key === "ArrowRight") { setPlaying(false); if (current < beats.length - 1) select(current + 1); }
      else if (e.key === "ArrowLeft") { setPlaying(false); if (current > 0) select(current - 1); }
      else if (e.key === " ") { e.preventDefault(); setPlaying(!playing); }
    });

    // ---- Go ------------------------------------------------------------------
    if (diagramMode) setupDiagram();
    buildNav();
    if (beats.length) {
      const startAt = Math.min(Math.max(0, Number(opts.startIndex) || 0), beats.length - 1);
      select(startAt);
      if (autoAdvance && !reduceMotion && opts.autoplay !== false) setPlaying(true);
      else setPlaying(false);
    } else {
      stepTitle.textContent = "No scenes yet";
      cap1.textContent = "Add scenes to see them here.";
    }

    return {
      index: () => current,
      destroy() {
        if (rafId) cancelAnimationFrame(rafId);
        root.innerHTML = "";
      },
    };
  }

  global.StoryPlayer = { mount };
})(typeof window !== "undefined" ? window : this);
