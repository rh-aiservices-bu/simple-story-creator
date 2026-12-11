// Render frames of an animated SVG to PNGs, so the (vision-capable) model can
// "watch" the animation and critique it. SMIL only runs in a real browser, so
// this uses a headless Chrome/Chromium if one is available. It's an OPTIONAL
// authoring aid — if no browser is found, callers get a clear error.
//
// Set CHROME_PATH to point at a specific binary. On OpenShift, add chromium to
// the image (and set CHROME_PATH) to enable the "Check animation" feature.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

const execFileP = promisify(execFile);

const CANDIDATE_PATHS = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/local/bin/chromium",
].filter(Boolean);

let _browser = null; // cached resolved path, or false if none
async function findBrowser() {
  if (_browser !== null) return _browser;
  for (const p of CANDIDATE_PATHS) {
    try {
      await fs.access(p);
      _browser = p;
      return p;
    } catch {
      /* try next */
    }
  }
  _browser = false;
  return false;
}

export async function browserAvailable() {
  return Boolean(await findBrowser());
}

function frameHtml(svg, t) {
  // Inline the SVG, freeze its animation at time t, size it to 1280x720.
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;background:#fff}
    #w{width:1280px;height:720px}#w svg{width:1280px;height:720px;display:block}
  </style></head><body><div id="w">${svg}</div>
  <script>
    (function(){
      var s=document.querySelector('#w svg');
      if(s&&s.pauseAnimations){try{s.pauseAnimations();s.setCurrentTime(${t});}catch(e){}}
    })();
  </script></body></html>`;
}

// Returns [{ t, media_type, data(base64) }] for the given sample times (seconds).
export async function renderFrames(svg, times = [0.3, 1.0, 2.2, 4.0]) {
  const bin = await findBrowser();
  if (!bin) {
    const err = new Error(
      "Animation validation needs a headless browser. Set CHROME_PATH or install Chrome/Chromium.",
    );
    err.statusCode = 501;
    throw err;
  }

  const dir = path.join(os.tmpdir(), "ssc-frames-" + randomUUID());
  await fs.mkdir(dir, { recursive: true });
  try {
    const frames = [];
    for (let i = 0; i < times.length; i++) {
      const t = times[i];
      const htmlPath = path.join(dir, `f${i}.html`);
      const pngPath = path.join(dir, `f${i}.png`);
      await fs.writeFile(htmlPath, frameHtml(svg, t), "utf8");
      await execFileP(
        bin,
        [
          "--headless",
          "--disable-gpu",
          "--no-sandbox",
          "--hide-scrollbars",
          "--force-device-scale-factor=1",
          "--window-size=1280,720",
          "--virtual-time-budget=800",
          `--screenshot=${pngPath}`,
          "file://" + htmlPath,
        ],
        { timeout: 20000 },
      );
      const buf = await fs.readFile(pngPath);
      frames.push({ t, media_type: "image/png", data: buf.toString("base64") });
    }
    return frames;
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
