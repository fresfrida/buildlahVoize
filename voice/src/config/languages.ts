/**
 * Curated global language catalog plus dynamic BCP-47 fallback via Intl.DisplayNames.
 * Singapore's 4 official languages + Indonesian sit first; 16 major global languages follow.
 */
export type SupportedLanguage = string;

/** Malay and Indonesian share most common words; they are told apart inside this family. */
export type LanguageFamily = "malay";

export interface LanguageInfo {
  code: SupportedLanguage;
  nativeName: string;
  englishName: string;
  /** How the language is named in the player's language list. */
  label: string;
  /** Badge text while speaking, in the language's own script or ISO code. */
  badge: string;
  /** BCP 47 tag for browser TTS / Google TTS. */
  ttsLang: string;
  /** Spoken short ending cue when a read finishes naturally. */
  finishedCue: string;
  /** Primary subtags of the page's `lang` attribute that mean this language. */
  htmlLangTags: string[];
  /** Very common words, used to tell Latin-script languages apart. Empty for non-Latin scripts. */
  commonWords: string[];
  /** Languages in one family share commonWords and are then told apart by distinguishingWords. */
  family?: LanguageFamily;
  distinguishingWords?: string[];
}

export const BCP47_TAG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;

/** Shared by Malay and Indonesian: they count for the family, not for either language. */
const MALAY_FAMILY_WORDS = ["yang", "dan", "di", "ini", "itu", "untuk", "dengan", "dari", "tidak", "akan"];

export const LANGUAGES: Record<string, LanguageInfo> = {
  en: {
    code: "en", nativeName: "English", englishName: "English", label: "English", badge: "EN", ttsLang: "en-US",
    finishedCue: "Finished.",
    htmlLangTags: ["en"],
    commonWords: ["the", "and", "of", "to", "is", "in", "that", "for", "with", "this"],
  },
  zh: {
    code: "zh", nativeName: "中文", englishName: "Chinese", label: "中文 · Chinese", badge: "中文", ttsLang: "zh-CN",
    finishedCue: "朗读完毕。",
    htmlLangTags: ["zh"], commonWords: [],
  },
  ms: {
    code: "ms", nativeName: "Bahasa Melayu", englishName: "Malay", label: "Bahasa Melayu · Malay", badge: "MS", ttsLang: "ms-MY",
    finishedCue: "Selesai.",
    htmlLangTags: ["ms", "zsm"],
    commonWords: MALAY_FAMILY_WORDS,
    family: "malay",
    distinguishingWords: ["kerana", "boleh", "sahaja", "bahawa", "selepas", "wang", "polis", "pejabat", "kerajaan", "ialah"],
  },
  ta: {
    code: "ta", nativeName: "தமிழ்", englishName: "Tamil", label: "தமிழ் · Tamil", badge: "TA", ttsLang: "ta-IN",
    finishedCue: "முடிந்தது.",
    htmlLangTags: ["ta"], commonWords: [],
  },
  id: {
    code: "id", nativeName: "Bahasa Indonesia", englishName: "Indonesian", label: "Bahasa Indonesia", badge: "ID", ttsLang: "id-ID",
    finishedCue: "Selesai.",
    htmlLangTags: ["id", "in"],
    commonWords: MALAY_FAMILY_WORDS,
    family: "malay",
    distinguishingWords: ["karena", "bisa", "saja", "bahwa", "setelah", "uang", "polisi", "kantor", "pemerintah", "adalah"],
  },
  ja: {
    code: "ja", nativeName: "日本語", englishName: "Japanese", label: "日本語 · Japanese", badge: "JA", ttsLang: "ja-JP",
    finishedCue: "読み終わりました。",
    htmlLangTags: ["ja"], commonWords: [],
  },
  ko: {
    code: "ko", nativeName: "한국어", englishName: "Korean", label: "한국어 · Korean", badge: "KO", ttsLang: "ko-KR",
    finishedCue: "읽기가 끝났습니다.",
    htmlLangTags: ["ko"], commonWords: [],
  },
  th: {
    code: "th", nativeName: "ไทย", englishName: "Thai", label: "ไทย · Thai", badge: "TH", ttsLang: "th-TH",
    finishedCue: "อ่านจบแล้ว",
    htmlLangTags: ["th"], commonWords: [],
  },
  vi: {
    code: "vi", nativeName: "Tiếng Việt", englishName: "Vietnamese", label: "Tiếng Việt · Vietnamese", badge: "VI", ttsLang: "vi-VN",
    finishedCue: "Đã đọc xong.",
    htmlLangTags: ["vi"],
    commonWords: ["của", "và", "là", "trong", "có", "cho", "không", "này", "được", "với"],
  },
  hi: {
    code: "hi", nativeName: "हिन्दी", englishName: "Hindi", label: "हिन्दी · Hindi", badge: "HI", ttsLang: "hi-IN",
    finishedCue: "समाप्त।",
    htmlLangTags: ["hi"], commonWords: [],
  },
  es: {
    code: "es", nativeName: "Español", englishName: "Spanish", label: "Español · Spanish", badge: "ES", ttsLang: "es-ES",
    finishedCue: "Terminado.",
    htmlLangTags: ["es"],
    commonWords: ["del", "los", "las", "pero", "como", "más", "por", "para", "está", "una"],
  },
  fr: {
    code: "fr", nativeName: "Français", englishName: "French", label: "Français · French", badge: "FR", ttsLang: "fr-FR",
    finishedCue: "Terminé.",
    htmlLangTags: ["fr"],
    commonWords: ["le", "la", "les", "des", "est", "dans", "pour", "avec", "une", "qui"],
  },
  de: {
    code: "de", nativeName: "Deutsch", englishName: "German", label: "Deutsch · German", badge: "DE", ttsLang: "de-DE",
    finishedCue: "Fertig.",
    htmlLangTags: ["de"],
    commonWords: ["der", "die", "das", "und", "ist", "ein", "eine", "nicht", "von", "mit"],
  },
  pt: {
    code: "pt", nativeName: "Português", englishName: "Portuguese", label: "Português · Portuguese", badge: "PT", ttsLang: "pt-PT",
    finishedCue: "Concluído.",
    htmlLangTags: ["pt"],
    commonWords: ["não", "com", "para", "uma", "por", "dos", "das", "como", "mais", "são"],
  },
  it: {
    code: "it", nativeName: "Italiano", englishName: "Italian", label: "Italiano · Italian", badge: "IT", ttsLang: "it-IT",
    finishedCue: "Finito.",
    htmlLangTags: ["it"],
    commonWords: ["che", "non", "per", "una", "con", "sono", "della", "nella", "anche", "gli"],
  },
  ar: {
    code: "ar", nativeName: "العربية", englishName: "Arabic", label: "العربية · Arabic", badge: "AR", ttsLang: "ar-XA",
    finishedCue: "انتهى.",
    htmlLangTags: ["ar"], commonWords: [],
  },
  ru: {
    code: "ru", nativeName: "Русский", englishName: "Russian", label: "Русский · Russian", badge: "RU", ttsLang: "ru-RU",
    finishedCue: "Готово.",
    htmlLangTags: ["ru"], commonWords: [],
  },
  nl: {
    code: "nl", nativeName: "Nederlands", englishName: "Dutch", label: "Nederlands · Dutch", badge: "NL", ttsLang: "nl-NL",
    finishedCue: "Klaar.",
    htmlLangTags: ["nl"],
    commonWords: ["het", "een", "van", "dat", "niet", "zijn", "voor", "met", "maar", "aan"],
  },
  tr: {
    code: "tr", nativeName: "Türkçe", englishName: "Turkish", label: "Türkçe · Turkish", badge: "TR", ttsLang: "tr-TR",
    finishedCue: "Bitti.",
    htmlLangTags: ["tr"],
    commonWords: ["bir", "ve", "bu", "için", "ile", "olan", "çok", "gibi", "ama", "daha"],
  },
  pl: {
    code: "pl", nativeName: "Polski", englishName: "Polish", label: "Polski · Polish", badge: "PL", ttsLang: "pl-PL",
    finishedCue: "Gotowe.",
    htmlLangTags: ["pl"],
    commonWords: ["nie", "się", "jest", "jak", "ale", "czy", "tylko", "przez", "jako", "jego"],
  },
  tl: {
    code: "tl", nativeName: "Filipino", englishName: "Filipino", label: "Filipino · Tagalog", badge: "TL", ttsLang: "fil-PH",
    finishedCue: "Tapos na.",
    htmlLangTags: ["tl", "fil"],
    commonWords: ["ang", "mga", "ng", "sa", "na", "ay", "ito", "para", "hindi", "siya"],
  },
};

