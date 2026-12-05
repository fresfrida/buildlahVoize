// Gemini auto-summary for blocked or unreadable pages: POST ${BACKEND_URL}/api/summarize.
import { BACKEND_URL } from "../config/constants";
import { isValidLanguageCode, type SupportedLanguage } from "../config/languages";
import type { TargetLanguage } from "../shared/types";

export interface SummarizeRequest {
  title: string;
  url: string;
  snippet: string;
  targetLanguage: TargetLanguage;
  reason?: string;
  signal?: AbortSignal;
}

export interface SummarizeResult {
  summary: string;
  language: SupportedLanguage;
  summaryReason: string;
}

interface SummarizeApiResponse {
  summary?: string;
  text?: string;
  language?: string;
  summaryReason?: string;
  error?: string;
  message?: string;
}

const SUMMARY_LEAD_IN = "I can't read this word by word, so here's the summary.";

export async function summarizeBlockedPage(request: SummarizeRequest): Promise<SummarizeResult> {
  const response = await fetch(`${BACKEND_URL}/api/summarize`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: request.title,
      url: request.url,
      snippet: request.snippet,
      targetLanguage: request.targetLanguage,
      reason: request.reason,
    }),
    signal: request.signal,
  });

  const json = (await response.json().catch(() => ({}))) as SummarizeApiResponse;
  if (!response.ok) {
    throw new Error(json.message ?? json.error ?? `Summarize API ${response.status}`);
  }
  const raw = (json.summary ?? json.text ?? "").trim();
  if (!raw) throw new Error("Summarize API returned empty summary");

  const language: SupportedLanguage =
    json.language && isValidLanguageCode(json.language)
      ? json.language
      : request.targetLanguage !== "original"
        ? request.targetLanguage
        : "en";

  const withLeadIn =
    language === "en" && !raw.toLowerCase().startsWith("i can't read this word by word")
      ? `${SUMMARY_LEAD_IN} ${raw}`
      : raw;

  return {
    summary: withLeadIn,
    language,
    summaryReason: json.summaryReason ?? request.reason ?? "blocked",
  };
}
