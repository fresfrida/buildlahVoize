import { getVertexHeaders } from "../auth.js";
import {
  GEMINI_TTS_MODEL,
  resolveLanguageName,
  SupportedLanguage,
  vertexGenerateContentUrl,
} from "../config.js";
import { LruCache } from "../utils/lru.js";
import { pcmBase64ToWavBase64 } from "../utils/wav.js";

export type VoiceGroup = "free" | "fun" | "natural";

export interface VoiceOption {
  id: string;
  label: string;
  group: VoiceGroup;
  tagline: string;
  providerLabel: string;
  deprecated?: boolean;
}

export type ServerVoiceKey =
  | "breaking-news"
  | "gossip"
  | "drill-sarge"
  | "rapper"
  | "spooky"
  | "robot"
  | "podcaster-f"
  | "sweet-f"
  | "podcaster-m"
  | "sweet-m";

interface VoiceActingSpec {
  voiceName: string;
  styleInstruction: string;
}

export const VOICE_CATALOG: VoiceOption[] = [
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

export const SERVER_VOICE_MAP: Record<ServerVoiceKey, VoiceActingSpec> = {
  "breaking-news": {
    voiceName: "Fenrir",
    styleInstruction: "urgent 6pm breaking-news TV anchor, breathless authority",
  },
  gossip: {
    voiceName: "Zephyr",
    styleInstruction: "hushed bestie whisper, dramatic gasps and juicy pauses",
  },
  "drill-sarge": {
    voiceName: "Orus",
    styleInstruction: "barked boot-camp drill sergeant orders, zero chill",
  },
  rapper: {
    voiceName: "Puck",
    styleInstruction: "rhythmic hip-hop MC flow, punchy cadence",
  },
  spooky: {
    voiceName: "Charon",
    styleInstruction: "creepy campfire whisper, eerie suspenseful pauses",
  },
  robot: {
    voiceName: "Algenib",
    styleInstruction: "deadpan monotone metallic robot, clipped syllables",
  },
  "podcaster-f": {
    voiceName: "Aoede",
    styleInstruction: "warm, upbeat female podcast host",
  },
  "sweet-f": {
    voiceName: "Leda",
    styleInstruction: "calm, gentle, clear female narrator",
  },
  "podcaster-m": {
    voiceName: "Orus",
    styleInstruction: "engaging, upbeat male podcast host",
  },
  "sweet-m": {
    voiceName: "Achird",
    styleInstruction: "steady, warm male narrator",
  },
};

const VOICE_KEY_ALIASES: Record<string, ServerVoiceKey> = {
  scary: "spooky",
  drama: "breaking-news",
  comedian: "gossip",
};

export function resolveServerVoiceKey(key: unknown): ServerVoiceKey | null {
  if (typeof key !== "string") return null;
  if (key in SERVER_VOICE_MAP) return key as ServerVoiceKey;
  if (key in VOICE_KEY_ALIASES) return VOICE_KEY_ALIASES[key];
  return null;
}

export interface SynthesizeInput {
  text: string;
  voiceKey: ServerVoiceKey;
  language: SupportedLanguage;
}

export interface SynthesizeResult {
  audioBase64: string;
  mimeType: "audio/wav";
  cached: boolean;
  model: string;
}

export interface VoiceProvider {
  synthesize(input: SynthesizeInput): Promise<SynthesizeResult>;
}

interface TtsResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        inlineData?: {
          mimeType?: string;
          data?: string;
        };
      }>;
    };
  }>;
}

class TtsHttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const RETRY_DELAY_MS = 600;

function isRetryable(err: unknown): boolean {
  return err instanceof TtsHttpError && (err.status === 429 || err.status >= 500);
}

async function callVertexTts(
  model: string,
  styledPrompt: string,
  voiceName: string
): Promise<string> {
  const headers = await getVertexHeaders();
  const body = {
    contents: [{ role: "user", parts: [{ text: styledPrompt }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  };

  const res = await fetch(vertexGenerateContentUrl(model), {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new TtsHttpError(res.status, `TTS ${model} ${res.status}: ${errText.slice(0, 300)}`);
  }

  const json = (await res.json()) as TtsResponse;
  const inline = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
  if (!inline?.data) {
    throw new Error(`TTS ${model} returned no audio inlineData`);
  }

  return pcmBase64ToWavBase64(inline.data, 24000, 1, 16);
}

export class GeminiVoiceProvider implements VoiceProvider {
  private readonly cache = new LruCache<string, { audioBase64: string; model: string }>(50);

  async synthesize({ text, voiceKey, language }: SynthesizeInput): Promise<SynthesizeResult> {
    const cacheKey = `${voiceKey}:${language}:${text}`;
    const hit = this.cache.get(cacheKey);
    if (hit) {
      console.info(`[tts] voice=${voiceKey} model=${hit.model} cached=true`);
      return {
        audioBase64: hit.audioBase64,
        mimeType: "audio/wav",
        cached: true,
        model: hit.model,
      };
    }

    const spec = SERVER_VOICE_MAP[voiceKey];
    const langName = resolveLanguageName(language).englishName;
    const styledPrompt = `Style: ${spec.styleInstruction}. Read verbatim (${langName}): ${text}`;

    const model = GEMINI_TTS_MODEL;
    let audioBase64: string;

    try {
      audioBase64 = await callVertexTts(model, styledPrompt, spec.voiceName);
    } catch (err) {
      if (!isRetryable(err)) {
        console.info(`[tts] voice=${voiceKey} model=${model} cached=false failed: ${(err as Error).message}`);
        throw err;
      }
      // Same model, one retry: a different model would sound like a different voice.
      console.info(`[tts] voice=${voiceKey} model=${model} retrying once after: ${(err as Error).message}`);
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      audioBase64 = await callVertexTts(model, styledPrompt, spec.voiceName);
    }

    console.info(`[tts] voice=${voiceKey} model=${model} cached=false`);
    this.cache.set(cacheKey, { audioBase64, model });

    return {
      audioBase64,
      mimeType: "audio/wav",
      cached: false,
      model,
    };
  }
}
