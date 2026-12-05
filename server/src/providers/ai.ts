import { getVertexHeaders } from "../auth.js";
import {
  GEMINI_TEXT_MODEL,
  resolveLanguageName,
  SUMMARY_PREFIX,
  SupportedLanguage,
  vertexGenerateContentUrl,
} from "../config.js";

export interface TranslateInput {
  text: string;
  sourceLanguage?: SupportedLanguage;
  targetLanguage: SupportedLanguage;
}

export interface SummarizeInput {
  url?: string;
  title?: string;
  snippet?: string;
  reason?: string;
  targetLanguage?: SupportedLanguage;
}

export interface AiProvider {
  translate(input: TranslateInput): Promise<string>;
  summarizeForListening(input: SummarizeInput): Promise<{ text: string; language: SupportedLanguage }>;
}

interface GeminiResponsePart {
  text?: string;
  thought?: boolean;
}

interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiResponsePart[];
    };
  }>;
  error?: { message?: string };
}

function extractResponseText(data: GeminiGenerateResponse): string {
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((part) => !part.thought && typeof part.text === "string")
    .map((part) => part.text ?? "")
    .join("")
    .trim();
}

// Caps on Gemini output so one request cannot run up a large bill.
const SUMMARY_MAX_OUTPUT_TOKENS = 1024;
const TRANSLATION_MAX_OUTPUT_TOKENS = 8192;

async function callGeminiText(
  prompt: string,
  options: { useSearch?: boolean; temperature?: number; timeoutMs?: number; maxOutputTokens?: number } = {}
): Promise<string> {
  const headers = await getVertexHeaders();
  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: options.temperature ?? 0.2,
      maxOutputTokens: options.maxOutputTokens ?? SUMMARY_MAX_OUTPUT_TOKENS,
      thinkingConfig: { thinkingBudget: 0 },
    },
  };

  if (options.useSearch) {
    body.tools = [{ googleSearch: {} }];
  }

  const timeoutMs = options.timeoutMs ?? (options.useSearch ? 6_000 : 12_000);

  const res = await fetch(vertexGenerateContentUrl(GEMINI_TEXT_MODEL), {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini ${res.status}: ${errText.slice(0, 300)}`);
  }

  const json = (await res.json()) as GeminiGenerateResponse;
  const text = extractResponseText(json);
  if (!text) {
    throw new Error("Gemini returned an empty response");
  }
  return text;
}

export class GeminiAiProvider implements AiProvider {
  async translate({ text, sourceLanguage, targetLanguage }: TranslateInput): Promise<string> {
    const targetInfo = resolveLanguageName(targetLanguage);
    const sourceHint = sourceLanguage
      ? ` from ${resolveLanguageName(sourceLanguage).englishName}`
      : "";

    const prompt = [
      `Translate the following text${sourceHint} into ${targetInfo.englishName} (${targetInfo.nativeName}).`,
      "Output ONLY the translated text ready to be read aloud. Do not add quotes, notes, headings, or explanations.",
      "Preserve paragraph breaks.",
      "",
      text,
    ].join("\n");

    return await callGeminiText(prompt, {
      temperature: 0.1,
      maxOutputTokens: TRANSLATION_MAX_OUTPUT_TOKENS,
    });
  }

  async summarizeForListening({
    url,
    title,
    snippet,
    reason,
    targetLanguage,
  }: SummarizeInput): Promise<{ text: string; language: SupportedLanguage }> {
    const lang: SupportedLanguage = targetLanguage ?? "en";
    const langInfo = resolveLanguageName(lang);

    const openingInstruction =
      lang === "en"
        ? `Start your response verbatim with: "${SUMMARY_PREFIX}"`
        : `Start your response by translating this exact sentence into ${langInfo.englishName} (${langInfo.nativeName}): "${SUMMARY_PREFIX}", and write the entire summary in ${langInfo.englishName}.`;

    const contextLines = [
      url ? `URL: ${url}` : null,
      title ? `Page title: ${title}` : null,
      reason ? `Why full reading failed: ${reason}` : null,
      snippet ? `Available excerpt:\n${snippet.slice(0, 3500)}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    const prompt = [
      "You are helping a listener who wants to hear what a web page or document is about, because full word-for-word extraction was blocked or unavailable.",
      openingInstruction,
      "Follow immediately with 3 to 5 clear, natural spoken sentences summarizing what the page/document covers, key points, and context.",
      "Do not use markdown, bullet points, URLs, or asterisks — write smooth prose meant to be read aloud.",
      "If you do not have enough verified details about the page's exact body, explain honestly based on the URL, title, and any snippet provided without inventing specific facts.",
      "",
      contextLines || "No page metadata was available.",
    ].join("\n");

    let text: string;
    try {
      if (url) {
        try {
          text = await callGeminiText(prompt, {
            useSearch: true,
            temperature: 0.3,
            maxOutputTokens: SUMMARY_MAX_OUTPUT_TOKENS,
            timeoutMs: 6_000,
          });
        } catch {
          text = await callGeminiText(prompt, {
            useSearch: false,
            temperature: 0.3,
            maxOutputTokens: SUMMARY_MAX_OUTPUT_TOKENS,
            timeoutMs: 12_000,
          });
        }
      } else {
        text = await callGeminiText(prompt, {
          useSearch: false,
          temperature: 0.3,
          maxOutputTokens: SUMMARY_MAX_OUTPUT_TOKENS,
          timeoutMs: 12_000,
        });
      }
    } catch (err) {
      if (title || url) {
        const label = title || (() => {
          try {
            return new URL(url!).hostname;
          } catch {
            return url!;
          }
        })();
        return {
          text: `${SUMMARY_PREFIX}This link points to ${label}, which could not be loaded or summarized automatically right now. Open the page directly or use the Voize browser extension while viewing it.`,
          language: "en",
        };
      }
      throw err;
    }

    if (lang === "en" && !text.startsWith(SUMMARY_PREFIX)) {
      text = `${SUMMARY_PREFIX}${text.replace(/^I can't read this word by word[^.]*\.\s*/i, "")}`;
    }

    return { text, language: lang };
  }
}
