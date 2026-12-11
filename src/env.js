// Minimal .env loader for local dev (zero dependencies).
// Imported for its side effect BEFORE any module that reads process.env at load
// time (e.g. store.js reads DATA_DIR). Real deployments inject env vars directly
// (OpenShift Secret), which take precedence — we only fill keys not already set.
import fs from "node:fs";

try {
  const text = fs.readFileSync(".env", "utf8");
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
} catch {
  /* no .env — fine */
}
