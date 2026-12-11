// Server-side sanitizer for model-produced SVG. The SVG is embedded inline into
// both the tool's preview and the exported artifact, so we strip anything that
// could execute script or load external resources. This is a conservative
// allow-ish scrub, not a full XML parser; combined with the model instructions
// (no <script>, no handlers, no external refs) it keeps embedded art safe.

// Note: SMIL animation elements (animate / animateTransform / animateMotion /
// set / mpath) are intentionally ALLOWED — they are declarative, cannot execute
// script, and are how scenes are animated. We still block anything that can run
// code, load external resources, or bleed styles into the host page.
const FORBIDDEN_TAGS = [
  "script",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "audio",
  "video",
  "style", // a global <style> inside an inlined SVG would leak into the page
];

function stripTag(svg, tag) {
  // Remove <tag ...>...</tag> and self-closing <tag .../> (case-insensitive).
  const paired = new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`, "gi");
  const selfClose = new RegExp(`<${tag}\\b[^>]*/?>`, "gi");
  return svg.replace(paired, "").replace(selfClose, "");
}

export function sanitizeSvg(input) {
  if (!input || typeof input !== "string") return "";

  // Extract the first <svg>...</svg> block.
  const match = input.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return "";
  let svg = match[0];

  // Remove forbidden elements.
  for (const tag of FORBIDDEN_TAGS) svg = stripTag(svg, tag);

  // Remove inline event handlers (on*="...").
  svg = svg.replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "");
  svg = svg.replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "");

  // Neutralise javascript: URIs anywhere.
  svg = svg.replace(/javascript:/gi, "");

  // Block external resource references in href / xlink:href that are not safe
  // data: URIs. Allow fragment refs (#id) and inline data:image/svg|png|jpeg.
  svg = svg.replace(
    /(\s(?:xlink:href|href)\s*=\s*)("([^"]*)"|'([^']*)')/gi,
    (full, attr, _q, dq, sq) => {
      const val = (dq ?? sq ?? "").trim();
      const ok =
        val.startsWith("#") ||
        /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(val);
      return ok ? full : "";
    },
  );

  // Ensure a viewBox so it scales predictably in the player.
  if (!/viewBox\s*=/.test(svg)) {
    svg = svg.replace(/<svg\b/i, '<svg viewBox="0 0 1280 720"');
  }

  return svg.trim();
}
