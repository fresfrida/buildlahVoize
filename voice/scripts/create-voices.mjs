// Dev only: create the 8 catalogue voices in the Owner's Inworld account (voice design, then
// publish), write each voice id into src/config/voices.ts, save previews for the Owner, then one
// synthesize check. Idempotent: entries that already have an inworldVoiceId are skipped.
// Reads INWORLD_API_KEY from .env.local by name; never prints it.
// Usage: node scripts/create-voices.mjs <preview-folder>
import { build } from "esbuild";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const API = "https://api.inworld.ai";
const VOICES_FILE = "src/config/voices.ts";
const DESIGN_GAP_MS = 31_000; // design is limited to about 2 per minute
const outDir = process.argv[2];
if (!outDir) {
  console.error("usage: node scripts/create-voices.mjs <preview-folder>");
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const PREVIEW_TEXT = {
  fun: "Oh boy, oh boy! Today's news is here, and you will not believe what happened in the park this morning. Flowers everywhere, and everybody came out to play!",
  natural: "Hi everyone, welcome back. Today I want to tell you about the city park, which is full of flowers this week. So many families came out to enjoy a walk in the warm afternoon sun.",
};
const CHECK_TEXT = "今天的新闻：城市的公园里开满了花，很多人来散步。";

function readKey() {
  if (!existsSync(".env.local")) return "";
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*INWORLD_API_KEY\s*=\s*(.*)\s*$/);
    if (match) return match[1].replace(/^["']|["']$/g, "");
  }
  return "";
}
const key = readKey();
if (!key) {
  console.error("INWORLD_API_KEY is not set in .env.local");
  process.exit(1);
}

async function call(path, body, attempt = 1) {
  const response = await fetch(API + path, {
    method: "POST",
    headers: { Authorization: `Basic ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.status === 429 && attempt <= 5) {
    const wait = 15_000 * attempt;
    console.log(`  429 rate limited, retrying in ${wait / 1000}s`);
    await sleep(wait);
    return call(path, body, attempt + 1);
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${path} → HTTP ${response.status}: ${json.message ?? "no message"}`);
  return json;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Loads the catalogue from the TypeScript source (bundled for Node, so the list is not copied). */
async function loadVoices() {
  const outfile = "node_modules/.cache/voice/voices.mjs";
  mkdirSync("node_modules/.cache/voice", { recursive: true });
  await build({ entryPoints: [VOICES_FILE], outfile, bundle: true, format: "esm", platform: "node", logLevel: "warning" });
  return (await import(`${pathToFileURL(outfile).href}?${Date.now()}`)).VOICES;
}

/** Preview file names for redesigns, so earlier previews of the same key are kept. */
const PREVIEW_NAME = { "podcaster-f": "podcaster-f-dj", "podcaster-m": "podcaster-m-dj", rapper: "rapper-hh" };

/** Voices still to design get 3 samples; all 3 are published so the Owner can pick one. */
const SAMPLES = 3;
const PREVIEW_BY_KEY = {
  robot: "Greetings. System report. The city park contains flowers. Many humans are walking. End of report. Processing complete.",
  scary: "Listen closely. The park is quiet tonight. The flowers do not move. And something is waiting, there, in the dark.",
  "sweet-f": "Hey you. I was just thinking about you. The park is full of flowers today, and I wish you were here to walk with me in the sun.",
  "sweet-m": "Hey you. I was just thinking about you. The park is full of flowers today, and I wish you were here to walk with me in the sun.",
  "podcaster-f": "Good morning, good morning! You're tuned in to the drive-time show, and wow, do we have a beautiful day for you. The park is in full bloom, so get out there!",
  "podcaster-m": "Good morning, good morning! You're tuned in to the drive-time show, and wow, do we have a beautiful day for you. The park is in full bloom, so get out there!",
  rapper: "Yo, check it, today's news is fresh, the park's in bloom and the city's blessed, families rolling out with the sun on the street, flowers on the corner, now that's the beat.",
};

function writeVoiceIds(voiceKey, voiceIds) {
  const source = readFileSync(VOICES_FILE, "utf8");
  const pattern = new RegExp(`(key: "${voiceKey}",[\\s\\S]*?inworldVoiceId: )""(,\\s*inworldCandidates: )\\[\\]`);
  if (!pattern.test(source)) throw new Error(`could not find empty inworldVoiceId and inworldCandidates for ${voiceKey}`);
  writeFileSync(VOICES_FILE, source.replace(pattern, `$1${JSON.stringify(voiceIds[0])}$2${JSON.stringify(voiceIds)}`));
}

let designed = 0;
for (const voice of await loadVoices()) {
  if (!voice.designPrompt) {
    console.log(`${voice.key}: system voice ${voice.inworldVoiceId}, nothing to design`);
    continue;
  }
  if (voice.inworldVoiceId) {
    console.log(`${voice.key}: already ${voice.inworldVoiceId}, skipped`);
    continue;
  }
  if (designed > 0) await sleep(DESIGN_GAP_MS);
  designed++;
  const design = await call("/voices/v1/voices:design", {
    designPrompt: voice.designPrompt,
    previewText: PREVIEW_BY_KEY[voice.key] ?? PREVIEW_TEXT[voice.group],
    languageCode: "en-US",
    voiceDesignConfig: { numberOfSamples: SAMPLES },
  });
  const previews = design.previewVoices ?? [];
  if (previews.length === 0) throw new Error(`${voice.key}: design returned no preview`);
  const ids = [];
  for (const [index, preview] of previews.entries()) {
    writeFileSync(join(outDir, `${PREVIEW_NAME[voice.key] ?? voice.key}-${index + 1}.wav`), Buffer.from(preview.previewAudio ?? "", "base64")); // previews come back as WAV
    const published = await call(`/voices/v1/voices/${encodeURIComponent(preview.voiceId)}:publish`, {
      displayName: `Voice ${voice.label} ${index + 1}`,
      description: voice.designPrompt,
      tags: ["voice-hackathon"],
    });
    ids.push(published.voiceId ?? preview.voiceId);
  }
  writeVoiceIds(voice.key, ids);
  console.log(`${voice.key}: ${ids.join(", ")} (${previews.length} previews saved; sample 1 in use)`);
}

const voices = await loadVoices();
const reporter = voices.find((voice) => voice.key === "podcaster-f");
const check = await call("/tts/v1/voice", {
  text: CHECK_TEXT,
  voiceId: reporter.inworldVoiceId,
  modelId: "inworld-tts-2",
  language: "zh-CN",
  audioConfig: { audioEncoding: "MP3", bitRate: 64000 },
  timestampType: "WORD",
});
writeFileSync(join(outDir, "check-zh.mp3"), Buffer.from(check.audioContent ?? "", "base64"));
console.log(`check-zh: ${reporter.inworldVoiceId}, processedCharactersCount ${check.usage?.processedCharactersCount}, words ${check.timestampInfo?.wordAlignment?.words?.length ?? "none"}`);
