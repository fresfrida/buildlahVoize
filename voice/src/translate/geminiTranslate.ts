// Gemini backend translation fallback: POST ${BACKEND_URL}/api/translate.
import { BACKEND_URL } from "../config/constants";
import type { TranslateProvider, TranslateRequest, TranslateResult } from "./provider";

interface TranslateApiResponse {
  translatedText?: string;
  text?: string;
  error?: string;
  message?: string;
}

export const geminiTranslateProvider: TranslateProvider = {
  async canTranslate(source, target) {
    return source !== target;
  },

  async translate(request: TranslateRequest): Promise<TranslateResult> {
    const response = await fetch(`${BACKEND_URL}/api/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: request.text,
        sourceLanguage: request.sourceLanguage,
        targetLanguage: request.targetLanguage,
      }),
      signal: request.signal,
    });

    const json = (await response.json().catch(() => ({}))) as TranslateApiResponse;
    if (!response.ok) {
      throw new Error(json.message ?? json.error ?? `Translate API ${response.status}`);
    }
    const translatedText = (json.translatedText ?? json.text ?? "").trim();
    if (!translatedText) throw new Error("Translate API returned empty text");
    return { translatedText, engine: "gemini" };
  },
};
