// Gemini backend translation fallback: POST ${BACKEND_URL}/api/translate.
import { BACKEND_URL } from "../config/constants";
import type { TranslateProvider, TranslateRequest, TranslateResult } from "./provider";
import { splitTextForTranslation } from "./split";

// The server gives Gemini 12 s per request; a whole page in one request can run past that (502).
// Send parts of at most 2,000 chars, in order.
const MAX_GEMINI_TRANSLATE_PART = 2000;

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
    const parts = splitTextForTranslation(request.text, MAX_GEMINI_TRANSLATE_PART);
    const translatedParts: string[] = [];
    for (const [index, part] of parts.entries()) {
      if (request.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      // Any failed part fails the whole translation: the read shows the error, nothing is dropped.
      translatedParts.push(await translatePart(part, request, index, parts.length));
    }
    const translatedText = translatedParts.join("\n\n").trim();
    if (!translatedText) throw new Error("Translate API returned empty text");
    return { translatedText, engine: "gemini" };
  },
};

async function translatePart(text: string, request: TranslateRequest, index: number, total: number): Promise<string> {
  const response = await fetch(`${BACKEND_URL}/api/translate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      sourceLanguage: request.sourceLanguage,
      targetLanguage: request.targetLanguage,
    }),
    signal: request.signal,
  });
  const json = (await response.json().catch(() => ({}))) as TranslateApiResponse;
  const where = total > 1 ? ` (part ${index + 1} of ${total})` : "";
  if (!response.ok) {
    throw new Error(`${json.message ?? json.error ?? `Translate API ${response.status}`}${where}`);
  }
  const translatedText = (json.translatedText ?? json.text ?? "").trim();
  if (!translatedText) throw new Error(`Translate API returned empty text${where}`);
  return translatedText;
}
