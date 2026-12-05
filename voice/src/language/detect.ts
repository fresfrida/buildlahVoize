// Works out a page's language from its text and lang attribute. Pure, no I/O.
import {
  FAMILY_TIE_LANGUAGE,
  LANGUAGES,
  getLanguageInfo,
  type LanguageFamily,
  type LanguageInfo,
  type SupportedLanguage,
} from "../config/languages";
import type { DetectedLanguage } from "../shared/types";

const HAN = /\p{Script=Han}/gu;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const HANGUL = /\p{Script=Hangul}/gu;
const TAMIL = /\p{Script=Tamil}/gu;
const THAI = /\p{Script=Thai}/gu;
const DEVANAGARI = /\p{Script=Devanagari}/gu;
const ARABIC = /\p{Script=Arabic}/gu;
const CYRILLIC = /\p{Script=Cyrillic}/gu;
const LATIN = /\p{Script=Latin}/gu;
const ANY_LETTER = /\p{L}/u;
const WORDS = /\p{L}+/gu;

const HTML_LANG_ALIASES: Record<string, string> = {
  in: "id",
  zsm: "ms",
  fil: "tl",
  iw: "he",
  jw: "jv",
};

const NON_LATIN_CURATED = new Set(["zh", "ja", "ko", "ta", "th", "hi", "ar", "ru"]);

/**
 * Rule 1: normalise the page's `lang` attribute (zh-CN, in, en-GB, fil, sv, …) to a valid
 * language code. Supports curated languages and any valid 2–3 letter ISO 639 tag.
 */
export function normaliseHtmlLang(htmlLang: string): SupportedLanguage | null {
  const primary = htmlLang.trim().toLowerCase().split(/[-_]/)[0];
  if (!primary || !/^[a-z]{2,3}$/.test(primary)) return null;
  const aliased = HTML_LANG_ALIASES[primary] ?? primary;
  for (const lang of Object.values(LANGUAGES)) {
    if (lang.htmlLangTags.includes(aliased) || lang.htmlLangTags.includes(primary)) return lang.code;
  }
  return aliased;
}

/** Rules 2 and 3: the text decides; the attribute breaks ties (and picks inside families/scripts). */
export function detectLanguage(text: string, htmlLang: string): DetectedLanguage {
  const fromAttribute = normaliseHtmlLang(htmlLang);
  const han = count(text, HAN);
  const kana = count(text, KANA);
  const hangul = count(text, HANGUL);
  const tamil = count(text, TAMIL);
  const thai = count(text, THAI);
  const devanagari = count(text, DEVANAGARI);
  const arabic = count(text, ARABIC);
  const cyrillic = count(text, CYRILLIC);
  const latin = count(text, LATIN);

  // Japanese uses Hiragana/Katakana alongside Han characters.
  if (kana > 0) return { code: "ja", sure: true };
  if (hangul > 0 && hangul >= han && hangul >= latin) return { code: "ko", sure: true };

  // Other non-Latin scripts: pick the dominant script when it exceeds Han and Latin.
  const nonLatin: Array<[number, string, string[]]> = [
    [tamil, "ta", ["ta"]],
    [thai, "th", ["th"]],
    [devanagari, "hi", ["hi", "mr", "ne", "sa"]],
    [arabic, "ar", ["ar", "fa", "ur", "ps"]],
    [cyrillic, "ru", ["ru", "uk", "bg", "sr", "be"]],
  ];
  nonLatin.sort((a, b) => b[0] - a[0]);
  const [topCount, defaultCode, familyTags] = nonLatin[0];
  if (topCount > han && topCount > latin && topCount > 0) {
    const code = fromAttribute && familyTags.includes(fromAttribute) ? fromAttribute : defaultCode;
    return { code, sure: true };
  }

  if (han === 0 && latin === 0) {
    if (fromAttribute) return { code: fromAttribute, sure: false };
    return ANY_LETTER.test(text) ? { code: "en", sure: false } : { code: "unsupported", sure: false };
  }

  if (han >= latin) return { code: "zh", sure: han >= 2 * latin };
  return guessLatinLanguage(text, fromAttribute);
}

/** A language, or a family whose members share their common words. */
interface Candidate {
  key: string;
  words: string[];
  family?: LanguageFamily;
  code?: SupportedLanguage;
}

function guessLatinLanguage(text: string, fromAttribute: SupportedLanguage | null): DetectedLanguage {
  const words = text.toLowerCase().match(WORDS) ?? [];
  const scores = latinCandidates()
    .map((candidate) => ({ candidate, hits: words.filter((w) => candidate.words.includes(w)).length }))
    .sort((a, b) => b.hits - a.hits);
  const [best, runnerUp] = scores;
  if (best.hits > runnerUp.hits) {
    const sure = best.hits >= 3 && best.hits >= 2 * runnerUp.hits;
    // If htmlLang names a valid Latin-script language not in our word tables (e.g. Swedish "sv")
    // and the word-table signal is weak (< 3 hits), trust the htmlLang attribute.
    if (!sure && fromAttribute && !NON_LATIN_CURATED.has(fromAttribute) && !Object.hasOwn(LANGUAGES, fromAttribute)) {
      return { code: fromAttribute, sure: false };
    }
    if (best.candidate.family) return pickInFamily(best.candidate.family, words, fromAttribute, sure);
    return { code: best.candidate.code!, sure };
  }
  // Tie (including no hits): use the attribute if it names a Latin-script language, else English.
  const isLatinAttribute =
    fromAttribute &&
    (!NON_LATIN_CURATED.has(fromAttribute) || getLanguageInfo(fromAttribute).commonWords.length > 0);
  return { code: isLatinAttribute ? fromAttribute : "en", sure: false };
}

/** Inside a family: the lang attribute wins; else distinguishing words; a tie gives the family default. */
function pickInFamily(
  family: LanguageFamily,
  words: string[],
  fromAttribute: SupportedLanguage | null,
  familySure: boolean,
): DetectedLanguage {
  const members = Object.values(LANGUAGES).filter((lang) => lang.family === family);
  if (fromAttribute && members.some((lang) => lang.code === fromAttribute)) {
    return { code: fromAttribute, sure: true };
  }
  const scores = members
    .map((lang) => ({ code: lang.code, hits: words.filter((w) => lang.distinguishingWords?.includes(w)).length }))
    .sort((a, b) => b.hits - a.hits);
  const [best, runnerUp] = scores;
  if (best.hits > runnerUp.hits) {
    return { code: best.code, sure: familySure && best.hits >= 2 && best.hits >= 2 * runnerUp.hits };
  }
  return { code: FAMILY_TIE_LANGUAGE[family], sure: false };
}

/** Latin-script languages with common words; members of a family are scored as one candidate. */
function latinCandidates(): Candidate[] {
  const candidates = new Map<string, Candidate>();
  for (const lang of Object.values(LANGUAGES) as LanguageInfo[]) {
    if (lang.commonWords.length === 0) continue;
    const key = lang.family ?? lang.code;
    if (!candidates.has(key)) {
      candidates.set(key, { key, words: lang.commonWords, family: lang.family, code: lang.family ? undefined : lang.code });
    }
  }
  return Array.from(candidates.values());
}

function count(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}