/** When the Malay family's distinguishing words tie, read as this language (not sure). */
export const FAMILY_TIE_LANGUAGE: Record<LanguageFamily, SupportedLanguage> = { malay: "id" };

const dynamicInfoCache = new Map<string, LanguageInfo>();
let englishDisplayNames: Intl.DisplayNames | null = null;

function getEnglishDisplayNames(): Intl.DisplayNames | null {
  if (englishDisplayNames) return englishDisplayNames;
  try {
    englishDisplayNames = new Intl.DisplayNames(["en"], { type: "language" });
  } catch {
    englishDisplayNames = null;
  }
  return englishDisplayNames;
}

export function isValidLanguageCode(value: unknown): value is string {
  return typeof value === "string" && (Object.hasOwn(LANGUAGES, value) || BCP47_TAG_RE.test(value));
}

/**
 * Returns curated LanguageInfo if present, or dynamically constructs one for any valid BCP-47 tag
 * using Intl.DisplayNames(["en"], { type: "language" }).
 */
export function getLanguageInfo(code: string): LanguageInfo {
  const trimmed = code.trim();
  if (Object.hasOwn(LANGUAGES, trimmed)) return LANGUAGES[trimmed];
  const primary = trimmed.split(/[-_]/)[0].toLowerCase();
  if (!trimmed.includes("-") && Object.hasOwn(LANGUAGES, primary)) return LANGUAGES[primary];

  const cached = dynamicInfoCache.get(trimmed);
  if (cached) return cached;

  const curatedPrimary = Object.hasOwn(LANGUAGES, primary) ? LANGUAGES[primary] : undefined;
  let englishName = curatedPrimary?.englishName ?? primary.toUpperCase();
  try {
    englishName = getEnglishDisplayNames()?.of(trimmed) ?? getEnglishDisplayNames()?.of(primary) ?? englishName;
  } catch {
    // Keep fallback uppercase code
  }

  let nativeName = curatedPrimary?.nativeName ?? englishName;
  try {
    nativeName = new Intl.DisplayNames([trimmed], { type: "language" }).of(trimmed) ?? nativeName;
  } catch {
    // Keep English name fallback
  }

  const label = nativeName === englishName ? englishName : `${nativeName} · ${englishName}`;
  const info: LanguageInfo = {
    code: trimmed,
    nativeName,
    englishName,
    label,
    badge: primary.toUpperCase().slice(0, 3),
    ttsLang: trimmed.includes("-") ? trimmed : (curatedPrimary?.ttsLang ?? trimmed),
    finishedCue: curatedPrimary?.finishedCue ?? "Finished.",
    htmlLangTags: [primary],
    commonWords: curatedPrimary?.commonWords ?? [],
  };
  dynamicInfoCache.set(trimmed, info);
  return info;
}
