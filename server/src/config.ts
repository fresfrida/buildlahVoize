export const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT || "gdp-event-6c2kax";
export const PORT = Number(process.env.PORT) || 8080;

export const GEMINI_TEXT_MODEL = "gemini-3.5-flash";
export const GEMINI_TTS_PRIMARY_MODEL = "gemini-3.1-flash-tts-preview";
export const GEMINI_TTS_FALLBACK_MODEL = "gemini-2.5-flash-tts";

export function vertexGenerateContentUrl(model: string): string {
  return `https://aiplatform.googleapis.com/v1/projects/${PROJECT_ID}/locations/global/publishers/google/models/${model}:generateContent`;
}

export type SupportedLanguage = string;

export interface LanguageDisplayInfo {
  nativeName: string;
  englishName: string;
}

export const CURATED_LANGUAGES: Record<string, LanguageDisplayInfo> = {
  en: { nativeName: "English", englishName: "English" },
  zh: { nativeName: "中文", englishName: "Chinese" },
  ms: { nativeName: "Bahasa Melayu", englishName: "Malay" },
  id: { nativeName: "Bahasa Indonesia", englishName: "Indonesian" },
  ta: { nativeName: "தமிழ்", englishName: "Tamil" },
  ja: { nativeName: "日本語", englishName: "Japanese" },
  ko: { nativeName: "한국어", englishName: "Korean" },
  th: { nativeName: "ไทย", englishName: "Thai" },
  vi: { nativeName: "Tiếng Việt", englishName: "Vietnamese" },
  hi: { nativeName: "हिन्दी", englishName: "Hindi" },
  es: { nativeName: "Español", englishName: "Spanish" },
  fr: { nativeName: "Français", englishName: "French" },
  de: { nativeName: "Deutsch", englishName: "German" },
  pt: { nativeName: "Português", englishName: "Portuguese" },
  it: { nativeName: "Italiano", englishName: "Italian" },
  ar: { nativeName: "العربية", englishName: "Arabic" },
  ru: { nativeName: "Русский", englishName: "Russian" },
  nl: { nativeName: "Nederlands", englishName: "Dutch" },
  tr: { nativeName: "Türkçe", englishName: "Turkish" },
  pl: { nativeName: "Polski", englishName: "Polish" },
  tl: { nativeName: "Tagalog", englishName: "Tagalog" },
};

const TAG_ALIASES: Record<string, string> = {
  in: "id",
  zsm: "ms",
  fil: "tl",
  iw: "he",
  ji: "yi",
};

const BCP47_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;

const englishDisplayNames = new Intl.DisplayNames(["en"], { type: "language" });

export function normalizeLanguageTag(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/_/g, "-");
  if (!cleaned) return null;

  const [primaryRaw, regionRaw] = cleaned.split("-");
  const primaryLower = primaryRaw.toLowerCase();
  const primary = TAG_ALIASES[primaryLower] ?? primaryLower;
  const normalized = regionRaw ? `${primary}-${regionRaw}` : primary;

  if (!BCP47_PATTERN.test(normalized)) {
    return null;
  }
  return normalized;
}

export function resolveLanguageName(code: string): LanguageDisplayInfo {
  const normalized = normalizeLanguageTag(code) ?? "en";
  const primary = normalized.split("-")[0];

  const curated = CURATED_LANGUAGES[normalized] ?? CURATED_LANGUAGES[primary];
  if (curated) return curated;

  let englishName = normalized.toUpperCase();
  try {
    englishName = englishDisplayNames.of(normalized) ?? englishDisplayNames.of(primary) ?? englishName;
  } catch {
    // Fallback to uppercase tag
  }

  let nativeName = englishName;
  try {
    const localNames = new Intl.DisplayNames([normalized], { type: "language" });
    nativeName = localNames.of(normalized) ?? localNames.of(primary) ?? englishName;
  } catch {
    nativeName = englishName;
  }

  return { nativeName, englishName };
}

export const SUMMARY_PREFIX = "I can't read this word by word, so here's the summary. ";
