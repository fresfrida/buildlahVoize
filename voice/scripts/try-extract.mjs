// Dev only: run the built extraction (dist/extraction/inject.js) in the installed Chrome, headless,
// with a throwaway profile, then run the real language detection on the result. No TTS call.
// Usage: npm run build && node scripts/try-extract.mjs <url>
import { build } from "esbuild";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const INJECT = "dist/extraction/inject.js";

const url = process.argv[2];
if (!url) {
  console.error("usage: node scripts/try-extract.mjs <url>");
  process.exit(1);
}

// Bundle the real detection for Node so this script never copies the logic.
const detectFile = "node_modules/.cache/voice/detect.mjs";
mkdirSync("node_modules/.cache/voice", { recursive: true });
await build({ entryPoints: ["src/language/detect.ts"], outfile: detectFile, bundle: true, format: "esm", platform: "node", logLevel: "warning" });
const { detectLanguage } = await import(pathToFileURL(detectFile).href);

const profile = mkdtempSync(join(tmpdir(), "voice-check-"));
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  userDataDir: profile,
  args: ["--no-first-run", "--no-default-browser-check"],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(url, { waitUntil: "networkidle2", timeout: 45000 });
  await page.evaluate(readFileSync(INJECT, "utf8"));
  const result = await page.evaluate(() => {
    const extract = globalThis.__voizeExtract;
    delete globalThis.__voizeExtract;
    return extract ? extract() : null;
  });
  if (!result) throw new Error("extraction returned nothing");
  const language = detectLanguage(result.text, result.htmlLang);
  console.log("title:    ", result.title);
  console.log("htmlLang: ", result.htmlLang || "(none)");
  console.log("method:   ", result.method);
  console.log("language: ", language.code, language.sure ? "(sure)" : "(best guess)");
  console.log("length:   ", result.text.length);
  console.log("first 300:", result.text.slice(0, 300));
  console.log("last 120: ", result.text.slice(-120));
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}
