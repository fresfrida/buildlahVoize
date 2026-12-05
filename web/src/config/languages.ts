export type SupportedLanguage = string;
export type TargetLanguageOption = "original" | string;

export interface LanguageMeta {
  code: string;
  nativeName: string;
  englishName: string;
  selectLabel: string;
  ttsLang: string;
  finishedPhrase: string;
}

export const LANGUAGES: Record<string, LanguageMeta> = {
  en: {
    code: "en",
    nativeName: "English",
    englishName: "English",
    selectLabel: "English (EN)",
    ttsLang: "en-US",
    finishedPhrase: "Finished.",
  },
  zh: {
    code: "zh",
    nativeName: "中文",
    englishName: "Chinese",
    selectLabel: "中文 · Chinese (ZH)",
    ttsLang: "zh-CN",
    finishedPhrase: "朗读完毕。",
  },
  ms: {
    code: "ms",
    nativeName: "Bahasa Melayu",
    englishName: "Malay",
    selectLabel: "Bahasa Melayu (MS)",
    ttsLang: "ms-MY",
    finishedPhrase: "Selesai.",
  },
  id: {
    code: "id",
    nativeName: "Bahasa Indonesia",
    englishName: "Indonesian",
    selectLabel: "Bahasa Indonesia (ID)",
    ttsLang: "id-ID",
    finishedPhrase: "Selesai.",
  },
  ta: {
    code: "ta",
    nativeName: "தமிழ்",
    englishName: "Tamil",
    selectLabel: "தமிழ் · Tamil (TA)",
    ttsLang: "ta-IN",
    finishedPhrase: "முடிந்தது.",
  },
  ja: {
    code: "ja",
    nativeName: "日本語",
    englishName: "Japanese",
    selectLabel: "日本語 · Japanese (JA)",
    ttsLang: "ja-JP",
    finishedPhrase: "読み上げが完了しました。",
  },
  ko: {
    code: "ko",
    nativeName: "한국어",
    englishName: "Korean",
    selectLabel: "한국어 · Korean (KO)",
    ttsLang: "ko-KR",
    finishedPhrase: "읽기를 마쳤습니다.",
  },
  th: {
    code: "th",
    nativeName: "ไทย",
    englishName: "Thai",
    selectLabel: "ไทย · Thai (TH)",
    ttsLang: "th-TH",
    finishedPhrase: "อ่านจบแล้ว",
  },
  vi: {
    code: "vi",
    nativeName: "Tiếng Việt",
    englishName: "Vietnamese",
    selectLabel: "Tiếng Việt (VI)",
    ttsLang: "vi-VN",
    finishedPhrase: "Đã đọc xong.",
  },
  hi: {
    code: "hi",
    nativeName: "हिन्दी",
    englishName: "Hindi",
    selectLabel: "हिन्दी · Hindi (HI)",
    ttsLang: "hi-IN",
    finishedPhrase: "समाप्त।",
  },
  es: {
    code: "es",
    nativeName: "Español",
    englishName: "Spanish",
    selectLabel: "Español · Spanish (ES)",
    ttsLang: "es-ES",
    finishedPhrase: "Terminado.",
  },
  fr: {
    code: "fr",
    nativeName: "Français",
    englishName: "French",
    selectLabel: "Français · French (FR)",
    ttsLang: "fr-FR",
    finishedPhrase: "Terminé.",
  },
  de: {
    code: "de",
    nativeName: "Deutsch",
    englishName: "German",
    selectLabel: "Deutsch · German (DE)",
    ttsLang: "de-DE",
    finishedPhrase: "Fertig.",
  },
  pt: {
    code: "pt",
    nativeName: "Português",
    englishName: "Portuguese",
    selectLabel: "Português · Portuguese (PT)",
    ttsLang: "pt-BR",
    finishedPhrase: "Concluído.",
  },
  it: {
    code: "it",
    nativeName: "Italiano",
    englishName: "Italian",
    selectLabel: "Italiano · Italian (IT)",
    ttsLang: "it-IT",
    finishedPhrase: "Finito.",
  },
  ar: {
    code: "ar",
    nativeName: "العربية",
    englishName: "Arabic",
    selectLabel: "العربية · Arabic (AR)",
    ttsLang: "ar-SA",
    finishedPhrase: "انتهى.",
  },
  ru: {
    code: "ru",
    nativeName: "Русский",
    englishName: "Russian",
    selectLabel: "Русский · Russian (RU)",
    ttsLang: "ru-RU",
    finishedPhrase: "Готово.",
  },
  nl: {
    code: "nl",
    nativeName: "Nederlands",
    englishName: "Dutch",
    selectLabel: "Nederlands · Dutch (NL)",
    ttsLang: "nl-NL",
    finishedPhrase: "Klaar.",
  },
  tr: {
    code: "tr",
    nativeName: "Türkçe",
    englishName: "Turkish",
    selectLabel: "Türkçe · Turkish (TR)",
    ttsLang: "tr-TR",
    finishedPhrase: "Bitti.",
  },
  pl: {
    code: "pl",
    nativeName: "Polski",
    englishName: "Polish",
    selectLabel: "Polski · Polish (PL)",
    ttsLang: "pl-PL",
    finishedPhrase: "Zakończono.",
  },
  tl: {
    code: "tl",
    nativeName: "Tagalog",
    englishName: "Tagalog",
    selectLabel: "Tagalog (TL)",
    ttsLang: "fil-PH",
    finishedPhrase: "Tapos na.",
  },
};

export const LANGUAGE_ORDER: string[] = [
  "en",
  "zh",
  "ms",
  "id",
  "ta",
  "ja",
  "ko",
  "th",
  "vi",
  "hi",
  "es",
  "fr",
  "de",
  "pt",
  "it",
  "ar",
  "ru",
  "nl",
  "tr",
  "pl",
  "tl",
];

const englishDisplayNames =
  typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["en"], { type: "language" })
    : null;

export function getLanguageMeta(code: string): LanguageMeta {
  const cleaned = code.trim().replace(/_/g, "-");
  const primary = cleaned.split("-")[0].toLowerCase();
  const curated = LANGUAGES[cleaned] ?? LANGUAGES[primary];
  if (curated) return curated;

  let englishName = cleaned.toUpperCase();
  try {
    englishName = englishDisplayNames?.of(cleaned) ?? englishDisplayNames?.of(primary) ?? englishName;
  } catch {
    // Keep uppercase code fallback
  }

  let nativeName = englishName;
  try {
    if (typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function") {
      const localNames = new Intl.DisplayNames([cleaned], { type: "language" });
      nativeName = localNames.of(cleaned) ?? localNames.of(primary) ?? englishName;
    }
  } catch {
    nativeName = englishName;
  }

  return {
    code: cleaned,
    nativeName,
    englishName,
    selectLabel: `${englishName} (${cleaned.toUpperCase()})`,
    ttsLang: cleaned,
    finishedPhrase: "Finished.",
  };
}

export function formatDetectedLanguage(lang: string | null): string {
  if (!lang) return "Auto";
  const info = getLanguageMeta(lang);
  return info.nativeName === info.englishName
    ? info.englishName
    : `${info.nativeName} · ${info.englishName}`;
}
