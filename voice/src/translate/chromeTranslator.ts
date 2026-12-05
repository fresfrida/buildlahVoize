// Chrome Built-in Translator API (free, on-device). Skips Malay ("ms") and unsupported pairs.
import type { SupportedLanguage } from "../config/languages";
import type { TranslateProvider, TranslateRequest, TranslateResult } from "./provider";

interface ChromeTranslatorInstance {
  translate(input: string): Promise<string>;
  destroy?(): void;
}

interface ChromeTranslatorApi {
  availability(options: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
  create(options: { sourceLanguage: string; targetLanguage: string }): Promise<ChromeTranslatorInstance>;
}

const MAX_TRANSLATE_CHUNK = 3000;
const SENTENCE_SPLIT = /(?<=[。！？.!?])\s+/;
const AVAILABLE_STATES = new Set(["available", "downloadable", "downloading", "readily", "after-download"]);
// Chrome caps how many on-device translators may be alive ("The translation service count exceeded
// the limitation."). Keep at most one per page: a new pair destroys the previous translator first.
const translatorCache = new Map<string, Promise<ChromeTranslatorInstance>>();
const LIMIT_ERROR = /count exceeded|limitation/i;

function getApi(): ChromeTranslatorApi | null {
  const scope = globalThis as unknown as { Translator?: ChromeTranslatorApi };
  return scope.Translator && typeof scope.Translator.availability === "function" && typeof scope.Translator.create === "function"
    ? scope.Translator
    : null;
}

function isPairSupportedOnDevice(source: SupportedLanguage, target: SupportedLanguage): boolean {
  return source !== target;
}

function destroyTranslators(exceptKey?: string): void {
  for (const [key, pending] of translatorCache) {
    if (key === exceptKey) continue;
    translatorCache.delete(key);
    pending.then((t) => t.destroy?.()).catch(() => {});
  }
}

async function createTranslator(
  api: ChromeTranslatorApi,
  source: SupportedLanguage,
  target: SupportedLanguage,
): Promise<ChromeTranslatorInstance> {
  const options = { sourceLanguage: source, targetLanguage: target };
  try {
    return await api.create(options);
  } catch (err) {
    if (!LIMIT_ERROR.test(err instanceof Error ? err.message : String(err))) throw err;
    // Still over the limit: free everything this page holds and try once more, then let the caller
    // fall back to Gemini.
    destroyTranslators(`${source}->${target}`);
    return api.create(options);
  }
}

async function getOrCreateTranslator(
  api: ChromeTranslatorApi,
  source: SupportedLanguage,
  target: SupportedLanguage,
): Promise<ChromeTranslatorInstance> {
  const key = `${source}->${target}`;
  let pending = translatorCache.get(key);
  if (!pending) {
    destroyTranslators();
    pending = createTranslator(api, source, target).catch((err) => {
      if (translatorCache.get(key) === pending) translatorCache.delete(key);
      throw err;
    });
    translatorCache.set(key, pending);
  }
  return pending;
}

function chunkTextForTranslator(text: string): string[] {
  if (text.length <= MAX_TRANSLATE_CHUNK) return [text];
  const sentences = text.split(SENTENCE_SPLIT);
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (!sentence) continue;
    if (current && current.length + 1 + sentence.length > MAX_TRANSLATE_CHUNK) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export async function warmupOnDeviceTranslator(
  source: SupportedLanguage,
  target: SupportedLanguage,
): Promise<boolean> {
  if (!isPairSupportedOnDevice(source, target)) return false;
  const api = getApi();
  if (!api) return false;
  try {
    const status = await api.availability({ sourceLanguage: source, targetLanguage: target });
    if (!AVAILABLE_STATES.has(status)) return false;
    await getOrCreateTranslator(api, source, target);
    return true;
  } catch {
    return false;
  }
}

export const chromeTranslatorProvider: TranslateProvider = {
  async canTranslate(source, target) {
    if (!isPairSupportedOnDevice(source, target)) return false;
    const api = getApi();
    if (!api) return false;
    try {
      const status = await api.availability({ sourceLanguage: source, targetLanguage: target });
      return AVAILABLE_STATES.has(status);
    } catch {
      return false;
    }
  },

  async translate(request: TranslateRequest): Promise<TranslateResult> {
    const api = getApi();
    if (!api) throw new Error("Chrome Translator API unavailable");
    if (!isPairSupportedOnDevice(request.sourceLanguage, request.targetLanguage)) {
      throw new Error(`Unsupported on-device pair ${request.sourceLanguage}->${request.targetLanguage}`);
    }
    const status = await api.availability({
      sourceLanguage: request.sourceLanguage,
      targetLanguage: request.targetLanguage,
    });
    if (!AVAILABLE_STATES.has(status)) {
      throw new Error(`Chrome Translator pair unavailable (${status})`);
    }
    const translator = await getOrCreateTranslator(api, request.sourceLanguage, request.targetLanguage);
    const chunks = chunkTextForTranslator(request.text);
    const translatedChunks: string[] = [];
    for (const chunk of chunks) {
      if (request.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      translatedChunks.push((await translator.translate(chunk)).trim());
    }
    const translatedText = translatedChunks.filter(Boolean).join(" ").trim();
    if (!translatedText) throw new Error("Chrome Translator returned empty text");
    return { translatedText, engine: "on-device" };
  },
};
