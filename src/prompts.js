// Prompt builders for each LLM task. Each JSON task instructs the model to
// return ONLY JSON (no prose, no code fences); llm.js parses robustly anyway.

const JSON_RULES = `Return ONLY valid JSON matching the requested shape. Do not wrap it in markdown code fences. Do not add any commentary before or after the JSON.`;

// A palette of worlds to draw analogies and characters from — so stories aren't
// always robots and offices.
const THEMES = `robots & gadgets, animals (cats, dogs, bees, penguins…), plants & gardens, vehicles (planes, trains, boats, rockets), food & kitchens, outer space, the ocean/underwater, weather & seasons, sports & games, music & orchestras, insects, a bustling city, castles & fantasy creatures, pirates, the circus, a library, a post office, a theme park`;

function subjectBlock(subject) {
  return [
    `Technical subject to explain: ${subject.topic || "(not given)"}`,
    `Core message the audience must remember: ${subject.coreMessage || "(not given)"}`,
    `Intended audience: ${subject.audience || "a general technical audience"}`,
    subject.constraints
      ? `Constraints / things to get right or avoid: ${subject.constraints}`
      : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export const SYSTEM_STORY_DESIGNER = `You are a story designer who explains difficult technical subjects through vivid, accurate, and genuinely FUN analogies — in the spirit of a charming narrated animated explainer (think friendly cartoon characters, a plucky little robot, visual gags).

Principles:
- An analogy must map faithfully onto the real architecture. Every important technical component should have a counterpart, and the analogy must not imply things that are false about the technology. Humour never distorts the technical truth.
- Favour concrete, everyday, human-scale scenarios (journeys, buildings, workshops, kitchens, post offices) over abstract metaphors.
- Cast MEMORABLE CHARACTERS with personality that FIT THE CHOSEN WORLD — they need NOT be robots or people. Depending on the analogy they might be animals, plants, vehicles (planes, trains, boats), food, insects, weather, sea creatures, or fantasy creatures. Give them expressive faces and add a small recurring sidekick or mascot where it fits. Recurring characters appear across scenes so the story feels like one world.
- Bring warmth and light HUMOUR: an over-eager robot, a comically shady stranger, a deadpan security guard, a bewildered expression. Wit and charm make it memorable — but keep it tasteful and never at the expense of clarity.
- Keep language plain and warm. Short, lively sentences. No jargon in the narrative itself; jargon belongs in the technical notes.
- Be honest about where an analogy breaks down.`;

// ---- Phase 1: analogy candidates -------------------------------------------

export function analogiesPrompt(subject, count = 4) {
  return {
    system: SYSTEM_STORY_DESIGNER,
    user: `${subjectBlock(subject)}

Propose ${count} DISTINCT analogies that could each anchor an animated explainer of this subject. Make them genuinely different from one another (different settings and mechanics), not variations of one idea.

Draw from a WIDE VARIETY of worlds/themes — do NOT default to robots or offices. Themes to consider: ${THEMES}. Across your ${count} analogies, span several different themes (e.g. one animal world, one vehicle world, one food world). Pick whichever worlds genuinely fit the subject best; variety should never come at the cost of accuracy.

For each analogy provide:
- "title": a short, evocative, slightly playful name for the analogy (e.g. "An agent and the very important passport", "The eager new intern")
- "pitch": 2-3 sentences describing the scenario and why it fits this subject. Hint at the fun characters involved (e.g. a keen little robot, a shady stranger).
- "mapping": an array of [analogyElement, technicalConcept, whatItEstablishes] triples covering the key technical components (aim for 4-8 rows)
- "breaksDown": one sentence on where the analogy is weakest or could mislead

${JSON_RULES}

Shape:
{"candidates":[{"title":"...","pitch":"...","mapping":[["...","...","..."]],"breaksDown":"..."}]}`,
  };
}

export function refineAnalogyPrompt(subject, candidate, instruction) {
  return {
    system: SYSTEM_STORY_DESIGNER,
    user: `${subjectBlock(subject)}

Here is an analogy draft:
${JSON.stringify(candidate, null, 2)}

Revise it according to this instruction from the author:
"${instruction}"

Keep the same JSON shape for a single candidate. Improve the mapping's accuracy where needed.

${JSON_RULES}

Shape:
{"title":"...","pitch":"...","mapping":[["...","...","..."]],"breaksDown":"..."}`,
  };
}

// ---- Phase 1.5: analyze an author-supplied analogy -------------------------

export function analyzeAnalogyPrompt(subject, candidate) {
  return {
    system: SYSTEM_STORY_DESIGNER,
    user: `${subjectBlock(subject)}

The author wants to anchor the explainer on THIS analogy (use it as given — do not replace it):
Title: ${candidate.title || "(untitled)"}
Description: ${candidate.pitch || "(none)"}

Work out a FAITHFUL mapping from this analogy onto the real system, and capture the author's intent precisely.

Critical fidelity rules:
- Respect the analogy exactly as written. Do NOT invent extra characters or concepts it doesn't imply.
- If ONE thing in the analogy plays several roles — e.g. the SAME person who buys, rents, or hires a car depending on the situation — say so explicitly. Do NOT split it into separate characters.
- Note where the analogy should not be taken literally.

Return:
- "mapping": array of [analogyElement, technicalConcept, whatItEstablishes] triples (4-8 rows)
- "notes": 1-3 sentences stating THE single point of the analogy and any nuance to preserve (especially any element that represents several things, or must stay a single actor)

${JSON_RULES}

Shape:
{"mapping":[["...","...","..."]],"notes":"..."}`,
  };
}

// ---- Phase 1.5: suggest a format -------------------------------------------

export const FORMAT_OPTIONS = {
  story: "Full story — a narrated, multi-chapter story with several scenes (best for cause-and-effect or a rich topic with distinct stages).",
  quick: "Quick explainer — just the essentials in a few scenes, dead simple (best for a single idea or one contrast).",
  diagram: "Whiteboard diagram — one diagram drawn step by step with a talk track (best for showing how a few parts relate or connect).",
};

export function suggestFormatPrompt(subject, chosen) {
  return {
    system: SYSTEM_STORY_DESIGNER,
    user: `${subjectBlock(subject)}

Chosen analogy: ${chosen?.title || "(none)"} — ${chosen?.pitch || ""}

Recommend the best FORMAT for this explainer. Options:
- "story": ${FORMAT_OPTIONS.story}
- "quick": ${FORMAT_OPTIONS.quick}
- "diagram": ${FORMAT_OPTIONS.diagram}

Favour the SIMPLEST format that does the subject justice — don't pick "story" just because you can. A narrow or single-idea subject should be "quick"; a subject about how parts relate/connect is often best as a "diagram".

${JSON_RULES}

Shape:
{"format":"story|quick|diagram","reason":"one short sentence"}`,
  };
}

// ---- Phase 2: storyboard ----------------------------------------------------

export function storyboardPrompt(subject, chosen, format = "story") {
  const notes = chosen && chosen.notes ? String(chosen.notes).trim() : "";
  const scope =
    format === "quick"
      ? `FORMAT: QUICK EXPLAINER. Keep it SHORT — 1-2 chapters and 3-5 beats TOTAL. Only the essential ideas; no padding.`
      : `FORMAT: FULL STORY. Use 3-6 chapters and 6-14 beats total.`;
  return {
    system: SYSTEM_STORY_DESIGNER,
    user: `${subjectBlock(subject)}

The author has chosen this analogy to anchor the explainer:
${JSON.stringify(chosen, null, 2)}
${notes ? `\nAUTHOR'S INTENT — honour this above all (it states the point and the nuances to preserve):\n"${notes}"\n` : ""}
FIDELITY RULES (critical):
- Use the author's analogy EXACTLY as given. Do not substitute a different analogy.
- Do NOT invent characters or concepts the analogy and its mapping don't contain.
- If one element represents several things (e.g. the SAME person doing different things in different situations), keep it as ONE recurring character playing those roles across scenes — do NOT fragment it into separate people.
- Stay true to "the point" above; every scene should serve it.

Design a storyboard for a narrated animated explainer built on this analogy. It should be charming and fun, with recurring characters that FIT THE ANALOGY'S WORLD (they need not be robots or people — they might be animals, plants, vehicles, sea creatures, food, etc.), expressive faces, a small mascot/sidekick if it fits, and light humour.

${scope}

Produce:
- "title": the explainer's title (grounded in the analogy, with a little personality)
- "subtitle": one sentence describing what the viewer will learn
- "cast": 1-5 recurring CHARACTERS that appear across scenes, each FITTING THE ANALOGY'S WORLD (e.g. a bee, a sapling, a little plane, a submarine, a dumpling — not necessarily a robot or person). If the analogy centres on a SINGLE actor (e.g. one team, one traveller who makes different choices), it is correct to have just ONE recurring character — do not invent extra characters to pad the cast. Each: {"name": a short friendly name (e.g. "Buzz the bee", "Sprout", "Philip"), "role": what they represent in the real system, "visual": a specific, reusable visual description an illustrator can redraw identically every time — colours, shape, distinguishing features (e.g. "a round honeybee: golden body with three black stripes, tiny translucent wings, big friendly eyes, a little satchel")}. These keep the characters consistent scene to scene.
- "chapters": the number of chapters indicated by FORMAT above. Each: {"id": short kebab-case slug, "label": short nav label (the analogy phase, e.g. "The passport"), "question": the question this chapter answers, "technicalTitle": the real technical heading, "technicalNote": 1-3 sentences of accurate technical explanation, "sources": [] (leave empty)}
- "beats": the number of beats indicated by FORMAT above, in viewing order. Each beat is one scene. Each: {"id": short kebab-case slug, "chapterId": the id of the chapter it belongs to, "title": a short scene title, "captionOne": the first narration line (one short, lively sentence in the analogy's world — a little wit is welcome), "captionTwo": a second narration line (one short sentence, may connect analogy to reality), "takeaway": the single idea to remember from this beat (punchy, memorable), "artNote": a vivid visual description of the scene that NAMES which cast characters appear and what they're doing/feeling (expressions, funny details, props, a sidekick reacting)}
- "glossary": 6-15 {"term","def"} entries defining the real technical terms in plain language, each tying back to the analogy where helpful.

SIMPLICITY: one idea per scene. Prefer fewer, clearer beats over many. Captions are one short sentence; takeaways are punchy. The FIRST scene especially must be dead simple — it should pass the "whiteboard test" (a viewer could redraw/retell it from memory). Don't pad with scenes that don't add a new idea.

Keep every caption and takeaway technically honest even while being fun. Every chapter must have at least one beat. Beats must be ordered so chapters are contiguous.

${JSON_RULES}

Shape:
{"title":"...","subtitle":"...","cast":[{"name":"...","role":"...","visual":"..."}],"chapters":[{"id":"...","label":"...","question":"...","technicalTitle":"...","technicalNote":"...","sources":[]}],"beats":[{"id":"...","chapterId":"...","title":"...","captionOne":"...","captionTwo":"...","takeaway":"...","artNote":"..."}],"glossary":[{"term":"...","def":"..."}]}`,
  };
}

// ---- Phase 2: revise a single beat's copy ----------------------------------

export function reviseCopyPrompt(subject, chosen, beat, instruction) {
  return {
    system: SYSTEM_STORY_DESIGNER,
    user: `${subjectBlock(subject)}

Anchoring analogy: ${chosen?.title || "(see context)"} — ${chosen?.pitch || ""}

Here is one storyboard beat (a single scene):
${JSON.stringify({ title: beat.title, captionOne: beat.captionOne, captionTwo: beat.captionTwo, takeaway: beat.takeaway, artNote: beat.artNote }, null, 2)}

Rewrite it according to this instruction from the author:
"${instruction}"

Keep captions to one short sentence each. Keep it in the analogy's world.

${JSON_RULES}

Shape:
{"title":"...","captionOne":"...","captionTwo":"...","takeaway":"...","artNote":"..."}`,
  };
}

// ---- Phase 2: fact-check a scene -------------------------------------------

export const SYSTEM_FACT_CHECKER = `You are a meticulous technical fact-checker for an educational explainer. You judge whether a scene's narration is TECHNICALLY ACCURATE about the real subject — the analogy is allowed to simplify, but it must not state or imply something false about the technology. You are precise, fair, and concise.`;

export function factCheckPrompt(subject, chosen, beat, chapter) {
  return {
    system: SYSTEM_FACT_CHECKER,
    user: `Subject being explained: ${subject.topic || "(general)"}
${subject.coreMessage ? `Core message: ${subject.coreMessage}\n` : ""}Anchoring analogy: ${chosen?.title || "(none)"} — ${chosen?.pitch || ""}
${chapter?.technicalTitle ? `Chapter technical point: ${chapter.technicalTitle}\n` : ""}${chapter?.technicalNote ? `Chapter technical note: ${chapter.technicalNote}\n` : ""}
Here is one scene's narration (an analogy is expected — judge the TECHNICAL claim it makes, not the fact that it's a metaphor):
- Caption 1: ${beat.captionOne || "(none)"}
- Caption 2: ${beat.captionTwo || "(none)"}
- Takeaway: ${beat.takeaway || "(none)"}

Assess whether the technical claim implied by this scene is accurate for the subject. Consider: does it misstate how the technology works? Does the analogy imply something false? Is a term used incorrectly?

Return:
- "verdict": "ok" (accurate, fair simplification), "minor" (mostly right but imprecise or slightly misleading), or "wrong" (states/implies something false)
- "note": one or two sentences explaining your judgement in plain language (what's right or what's off, and why)
- "fix": either null (nothing to change) OR an object with ONLY the fields that should change — any of {"captionOne","captionTwo","takeaway"} — rewritten to be accurate while staying in the analogy's voice and keeping it concise. Omit "fix" fields you wouldn't change.

${JSON_RULES}

Shape:
{"verdict":"ok|minor|wrong","note":"...","fix":null | {"captionOne":"...","captionTwo":"...","takeaway":"..."}}`,
  };
}

// ---- Phase 2: whiteboard diagram -------------------------------------------

export const SYSTEM_DIAGRAM = `You are a whiteboard explainer designer. You create ONE simple diagram that a presenter builds up step by step, like drawing on a whiteboard — each step adds a piece and has a short talk track. You obsess over the whiteboard test: a viewer could glance at the finished diagram and redraw it from memory.`;

export function diagramPrompt(subject, chosen) {
  const notes = chosen && chosen.notes ? String(chosen.notes).trim() : "";
  return {
    system: SYSTEM_DIAGRAM,
    user: `${subjectBlock(subject)}
${chosen?.title ? `Anchoring idea/analogy: ${chosen.title} — ${chosen.pitch || ""}\n` : ""}${notes ? `Author's intent to honour: "${notes}"\n` : ""}
Design a SINGLE diagram that is revealed step by step (a presenter drawing on a whiteboard), plus the talk track for each step.

Hard rules:
- The finished diagram must pass the whiteboard test: at most ~6-7 boxes total, short labels, a few arrows. No clutter.
- Reveal in 3-7 steps. Each step adds ONE or TWO new elements.
- Build ONE self-contained <svg viewBox="0 0 1280 720">. Lay out the FINAL diagram so it reads clearly; then wrap each step's NEW elements in a group <g data-step="N"> (N = 1,2,3…). Every visible element must live inside exactly one <g data-step="N">. Earlier steps must make sense on their own.
- Flat, friendly style; bold fills; rounded boxes; readable <text> labels. A small mascot is welcome but keep it simple.
- No <script>, <style>, <foreignObject>, event handlers, or external refs. Do NOT add SMIL animation — the player handles the reveal.

Respond in EXACTLY this format (no code fences, nothing else):
<title>the explainer title</title>
<subtitle>one sentence on what the viewer learns</subtitle>
<steps>
[ {"title":"short step title","captionOne":"one short talk-track sentence","captionTwo":"optional second short sentence","takeaway":"the one thing to remember"} ]
</steps>
<glossary>
[ {"term":"...","def":"..."} ]
</glossary>
<svg viewBox="0 0 1280 720"> ...elements grouped by data-step... </svg>

The number of entries in "steps" MUST equal the number of <g data-step> groups, in order.`,
  };
}

// ---- Phase 2: simplicity check ---------------------------------------------

export const SYSTEM_SIMPLICITY = `You are a ruthless editor for clarity. You judge whether a single explainer scene is simple enough to grasp instantly — it should pass the "whiteboard test": a viewer could glance at it and redraw or retell it from memory. You prefer one clear idea, few elements, and short plain words, and you flag clutter and over-explanation. You are not checking accuracy, only simplicity.`;

export function simplicityCheckPrompt(subject, beat) {
  return {
    system: SYSTEM_SIMPLICITY,
    user: `Subject: ${subject.topic || "(general)"}

One scene:
- Title: ${beat.title}
- Caption 1: ${beat.captionOne || "(none)"}
- Caption 2: ${beat.captionTwo || "(none)"}
- Takeaway: ${beat.takeaway || "(none)"}
- What the art shows: ${beat.artNote || "(none)"}

Judge SIMPLICITY OF THE MESSAGE only (not accuracy, and NOT visual richness — a detailed, layered illustration is fine and wanted; only flag the art if it is genuinely confusing or has no clear focal point):
- Is it ONE clear idea? Could a viewer retell the point from memory?
- Are the captions short and jargon-light, or is the scene trying to SAY too much?
- Does the art have a clear focal point, or is the described scene so chaotic the main subject is lost?

Return:
- "verdict": "ok" (one clear idea, clear focal point) or "busy" (the message/captions try to say too much, or the scene has no clear subject)
- "note": one sentence — what makes it busy, or confirming it's clear
- "fix": null, OR an object with only the fields to change among {"captionOne","captionTwo","takeaway"}, rewritten shorter and clearer
- "artAdvice": "" OR a short instruction to clarify the drawing's FOCAL POINT if it's lost (do NOT ask to strip detail, backgrounds, or shading — e.g. "make the main character larger and centred so it's clearly the subject")

${JSON_RULES}

Shape:
{"verdict":"ok|busy","note":"...","fix":null|{"captionOne":"...","takeaway":"..."},"artAdvice":"..."}`,
  };
}

// ---- Phase 2/3: SVG scene art ----------------------------------------------

export const SYSTEM_SVG_ARTIST = `You are a professional illustrator who draws polished, layered, modern flat-illustration ANIMATED vector scenes as SVG for a charming narrated explainer — the quality of a high-end editorial/app illustration: soft gradients, gentle shading and depth, a clear foreground/midground/background, and friendly, expressive characters that fit the story's world (they might be animals, plants, vehicles, food, sea creatures, robots — whatever the analogy calls for), with big expressive eyes, rounded shapes, and gentle humour. The result should look crafted and three-dimensional-ish, not a plain diagram. You output a single self-contained <svg> element and nothing else.`;

function castBlock(cast) {
  if (!Array.isArray(cast) || !cast.length) return "";
  return (
    `\nRECURRING CHARACTERS (draw any that appear EXACTLY to these descriptions so they stay consistent across scenes):\n` +
    cast.map((c) => `- ${c.name} (${c.role}): ${c.visual}`).join("\n") +
    "\n"
  );
}

export function beatArtPrompt(subject, chosen, beat, palette, cast) {
  const pal = palette && palette.length ? palette.join(", ") : "a warm, friendly, high-contrast palette";
  return {
    system: SYSTEM_SVG_ARTIST,
    user: `Draw one ANIMATED scene for a charming, funny narrated explainer.

Subject being explained: ${subject.topic || "(general)"}
Anchoring analogy: ${chosen?.title || "(none)"} — ${chosen?.pitch || ""}
${castBlock(cast)}
This scene:
- Title: ${beat.title}
- Narration: ${beat.captionOne} ${beat.captionTwo || ""}
- What to depict: ${beat.artNote || beat.title}

Character & tone:
- Draw expressive CHARACTERS, not just abstract shapes. They should fit this story's world (animals, plants, vehicles, food, sea creatures, robots, etc. — match the cast and analogy, don't default to robots). Give them real detail (hair/fur, clothing or markings, hands, a face with big friendly eyes) and clear emotions (eager, worried, smug, delighted).
- Add a touch of humour: a funny expression, a tiny reacting sidekick/mascot, a small visual gag — tasteful.

Composition & craft (aim for a polished, layered illustration, like a high-end app/editorial illustration):
- Build the scene in DEPTH LAYERS: a BACKGROUND (a sky via a <linearGradient>, a soft sun/glow via a <radialGradient>, and distant scenery like hills, a city skyline, trees or clouds), a MIDGROUND (the setting this beat takes place in), and a FOREGROUND (the main characters and key props, with a soft contact shadow — a blurred/low-opacity ellipse — grounding each one).
- Give large shapes VOLUME with subtle shading: a second, slightly darker fill for shadowed sides, or a gentle <linearGradient> from light to slightly darker. Keep a single consistent light source across the scene.
- Make props and vehicles read clearly with their defining details (windows, wheels, panels, handles, labels) rather than a single blob.
- Rich is good, but keep it COHERENT and readable at thumbnail size: a clear focal point in the middle, uncluttered negative space around it, and a limited, harmonious palette (use ${pal}). Detail should add depth, not noise.

Requirements:
- Output a SINGLE <svg> element with viewBox="0 0 1280 720" (omit width/height, or set them to 1280/720).
- Modern flat-illustration style with soft gradients and gentle depth. Use ${pal}. Keep the centre of interest in the middle so it also reads as a storyboard thumbnail.
- Do NOT render the narration/captions or the scene title as large text in the artwork — the player shows those separately. Only use short in-scene labels (a sign, a badge, a document heading) where they genuinely aid understanding.
- ANIMATE the scene with SMIL so it feels alive and helps tell this beat's story:
  - Use <animate>, <animateTransform type="translate|scale|rotate"> and/or <animateMotion> (with <mpath xlink:href="#somePathId"/> to move along a path).
  - Stagger entrances with "begin" offsets (e.g. begin="0.2s", "0.8s"); typical "dur" is 0.5s–6s.
  - Use repeatCount="indefinite" for gentle, continuous idle motion (bobbing, pulsing, drifting); use fill="freeze" for one-time entrances so they stay put.
  - Keep motion purposeful and calm — no fast strobing or dizzying spins. A few well-chosen moving elements beat everything moving at once.
  - ROTATION PIVOTS (critical): a rotate MUST name its centre — animateTransform type="rotate" from="0 CX CY" to="ANGLE CX CY", where (CX,CY) is the real pivot (a door's hinge edge, an arm's shoulder). A rotate without a centre spins around (0,0) and the element skews off at an angle. For a flat, front-facing door or panel "opening", do NOT flat-rotate it (that looks tilted/skewed) — foreshorten it instead with type="scale" shrinking toward the hinge (wrap it in a <g transform="translate(HINGEX,0)"> and scale X from 1 to ~0.08, or animate its width), which reads as a door swinging open in perspective.
  - Prefer smooth easing: calcMode="spline" with keyTimes and keySplines (e.g. keySplines="0.4 0 0.2 1") for natural acceleration/deceleration rather than linear motion.
  - Keep moving parts grouped sensibly (animate a <g>, not many siblings separately) so a figure or object moves as one.
  - IMPORTANT: the scene must also look correct and complete at its FINAL frame (the player shows the finished frame when paused), so don't rely on motion to make something readable.
- Use only these elements: svg, g, defs, linearGradient, radialGradient, stop, rect, circle, ellipse, path, line, polygon, polyline, text, title, clipPath, use, plus the SMIL elements above. Inline style attributes are fine.
- Do NOT include: <script>, <style>, <foreignObject>, event handlers (onload, onclick, …), or <image>/references to EXTERNAL URLs. (Fragment refs like href="#id" are fine.)
- Keep it reasonably compact (ideally under ~30KB) — enough room for a layered, detailed scene, but don't pad with invisible or redundant geometry.

Output ONLY the <svg>...</svg> markup, no code fences, no explanation.`,
  };
}

// ---- Phase 2/3: validate an animation from rendered frames ------------------

export const SYSTEM_SVG_REVIEWER = `You are an animation director. You are shown several frames captured at increasing times from one SVG scene's animation, plus the SVG source. You judge the ANIMATION QUALITY and fix problems by rewriting the SVG.`;

const SVG_RULES_REMINDER = `SMIL only (no script/style/foreignObject/external refs/event handlers); rotations MUST name their pivot centre ("from='0 CX CY'"); for a flat door/panel opening, foreshorten with scale toward the hinge rather than a flat rotate; use spline easing; the final frame must look complete; keep viewBox="0 0 1280 720", composition, style and palette.`;

function feedbackBlock(feedback) {
  return feedback && feedback.trim()
    ? `\nThe author has given this specific direction — treat it as the TOP priority:\n"${feedback.trim()}"\n`
    : "";
}

// Vision path: the caller supplies rendered frames as image content blocks; this
// returns the text instruction that accompanies them. `feedback` is optional
// author direction; when absent, do an automatic critique.
export function validateArtInstruction(subject, chosen, beat, svg, frameTimes, feedback, cast) {
  return `These images are frames captured at t = ${frameTimes
    .map((t) => t + "s")
    .join(", ")} from the animation of one scene (shown in order).

Scene: "${beat.title}" — ${beat.captionOne} ${beat.captionTwo || ""}
What it should depict: ${beat.artNote || beat.title}
Subject: ${subject.topic || "(general)"} · Analogy: ${chosen?.title || "(none)"}
${castBlock(cast)}${feedbackBlock(feedback)}
Review the ANIMATION across these frames. Look especially for:
- Elements rotating around the wrong pivot (e.g. a door that swings/skews off at an angle instead of hinging on its edge).
- Things sliding in from nowhere, overlapping badly, flickering, or ending in a broken final frame.
- Motion that is too fast/jittery, or that doesn't match what the scene is trying to say.
- Parts of one object moving independently when they should move together.

Then rewrite the SVG to fix the problems${feedback && feedback.trim() ? " AND to carry out the author's direction above" : ""}. Keep the characters fun and expressive and ON-MODEL to the cast descriptions. ${SVG_RULES_REMINDER}

Respond in EXACTLY this format:
<critique>
one short paragraph: what you changed and why (or "looks good" if nothing significant)
</critique>
<svg ...>...the improved SVG...</svg>

Here is the current SVG source:
${svg}`;
}

// Text-only path (no browser available to render frames): apply author feedback
// to the SVG source directly.
export function refineArtTextPrompt(subject, chosen, beat, svg, feedback, cast) {
  return {
    system: SYSTEM_SVG_REVIEWER,
    user: `Revise the animation of one scene from an explainer, following the author's direction.

Scene: "${beat.title}" — ${beat.captionOne} ${beat.captionTwo || ""}
What it should depict: ${beat.artNote || beat.title}
Subject: ${subject.topic || "(general)"} · Analogy: ${chosen?.title || "(none)"}
${castBlock(cast)}${feedbackBlock(feedback)}
Rewrite the SVG to carry out the author's direction, keeping characters fun, expressive, and ON-MODEL to the cast. ${SVG_RULES_REMINDER}

Respond in EXACTLY this format:
<critique>
one short paragraph: what you changed
</critique>
<svg ...>...the improved SVG...</svg>

Here is the current SVG source:
${svg}`,
  };
}
