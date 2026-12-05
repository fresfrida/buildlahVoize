import type { SupportedLanguage } from "../config/languages";
import { chromeTranslatorProvider, warmupOnDeviceTranslator } from "./chromeTranslator";
import { geminiTranslateProvider } from "./geminiTranslate";
import type { TranslateRequest, TranslateResult } from "./provider";

export type { TranslateProvider, TranslateRequest, TranslateResult } from "./provider";
export { chromeTranslatorProvider, warmupOnDeviceTranslator } from "./chromeTranslator";
export { geminiTranslateProvider } from "./geminiTranslate";

/** Free-first translation: Chrome on-device Translator when available, Gemini backend fallback otherwise. */
export async function translateFreeFirst(request: TranslateRequest): Promise<TranslateResult> {
  if (await chromeTranslatorProvider.canTranslate(request.sourceLanguage, request.targetLanguage)) {
    try {
      return await chromeTranslatorProvider.translate(request);
    } catch (error) {
      if (request.signal?.aborted) throw error;
      console.warn("Voize: on-device translation failed, falling back to Gemini", error);
    }
  }
  return geminiTranslateProvider.translate(request);
}

export async function canTranslateOnDevice(
  source: SupportedLanguage,
  target: SupportedLanguage,
): Promise<boolean> {
  return chromeTranslatorProvider.canTranslate(source, target);
}
