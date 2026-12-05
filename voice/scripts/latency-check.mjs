// Dev only: time first-chunk synthesis for one ~120-character Mandarin sentence with Podcaster F,
// on inworld-tts-2 and inworld-tts-2-flash (3 runs each), and save one flash sample.
// Reads INWORLD_API_KEY from .env.local by name; never prints it.
// Usage: node scripts/latency-check.mjs <output-folder>
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const outDir = process.argv[2];
if (!outDir) {
  console.error("usage: node scripts/latency-check.mjs <output-folder>");
  process.exit(1);
}
const SENTENCE = "今天早上，城市公园里的樱花全部盛开了，很多家庭带着孩子来散步拍照，公园管理处说这个周末还会举办音乐会和美食市集，欢迎大家一起来参加，感受春天的美好气氛。";
const MODELS = ["inworld-tts-2", "inworld-tts-2-flash"];
const RUNS = 3;

const key = (readFileSync(".env.local", "utf8").match(/^\s*INWORLD_API_KEY\s*=\s*(.*)$/m)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
if (!key) {
  console.error("INWORLD_API_KEY is not set in .env.local");
  process.exit(1);
}
mkdirSync("node_modules/.cache/voice", { recursive: true });
await build({ entryPoints: ["src/config/voices.ts"], outfile: "node_modules/.cache/voice/voices-latency.mjs", bundle: true, format: "esm", platform: "node", logLevel: "warning" });
const { voiceByKey } = await import(pathToFileURL("node_modules/.cache/voice/voices-latency.mjs").href);
const voiceId = voiceByKey("podcaster-f").inworldVoiceId;

console.log(`sentence: ${SENTENCE.length} characters, voice podcaster-f`);
let characters = 0;
for (const modelId of MODELS) {
  const times = [];
  for (let run = 0; run < RUNS; run++) {
    const started = performance.now();
    const response = await fetch("https://api.inworld.ai/tts/v1/voice", {
      method: "POST",
      headers: { Authorization: `Basic ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: SENTENCE, voiceId, modelId, language: "zh-CN", audioConfig: { audioEncoding: "MP3", bitRate: 64000 }, timestampType: "WORD" }),
    });
    const json = await response.json().catch(() => ({}));
    const ms = Math.round(performance.now() - started);
    if (!response.ok) {
      console.log(`${modelId} run ${run + 1}: HTTP ${response.status} ${json.message ?? ""}`);
      continue;
    }
    characters += json.usage?.processedCharactersCount ?? 0;
    times.push(ms);
    if (modelId.endsWith("flash") && run === 0) writeFileSync(join(outDir, "flash-check.mp3"), Buffer.from(json.audioContent, "base64"));
  }
  console.log(`${modelId}: ${times.map((t) => `${t} ms`).join(", ")}${times.length ? ` (median ${times.sort((a, b) => a - b)[Math.floor(times.length / 2)]} ms)` : ""}`);
}
console.log(`characters: ${characters}`);
