// Dev only: render a Robot preview through the real robot effect (src/offscreen/robot-effect.ts)
// with an OfflineAudioContext in headless Chrome (throwaway profile), and save it as WAV.
// Usage: node scripts/robot-effect-check.mjs <input.wav> <output.wav> [seconds]
import { build } from "esbuild";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const [input, output, secondsArg] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: node scripts/robot-effect-check.mjs <input.wav> <output.wav> [seconds]");
  process.exit(1);
}
const seconds = Number(secondsArg ?? 10);

// The effect module, bundled unchanged for the page.
const bundle = await build({
  entryPoints: ["src/offscreen/robot-effect.ts"],
  bundle: true,
  format: "iife",
  globalName: "RobotEffect",
  write: false,
  logLevel: "warning",
});
const effectCode = bundle.outputFiles[0].text;

const profile = mkdtempSync(join(tmpdir(), "voice-effect-"));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: profile });
try {
  const page = await browser.newPage();
  await page.evaluate(effectCode);
  const wavBase64 = await page.evaluate(async (inputBase64, renderSeconds) => {
    const bytes = Uint8Array.from(atob(inputBase64), (c) => c.charCodeAt(0));
    const decoded = await new AudioContext().decodeAudioData(bytes.buffer);
    const length = Math.min(decoded.length, Math.round(renderSeconds * decoded.sampleRate));
    const offline = new OfflineAudioContext(1, length, decoded.sampleRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    RobotEffect.connectRobotEffect(offline, source, offline.destination);
    source.start();
    const rendered = (await offline.startRendering()).getChannelData(0);

    // 16-bit PCM WAV.
    const view = new DataView(new ArrayBuffer(44 + rendered.length * 2));
    const text = (offset, s) => [...s].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
    text(0, "RIFF"); view.setUint32(4, 36 + rendered.length * 2, true); text(8, "WAVE"); text(12, "fmt ");
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, offline.sampleRate, true); view.setUint32(28, offline.sampleRate * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, rendered.length * 2, true);
    rendered.forEach((sample, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true));
    let binary = "";
    const out = new Uint8Array(view.buffer);
    for (let i = 0; i < out.length; i += 0x8000) binary += String.fromCharCode(...out.subarray(i, i + 0x8000));
    return btoa(binary);
  }, readFileSync(input).toString("base64"), seconds);
  writeFileSync(output, Buffer.from(wavBase64, "base64"));
  console.log(`saved ${output} (${seconds} s max)`);
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}
