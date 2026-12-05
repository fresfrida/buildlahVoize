import { normalizeLanguageTag, SupportedLanguage } from "../config.js";

const MALAY_FAMILY_WORDS = ["yang", "dan", "di", "ini", "itu", "untuk", "dengan", "dari", "tidak", "akan"];
const MS_DISTINGUISHING = ["kerana", "boleh", "sahaja", "bahawa", "selepas", "wang", "polis", "pejabat", "kerajaan", "ialah"];
const ID_DISTINGUISHING = ["karena", "bisa", "saja", "bahwa", "setelah", "uang", "polisi", "kantor", "pemerintah", "adalah"];
const EN_COMMON_WORDS = ["the", "and", "of", "to", "is", "in", "that", "for", "with", "this"];

const LATIN_HINT_WORDS: Record<string, string[]> = {
  fr: ["le", "la", "les", "des", "une", "est", "dans", "pour", "avec", "sur"],
  es: ["el", "la", "los", "las", "una", "para", "con", "por", "que", "como"],
  de: ["der", "die", "das", "und", "ist", "mit", "auf", "für", "ein", "eine"],
  pt: ["os", "as", "uma", "para", "com", "por", "não", "mais", "como", "dos"],
  it: ["il", "lo", "gli", "una", "per", "con", "che", "sono", "della", "nel"],
  nl: ["de", "het", "een", "van", "voor", "met", "niet", "dat", "zijn", "ook"],
  tr: ["ve", "bir", "bu", "için", "ile", "olarak", "daha", "çok", "olan", "var"],
  pl: ["jest", "nie", "się", "oraz", "przez", "jako", "tylko", "może", "które", "bardzo"],
  tl: ["ang", "mga", "ng", "sa", "na", "at", "ay", "para", "kung", "hindi"],
};

function countWordMatches(words: string[], targets: string[]): number {
  const set = new Set(targets);
  let count = 0;
  for (const w of words) {
    if (set.has(w)) count++;
  }
  return count;
}

/**
 * Detects language from extracted text and optional HTML lang attribute,
 * supporting non-Latin scripts, Malay/Indonesian/English, Latin-script heuristics, and BCP-47 htmlLang tags.
 */
export function detectLanguage(text: string, htmlLang?: string | null): SupportedLanguage {
  const sample = text.slice(0, 3000);
  const normalizedHtmlLang = normalizeLanguageTag(htmlLang);

  // Script-based detection
  const kanaCount = (sample.match(/[\u3040-\u309f\u30a0-\u30ff]/g) ?? []).length;
  if (kanaCount > 5) return "ja";

  const hangulCount = (sample.match(/[\uac00-\ud7af\u1100-\u11ff]/g) ?? []).length;
  if (hangulCount > 5) return "ko";

  const thaiCount = (sample.match(/[\u0e00-\u0e7f]/g) ?? []).length;
  if (thaiCount > 5) return "th";

  const devanagariCount = (sample.match(/[\u0900-\u097f]/g) ?? []).length;
  if (devanagariCount > 5) return "hi";

  const arabicCount = (sample.match(/[\u0600-\u06ff]/g) ?? []).length;
  if (arabicCount > 8) return "ar";

  const cyrillicCount = (sample.match(/[\u0400-\u04ff]/g) ?? []).length;
  if (cyrillicCount > 8) return "ru";

  const tamilCount = (sample.match(/[\u0b80-\u0bff]/g) ?? []).length;
  if (tamilCount > 5) return "ta";

  const hanCount = (sample.match(/[\u4e00-\u9fff]/g) ?? []).length;
  if (hanCount > 8) {
    return normalizedHtmlLang?.startsWith("zh-") ? normalizedHtmlLang : "zh";
  }

  // Vietnamese unique diacritics
  const viCount = (
    sample.match(
      /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/gi
    ) ?? []
  ).length;
  if (viCount >= 4) return "vi";

  const words = sample.toLowerCase().match(/[a-z\u00c0-\u024f]{2,}/g) ?? [];
  const enScore = countWordMatches(words, EN_COMMON_WORDS);
  const malayBaseScore = countWordMatches(words, MALAY_FAMILY_WORDS);

  if (malayBaseScore > enScore && malayBaseScore >= 3) {
    const msDist = countWordMatches(words, MS_DISTINGUISHING);
    const idDist = countWordMatches(words, ID_DISTINGUISHING);
    if (msDist > idDist) return "ms";
    if (idDist > msDist) return "id";
    if (normalizedHtmlLang) {
      const primary = normalizedHtmlLang.split("-")[0];
      if (primary === "ms" || primary === "id") return primary;
    }
    return "id";
  }

  // Honor valid non-English <html lang="..."> when English markers don't dominate
  if (normalizedHtmlLang && enScore < 4) {
    return normalizedHtmlLang;
  }

  // Lightweight Latin-script word heuristics when htmlLang is absent or generic
  let bestLatinLang: string | null = null;
  let bestLatinScore = enScore;
  for (const [lang, hintWords] of Object.entries(LATIN_HINT_WORDS)) {
    const score = countWordMatches(words, hintWords);
    if (score >= 4 && score > bestLatinScore) {
      bestLatinScore = score;
      bestLatinLang = lang;
    }
  }
  if (bestLatinLang) return bestLatinLang;

  if (normalizedHtmlLang && enScore < 8) {
    return normalizedHtmlLang;
  }

  return "en";
}
