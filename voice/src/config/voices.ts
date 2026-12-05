// Dynamic + bundled voice catalog (voize-uiux-spec.md §6.1).
// Bundled VOICES work offline instantly; GET ${BACKEND_URL}/api/voices refreshes asynchronously
// and caches into storage.local so retired voices fall back cleanly.
import { BACKEND_URL } from "./constants";
import { platform } from "../platform";

export type VoiceGroup = "free" | "fun" | "natural";
/** Who speaks a voice: "browser" is the computer's own voice via local TTS (free); "google-tts" calls Gemini TTS. */
export type VoiceProviderName = "browser" | "google-tts";

/** Unified catalog schema shared with GET /api/voices (voize-uiux-spec.md §6.1). */
export interface VoiceOption {
  id: string;
  label: string;
  group: VoiceGroup;
  tagline: string;
  providerLabel: string;
  deprecated?: boolean;
  provider?: VoiceProviderName;
  geminiVoiceName?: string;
  stylePrompt?: string;
  effect?: "robot";
}

export interface VoiceEntry {
  key: string;
  label: string;
  group: VoiceGroup;
  provider: VoiceProviderName;
  /** 1-line vibe cue shown under chips & in title tooltip. */
  tagline: string;
  /** Gemini / Cloud TTS voice name and style prompt sent to POST /api/tts. */
  geminiVoiceName?: string;
  stylePrompt?: string;
  /** A playback effect applied in the offscreen document (google-tts voice only). */
  effect?: "robot";
  /** Pitch and rate for local browser TTS: the Standard voice's settings, and a fallback feel for the others. */
  browser: { pitch: number; rate: number };
  deprecated?: boolean;
}

export const VOICES: VoiceEntry[] = [
  {
    key: "standard",
    label: "Standard",
    group: "free",
    provider: "browser",
    tagline: "Your computer's built-in voice · Free & private",
    browser: { pitch: 1, rate: 1 },
  },
  // Fun voices
  {
    key: "breaking-news",
    label: "Breaking News",
    group: "fun",
    provider: "google-tts",
    tagline: "Urgent live anchor — breathless, rapid-fire headlines",
    geminiVoiceName: "Orus",
    stylePrompt: "Urgent live breaking-news TV anchor — breathless, dramatic, rapid-fire headline delivery",
    browser: { pitch: 0.95, rate: 1.15 },
  },
  {
    key: "gossip",
    label: "Gossip",
    group: "fun",
    provider: "google-tts",
    tagline: "Whispering bestie spilling tea — juicy & dramatic",
    geminiVoiceName: "Aoede",
    stylePrompt: "Whispering bestie spilling shocking gossip — conspiratorial, expressive, juicy dramatic pauses",
    browser: { pitch: 1.15, rate: 1.05 },
  },
  {
    key: "drill-sarge",
    label: "Drill Sarge",
    group: "fun",
    provider: "google-tts",
    tagline: "Barking boot-camp sergeant — loud & commanding",
    geminiVoiceName: "Fenrir",
    stylePrompt: "Barking boot-camp drill sergeant — clipped, intense, gravelly, high-energy commanding cadence",
    browser: { pitch: 0.7, rate: 1.1 },
  },
  {
    key: "rapper",
    label: "Rapper",
    group: "fun",
    provider: "google-tts",
    tagline: "Rhythmic bar-spitting flow — punchy cadence",
    geminiVoiceName: "Puck",
    stylePrompt: "Rhythmic hip-hop MC — punchy bars, brisk beat, street-smart swagger and confident flow",
    browser: { pitch: 1.1, rate: 1.2 },
  },
  {
    key: "spooky",
    label: "Spooky",
    group: "fun",
    provider: "google-tts",
    tagline: "Creepy campfire whisper — eerie & slow",
    geminiVoiceName: "Charon",
    stylePrompt: "Creepy campfire whisper — eerie, slow, suspenseful horror narrator with ominous pauses",
    browser: { pitch: 0.4, rate: 0.8 },
  },
  {
    key: "robot",
    label: "Robot",
    group: "fun",
    provider: "google-tts",
    tagline: "Deadpan metallic bot — glitchy & precise",
    geminiVoiceName: "Fenrir",
    stylePrompt: "Deadpan metallic bot — flat monotone, clipped mechanical pacing, cold and emotionless",
    effect: "robot",
    browser: { pitch: 0.5, rate: 0.85 },
  },
  // Natural voices
  {
    key: "podcaster-f",
    label: "Podcaster F",
    group: "natural",
    provider: "google-tts",
    tagline: "Warm conversational studio host (Female)",
    geminiVoiceName: "Aoede",
    stylePrompt: "Warm conversational studio host (Female) — upbeat, articulate, lively podcast delivery",
    browser: { pitch: 1, rate: 1 },
  },
  {
    key: "sweet-f",
    label: "Female",
    group: "natural",
    provider: "google-tts",
    tagline: "Calm, clear narrator (Female)",
    geminiVoiceName: "Kore",
    stylePrompt: "Calm, clear narrator (Female) — warm, gentle, relaxed pacing",
    browser: { pitch: 1.15, rate: 0.95 },
  },
  {
    key: "podcaster-m",
    label: "Podcaster M",
    group: "natural",
    provider: "google-tts",
    tagline: "Engaging studio host (Male)",
    geminiVoiceName: "Puck",
    stylePrompt: "Engaging studio host (Male) — bright, charismatic, crisp studio podcast delivery",
    browser: { pitch: 0.85, rate: 1 },
  },
  {
    key: "sweet-m",
    label: "Male",
    group: "natural",
    provider: "google-tts",
    tagline: "Steady, grounded narrator (Male)",
    geminiVoiceName: "Charon",
    stylePrompt: "Steady, grounded narrator (Male) — calm, warm, reassuring pacing",
    browser: { pitch: 0.9, rate: 0.95 },
  },
];

