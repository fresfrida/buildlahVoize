// Dev only: screenshot the built popup (dist/popup/popup.html) in each player state, in headless
// Chrome with a throwaway profile. A small `chrome` stub feeds each PlayerState; it lives only here.
// Usage: npm run build && node scripts/popup-shots.mjs <output-folder>
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const outDir = process.argv[2];
if (!outDir) {
  console.error("usage: node scripts/popup-shots.mjs <output-folder>");
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const base = {
  tabId: 1,
  title: "中美俄“三巨头”峰会结束：涉及乌克兰、伊朗议题，发表和平宣言承诺核对话",
  hostname: "www.bbc.com",
  language: "zh",
  languageChosenBy: "detected",
  targetLanguage: "original",
  mode: "full",
  progress: 0,
  voiceKey: "podcaster-f",
  speed: 1,
};

const STATES = {
  ready: { ...base, status: "idle", language: null },
  working: { ...base, status: "working", workingPhase: "extracting", language: null, progress: null },
  "translating-on-device": {
    ...base,
    status: "translating",
    targetLanguage: "en",
    translationEngine: "on-device",
    progress: null,
  },
  "translating-gemini": {
    ...base,
    status: "translating",
    targetLanguage: "ms",
    translationEngine: "gemini",
    progress: null,
  },
  playing: { ...base, status: "playing", progress: 0.42 },
  "playing-translated-free": {
    ...base,
    status: "playing",
    language: "en",
    targetLanguage: "en",
    translationEngine: "on-device",
    progress: 0.42,
  },
  "playing-translated-gemini": {
    ...base,
    status: "playing",
    language: "ms",
    targetLanguage: "ms",
    translationEngine: "gemini",
    progress: 0.42,
  },
  "summary-working": {
    ...base,
    title: "Q4 Architecture Review Notes",
    hostname: "docs.google.com",
    status: "working",
    workingPhase: "summarizing",
    mode: "summary",
    summaryReason: "google-docs",
    language: null,
    progress: null,
  },
  "summary-playing": {
    ...base,
    title: "Q4 Architecture Review Notes",
    hostname: "docs.google.com",
    status: "playing",
    mode: "summary",
    summaryReason: "google-docs",
    language: "en",
    targetLanguage: "original",
    voiceKey: "spooky",
    progress: 0.38,
  },
  "summary-paused": {
    ...base,
    title: "Annual Report 2026.pdf",
    hostname: "drive.google.com",
    status: "paused",
    mode: "summary",
    summaryReason: "drive-pdf",
    language: "en",
    targetLanguage: "zh",
    translationEngine: "gemini",
    progress: 0.65,
  },
  paused: { ...base, status: "paused", progress: 0.42 },
  ended: { ...base, status: "ended", progress: 1 },
  error: { ...base, status: "error", error: { kind: "speechFailed", detail: "voice not found" } },
  "cannot-read": { ...base, status: "error", title: "Extensions", hostname: "", language: null, error: { kind: "cannotRead" } },
  off: { ...base, status: "off", language: null },
  "site-choice": { ...base, status: "playing", progress: 0.1, language: "en", languageChosenBy: "site" },
  "playing-fun-breaking-news": { ...base, status: "playing", progress: 0.55, voiceKey: "breaking-news", speed: 1 },
  "playing-robot": { ...base, status: "playing", progress: 0.42, voiceKey: "robot", speed: 1.5 },
  "retired-voice-fallback": {
    ...base,
    status: "idle",
    language: null,
    voiceKey: "podcaster-f",
    retiredVoiceNotice: "Previous voice retired · switched to Podcaster F",
  },
  switching: { ...base, status: "playing", progress: 0.3, voiceKey: "robot", pendingVoice: "robot" },
  "switch-failed": { ...base, status: "playing", progress: 0.35, notice: "switchFailed" },
  "playing-standard": { ...base, status: "playing", progress: 0.42, voiceKey: "standard" },
  "no-free-voice": { ...base, status: "error", progress: 0, language: "ta", voiceKey: "standard", error: { kind: "noFreeVoice" } },
};

function installStub(state) {
  const listeners = [];
  window.chrome = {
    tabs: { query: async () => [{ id: state.tabId }] },
    runtime: {
      connect: () => ({
        onMessage: { addListener: (fn) => listeners.push(fn) },
        onDisconnect: { addListener: () => {} },
        postMessage: (command) => {
          if (command.type === "getState") setTimeout(() => listeners.forEach((fn) => fn({ type: "state", state })));
        },
      }),
    },
  };
}

const profile = mkdtempSync(join(tmpdir(), "voize-shots-"));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: profile, args: ["--no-first-run"] });
try {
  const url = pathToFileURL(resolve("dist/popup/popup.html")).href;
  for (const [name, state] of Object.entries(STATES)) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error" && !msg.text().includes("ERR_CONNECTION_REFUSED")) errors.push(msg.text());
    });
    await page.setViewport({ width: 360, height: 800, deviceScaleFactor: 2 });
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await page.evaluateOnNewDocument(installStub, state);
    await page.goto(url);
    await page.waitForSelector("#app:not([hidden])");
    if (errors.length > 0) {
      throw new Error(`Console/page errors in state ${name}: ${errors.join("; ")}`);
    }
    const body = await page.$("body");
    const file = join(outDir, `03-popup-${name}.png`);
    await body.screenshot({ path: file });
    console.log("saved", file);
    await page.close();
  }
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}
