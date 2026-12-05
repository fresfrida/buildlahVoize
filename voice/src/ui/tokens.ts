// Badge colours and every user-facing string (voize-uiux-spec.md §2, §3, §5, §6).
// CSS values (colours, type, spacing, radius) live in tokens.css.
export const BADGE_COLORS = {
  working: "#B45309",
  speaking: "#0F766E",
  unknownLanguage: "#B45309",
  error: "#B42318",
  off: "#6B665E",
} as const;

export const BADGE_TEXT = {
  working: "…",
  unknownLanguage: "?",
  error: "!",
  off: "OFF",
} as const;

export const TOOLTIPS = {
  idle: "Voize: open the player to read this page aloud",
  working: "Voize: getting the page ready…",
  translating: (lang: string) => `Voize: translating to ${lang}…`,
  speaking: (nativeName: string, englishName: string, providerLabel: string) =>
    `Voize: reading in ${nativeName} · ${englishName}, voiced by ${providerLabel}.`,
  summarySpeaking: (providerLabel: string) =>
    `Voize: reading Gemini 3.5 Flash summary, voiced by ${providerLabel}.`,
  unknownLanguage: "Voize: can't tell this page's language. Pick one in the player.",
  noFreeVoice: "Voize: this language needs a Gemini voice. Pick one in the player.",
  error: (reason: string) => `Voize: ${reason}. Open the player to try again.`,
  off: "Voize is off: no audio, no API calls. Switch it on in the player.",
} as const;

/** Short reasons for each error kind, shown in the player and the error tooltip. */
export const ERROR_REASONS = {
  noText: "No readable text on this page",
  cannotRead: "Can't read or summarize this page",
  unknownLanguage: "Can't tell this page's language. Pick one below",
  noFreeVoice: "This language needs a Gemini voice",
  speechFailed: "The voice could not speak",
} as const;

export const PROVIDER_LABELS = {
  browser: "your computer's voice",
  "google-tts": "Gemini 2.5 Flash TTS",
} as const;

/** Popup player copy. */
export const PLAYER_TEXT = {
  appName: "Voize",
  status: {
    idle: "Ready",
    working: "Getting the page ready…",
    summarizing: "Summarizing blocked page…",
    translating: (lang: string) => `Translating to ${lang}…`,
    playing: "Speaking",
    summaryPlaying: "Speaking summary",
    paused: "Paused",
    summaryPaused: "Summary paused",
    ended: "Finished. Play again",
    off: "Voize is off: no audio, no API calls",
  },
  /** Summary mode banner copy (voize-uiux-spec.md §3.2 & §6.2). */
  summaryNoticeLead: "Summary mode",
  summaryNoticeBody: "· Full text is blocked here — summarized by Gemini 3.5 Flash.",
  /** While the old voice keeps reading and the new one is being prepared. */
  switchingTo: (voice: string) => `Switching to ${voice}…`,
  /** The new voice was not ready in time; the old voice keeps reading. */
  switchFailed: "Couldn't switch voice. Try again.",
  untitledPage: "This page",
  play: "Play",
  pause: "Pause",
  stop: "Stop",
  languageLabel: "Page lang",
  autoLanguage: "Auto (detect)",
  detectedSuffix: "(detected)",
  translateLabel: "Translate",
  originalLanguage: "Original (no translation)",
  translateOptions: {
    en: "English (EN)",
    zh: "中文 · Chinese (ZH)",
    ms: "Bahasa Melayu (MS)",
    ta: "தமிழ் · Tamil (TA)",
    id: "Bahasa Indonesia (ID)",
  },
  enginePills: {
    original: "Original audio",
    onDevice: "Chrome AI · Free",
    gemini: "Gemini 3.5 Flash",
  },
  switchLabel: "Voize on",
  switchOn: "On",
  switchOff: "Off",
  providerPrefix: "voiced by ",
  summaryProviderPrefix: "summarized by Gemini 3.5 Flash · voiced by ",
  providerVoiceSeparator: " · ",
  voiceLabel: "Voice",
  speedLabel: "Speed",
  /** Speed labels: "0.5×", "0.75×", "1×", "1.5×", "2×". */
  speedSuffix: "×",
  voiceGroups: { free: "Free", fun: "Fun", natural: "Natural" },
  progressLabel: "Reading progress",
} as const;
