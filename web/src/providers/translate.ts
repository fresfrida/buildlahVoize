import { SupportedLanguage } from "../config/languages";

export type TranslationEngine = "on-device" | "gemini" | "none";

export interface TranslateResult {
  translatedText: string;
  engine: TranslationEngine;
}

interface ChromeTranslatorInstance {
  translate(input: string): Promise<string>;
  destroy?: () => void;
}

interface ChromeTranslatorGlobal {
  availability(opts: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
  create(opts: { sourceLanguage: string; targetLanguage: string }): Promise<ChromeTranslatorInstance>;
}

export interface TranslateProvider {
  translate(
    text: string,
    sourceLanguage: SupportedLanguage,
    targetLanguage: SupportedLanguage,
    signal?: AbortSignal
  ): Promise<TranslateResult>;
}

const MAX_SERVER_TRANSLATE_CHUNK = 7000;

function splitTextForTranslation(text: string, maxChars = MAX_SERVER_TRANSLATE_CHUNK): string[] {
  const normalized = text.trim();
  if (normalized.length <= maxChars) return [normalized];

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = "";

  const pushCurrent = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = "";
    }
  };

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    if (trimmed.length > maxChars) {
      pushCurrent();
      let remaining = trimmed;
      while (remaining.length > maxChars) {
        let splitAt = remaining.lastIndexOf(". ", maxChars);
        if (splitAt < maxChars * 0.4) {
          splitAt = remaining.lastIndexOf(" ", maxChars);
        }
        if (splitAt < maxChars * 0.4) {
          splitAt = maxChars;
        } else {
          splitAt += 1;
        }
        chunks.push(remaining.slice(0, splitAt).trim());
        remaining = remaining.slice(splitAt).trim();
      }
      if (remaining) current = remaining;
      continue;
    }

    const candidate = current ? `${current}\n\n${trimmed}` : trimmed;
    if (candidate.length > maxChars) {
      pushCurrent();
      current = trimmed;
    } else {
      current = candidate;
    }
  }

  pushCurrent();
  return chunks;
}

async function tryChromeOnDeviceTranslate(
  text: string,
  sourceLanguage: SupportedLanguage,
  targetLanguage: SupportedLanguage
): Promise<string | null> {
  if (typeof self === "undefined" || !("Translator" in self)) {
    return null;
  }

  const translatorApi = (self as unknown as { Translator?: ChromeTranslatorGlobal }).Translator;
  if (!translatorApi || typeof translatorApi.availability !== "function") {
    return null;
  }

  try {
    const status = await translatorApi.availability({
      sourceLanguage,
      targetLanguage,
    });
    if (status !== "available" && status !== "downloadable") {
      return null;
    }

    const translator = await translatorApi.create({
      sourceLanguage,
      targetLanguage,
    });
    try {
      const paragraphs = text.split(/\n{2,}/);
      const out: string[] = [];
      for (const para of paragraphs) {
        const trimmed = para.trim();
        if (!trimmed) continue;
        out.push(await translator.translate(trimmed));
      }
      return out.join("\n\n");
    } finally {
      translator.destroy?.();
    }
  } catch {
    return null;
  }
}

export class HybridTranslateProvider implements TranslateProvider {
  async translate(
    text: string,
    sourceLanguage: SupportedLanguage,
    targetLanguage: SupportedLanguage,
    signal?: AbortSignal
  ): Promise<TranslateResult> {
    if (sourceLanguage === targetLanguage) {
      return { translatedText: text, engine: "none" };
    }

    // 1. Free-first Chrome Built-in AI Translator
    const localResult = await tryChromeOnDeviceTranslate(text, sourceLanguage, targetLanguage);
    if (localResult && localResult.trim().length > 0) {
      return { translatedText: localResult, engine: "on-device" };
    }

    // 2. Gemini 3.5 Flash Cloud Run backend fallback (chunked <= 7,000 chars per call)
    const chunks = splitTextForTranslation(text, MAX_SERVER_TRANSLATE_CHUNK);
    const translatedChunks: string[] = [];

    for (const chunk of chunks) {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: chunk,
          sourceLanguage,
          targetLanguage,
        }),
        signal,
      });

      if (!res.ok) {
        throw new Error(`Translation failed (HTTP ${res.status})`);
      }

      const data = (await res.json()) as { translatedText?: string };
      if (!data.translatedText) {
        throw new Error("Empty translation response");
      }
      translatedChunks.push(data.translatedText);
    }

    return {
      translatedText: translatedChunks.join("\n\n"),
      engine: "gemini",
    };
  }
}
