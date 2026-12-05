/** Backend proxy base URL (Cloud Run or local server). Injected at build time; never holds secrets. */
export const BACKEND_URL =
  typeof __VOIZE_API_URL__ === "string" && __VOIZE_API_URL__
    ? __VOIZE_API_URL__.replace(/\/+$/, "")
    : "https://voize-361693071066.asia-southeast1.run.app";

/**
 * A safety ceiling, not a reading limit: a broken page with endless text stops here (200,000
 * characters is several hours of listening). The whole article is read; nothing tells the user
 * when this is hit. Inworld's 2,000-character request limit no longer applies, since every
 * request is one sentence (src/voice/chunks.ts).
 */
export const MAX_READ_CHARS = 200_000;
/**
 * Language detection looks at the start of the text only (the same window as the old 1,500 cap),
 * so a quote in another script deep in a long article doesn't change the language.
 */
export const LANGUAGE_SAMPLE_CHARS = 1500;

/**
 * How Pause works. "native": chrome.tts.pause()/resume().
 * "restart": stop, then on Play speak again from the start of the sentence that was playing.
 * "restart" is also used automatically when the service worker restarted while paused.
 */
export const PAUSE_METHOD: "native" | "restart" = "native";

/** Playback speeds offered in the player (Owner's list). Inworld plays them via playbackRate. */
export const SPEEDS = [0.5, 0.75, 1, 1.5, 2] as const;
export type Speed = (typeof SPEEDS)[number];
export const DEFAULT_SPEED: Speed = 1;

/**
 * Inworld synthesis in sentence chunks: one sentence per request, so the first audio and a voice
 * switch wait for one sentence only. false = the whole text in one request (the earlier
 * behaviour), as a one-line revert.
 */
export const CHUNKED_PLAYBACK = true;
/** The very first chunk is capped tighter so first audio starts quickly. */
export const FIRST_CHUNK_MAX = 90;
/** A sentence shorter than this is merged with the next one (fewer tiny requests). */
export const CHUNK_MIN = 40;
/** A sentence longer than this is split at a comma or space. */
export const CHUNK_MAX = 220;
/** Chunks synthesized ahead of the one playing. */
export const CHUNKS_AHEAD = 3;
/** Synthesized chunks kept in memory (voice + language + text), so switching back is instant and free. */
export const CHUNK_CACHE_SIZE = 30;
/** A voice or language switch gives up after this long and the old voice keeps reading. */
export const SWITCH_TIMEOUT_MS = 8000;
/** Fade out the old voice, then fade in the new one, over this long each (offscreen gain). */
export const SWITCH_FADE_MS = 120;
