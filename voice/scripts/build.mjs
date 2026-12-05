// Bundles the extension into dist/. Never injects any API keys or secrets.
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";

const ENV_FILE = ".env.local";
const DEFAULT_API_URL = "https://voize-361693071066.asia-southeast1.run.app";

function readApiUrl() {
  if (process.env.VOIZE_API_URL) return process.env.VOIZE_API_URL.trim();
  if (!existsSync(ENV_FILE)) return DEFAULT_API_URL;
  for (const line of readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*VOIZE_API_URL\s*=\s*(.*)\s*$/);
    if (match) {
      const value = match[1].trim().replace(/^["']|["']$/g, "");
      if (value) return value;
    }
  }
  return DEFAULT_API_URL;
}

const apiUrl = readApiUrl();

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });

await build({
  entryPoints: { "background/service-worker": "src/background/service-worker.ts" },
  outdir: "dist",
  bundle: true,
  format: "esm",
  target: "chrome120",
  define: { __VOIZE_API_URL__: JSON.stringify(apiUrl) },
  logLevel: "warning",
});

// Injected into the clicked tab with chrome.scripting.executeScript: a classic script, not a module.
await build({
  entryPoints: { "extraction/inject": "src/extraction/inject.ts" },
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome120",
  logLevel: "warning",
});

// Popup player: a classic script (also loads from file:// for the screenshot check) and one CSS file.
await build({
  entryPoints: { "popup/popup": "src/popup/popup.ts" },
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome120",
  define: { __VOIZE_API_URL__: JSON.stringify(apiUrl) },
  logLevel: "warning",
});
await build({
  entryPoints: { "popup/popup": "src/popup/popup.css" },
  outdir: "dist",
  bundle: true,
  logLevel: "warning",
});

// Offscreen audio player for hosted voices.
await build({
  entryPoints: { "offscreen/offscreen": "src/offscreen/offscreen.ts" },
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome120",
  logLevel: "warning",
});

cpSync("src/popup/popup.html", "dist/popup/popup.html");
cpSync("src/offscreen/offscreen.html", "dist/offscreen/offscreen.html");
cpSync("src/manifest.json", "dist/manifest.json");
cpSync("src/icons", "dist/icons", { recursive: true, filter: (src) => !src.endsWith(".svg") });
console.log("built dist/");
