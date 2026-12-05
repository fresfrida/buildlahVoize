export type VoiceGroup = "free" | "fun" | "natural";

export type VoiceKey = string;

export interface VoiceOption {
  id: string;
  label: string;
  group: VoiceGroup;
  tagline: string;
  providerLabel: string;
  deprecated?: boolean;
}

export const DEFAULT_VOICES: VoiceOption[] = [
  {
    id: "standard",
    label: "Standard",
    group: "free",
    tagline: "Your computer's built-in voice · Free & offline",
    providerLabel: "your computer's voice",
  },
  {
    id: "breaking-news",
    label: "Breaking News",
    group: "fun",
    tagline: "Urgent 6pm TV anchor — turns any page into a global crisis",
    providerLabel: "Gemini Flash TTS",
  },
  {
    id: "gossip",
    label: "Gossip",
    group: "fun",
    tagline: "Hushed bestie whisper — dramatic gasps & juicy pauses",
    providerLabel: "Gemini Flash TTS",
  },
  {
    id: "drill-sarge",
    label: "Drill Sarge",
    group: "fun",
    tagline: "Barked boot-camp orders — zero chill, maximum intensity",
    providerLabel: "Gemini Flash TTS",
  },
  {
    id: "rapper",
    label: "Rapper",
    group: "fun",
    tagline: "Rhythmic bar-spitting flow — punchy hip-hop cadence",
    providerLabel: "Gemini Flash TTS",
  },
  {
    id: "spooky",
    label: "Spooky",
    group: "fun",
    tagline: "Creepy campfire whisper — eerie pauses & suspense",
    providerLabel: "Gemini Flash TTS",
  },
  {
    id: "robot",
    label: "Robot",
    group: "fun",
    tagline: "Deadpan metallic bot — glitchy & overly literal",
    providerLabel: "Gemini Flash TTS",
  },
  {
    id: "podcaster-f",
    label: "Podcaster F",
    group: "natural",
    tagline: "Warm conversational studio host (Female)",
    providerLabel: "Gemini Flash TTS",
  },
  {
    id: "sweet-f",
    label: "Female",
    group: "natural",
    tagline: "Calm, clear editorial narrator (Female)",
    providerLabel: "Gemini Flash TTS",
  },
  {
    id: "podcaster-m",
    label: "Podcaster M",
    group: "natural",
    tagline: "Engaging studio host (Male)",
    providerLabel: "Gemini Flash TTS",
  },
  {
    id: "sweet-m",
    label: "Male",
    group: "natural",
    tagline: "Steady, grounded editorial narrator (Male)",
    providerLabel: "Gemini Flash TTS",
  },
];

export const VOICE_GROUPS: Array<{ key: VoiceGroup; label: string }> = [
  { key: "free", label: "Free" },
  { key: "fun", label: "Fun" },
  { key: "natural", label: "Natural" },
];

export const SPEED_OPTIONS = [0.5, 0.75, 1, 1.5, 2] as const;
export type PlaybackSpeed = (typeof SPEED_OPTIONS)[number];

export const VOICE_STORAGE_KEY = "voize:selectedVoiceId";

export function isBrowserVoice(voiceId: string): boolean {
  return voiceId === "standard";
}

export function getVoiceById(voices: VoiceOption[], id: string): VoiceOption {
  return (
    voices.find((v) => v.id === id && !v.deprecated) ??
    voices.find((v) => !v.deprecated) ??
    DEFAULT_VOICES[0]
  );
}

/**
 * Resolves a persisted voice ID against the live catalog, falling back gracefully if missing or deprecated.
 */
export function resolvePersistedVoice(
  catalog: VoiceOption[],
  persistedId: string | null
): { voice: VoiceOption; fallbackNotice: string | null } {
  const active = catalog.filter((v) => !v.deprecated);
  if (!persistedId) {
    return {
      voice: active.find((v) => v.id === "standard") ?? active[0] ?? DEFAULT_VOICES[0],
      fallbackNotice: null,
    };
  }

  const exact = active.find((v) => v.id === persistedId);
  if (exact) {
    return { voice: exact, fallbackNotice: null };
  }

  const deprecatedEntry = catalog.find((v) => v.id === persistedId);
  const sameGroup = deprecatedEntry
    ? active.find((v) => v.group === deprecatedEntry.group)
    : undefined;
  const fallback =
    sameGroup ??
    active.find((v) => v.id === "podcaster-f") ??
    active.find((v) => v.id === "standard") ??
    active[0] ??
    DEFAULT_VOICES[0];

  return {
    voice: fallback,
    fallbackNotice: `Previous voice retired · switched to ${fallback.label}`,
  };
}