/** Installs with no saved voice get the free voice; a saved choice is kept. */
export const DEFAULT_VOICE_KEY = "standard";
export const RETIRED_FALLBACK_KEY = "podcaster-f";

/** Keys of older voices mapped cleanly to their successors so stored settings never break. */
export const RENAMED_VOICES: Record<string, string> = {
  scary: "spooky",
  drama: "breaking-news",
  comedian: "gossip",
  "gentle-f": "sweet-f",
  "gentle-m": "sweet-m",
};

const CATALOG_STORAGE_KEY = "voizeVoiceCatalog";
const CATALOG_FETCH_TIMEOUT_MS = 3000;

let cachedRemoteVoices: VoiceEntry[] | null = null;

function mapRemoteOption(opt: VoiceOption): VoiceEntry {
  const local = VOICES.find((v) => v.key === opt.id);
  const provider: VoiceProviderName =
    opt.provider ?? (opt.id === "standard" || opt.providerLabel === "your computer's voice" ? "browser" : "google-tts");
  return {
    key: opt.id,
    label: opt.label,
    group: opt.group,
    provider,
    tagline: opt.tagline,
    geminiVoiceName: opt.geminiVoiceName ?? local?.geminiVoiceName,
    stylePrompt: opt.stylePrompt ?? local?.stylePrompt,
    effect: opt.effect ?? local?.effect ?? (opt.id === "robot" ? "robot" : undefined),
    browser: local?.browser ?? { pitch: 1, rate: 1 },
    deprecated: opt.deprecated,
  };
}

/** Active (non-deprecated) voices, preferring cached remote catalog with bundled VOICES fallback. */
export function getActiveVoices(): VoiceEntry[] {
  const source = cachedRemoteVoices && cachedRemoteVoices.length > 0 ? cachedRemoteVoices : VOICES;
  const active = source.filter((v) => !v.deprecated);
  return active.length > 0 ? active : VOICES;
}

export function isKnownVoiceKey(key: string): boolean {
  const mapped = RENAMED_VOICES[key] ?? key;
  return getActiveVoices().some((voice) => voice.key === mapped);
}

/** Resolves a stored voice key; reports a calm retired notice if missing or deprecated. */
export function resolveVoiceChoice(key: string | undefined): {
  voice: VoiceEntry;
  retiredNotice?: string;
} {
  const active = getActiveVoices();
  if (!key) {
    return { voice: active.find((v) => v.key === DEFAULT_VOICE_KEY) ?? active[0] };
  }
  const mapped = RENAMED_VOICES[key] ?? key;
  const found = active.find((v) => v.key === mapped);
  if (found) return { voice: found };

  const deprecatedInRemote = cachedRemoteVoices?.find((v) => v.key === mapped && v.deprecated);
  const fallback =
    (deprecatedInRemote
      ? active.find((v) => v.group === deprecatedInRemote.group && v.key !== DEFAULT_VOICE_KEY)
      : undefined) ??
    active.find((v) => v.key === RETIRED_FALLBACK_KEY) ??
    active.find((v) => v.key === DEFAULT_VOICE_KEY) ??
    active[0];

  return {
    voice: fallback,
    retiredNotice: `Previous voice retired · switched to ${fallback.label}`,
  };
}

/** The voice for a stored key; a replaced key maps to its successor, anything unknown to fallback. */
export function voiceByKey(key: string | undefined): VoiceEntry {
  return resolveVoiceChoice(key).voice;
}

/** Loads cached catalog from storage.local (instant, offline-safe). */
export async function loadCachedVoiceCatalog(): Promise<VoiceEntry[]> {
  try {
    const stored = await platform.storage.localGet([CATALOG_STORAGE_KEY]);
    const list = stored[CATALOG_STORAGE_KEY];
    if (Array.isArray(list) && list.length > 0) {
      cachedRemoteVoices = (list as VoiceOption[]).map(mapRemoteOption);
    }
  } catch {
    // Storage unavailable (e.g. popup screenshot stub): keep bundled VOICES.
  }
  return getActiveVoices();
}

/** Softly fetches GET ${BACKEND_URL}/api/voices, caches it, and returns updated active voices. */
export async function refreshVoiceCatalog(): Promise<VoiceEntry[]> {
  if (typeof location !== "undefined" && location.protocol === "file:") return getActiveVoices();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CATALOG_FETCH_TIMEOUT_MS);
    const res = await fetch(`${BACKEND_URL}/api/voices`, { signal: controller.signal }).finally(() =>
      clearTimeout(timer),
    );
    if (!res.ok) return getActiveVoices();
    const data = (await res.json()) as unknown;
    const rawList = Array.isArray(data)
      ? data
      : data && typeof data === "object" && Array.isArray((data as { voices?: unknown }).voices)
        ? (data as { voices: unknown[] }).voices
        : null;
    if (!rawList || rawList.length === 0) return getActiveVoices();
    const options = rawList.filter(
      (item): item is VoiceOption =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as VoiceOption).id === "string" &&
        typeof (item as VoiceOption).label === "string" &&
        ["free", "fun", "natural"].includes((item as VoiceOption).group),
    );
    if (options.length === 0) return getActiveVoices();
    cachedRemoteVoices = options.map(mapRemoteOption);
    try {
      await platform.storage.localSet({ [CATALOG_STORAGE_KEY]: options });
    } catch {
      // Ignore storage write failures in stub contexts.
    }
  } catch {
    // Offline or backend not running: silently keep cached/bundled catalog.
  }
  return getActiveVoices();
}
