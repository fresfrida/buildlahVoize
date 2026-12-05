// Pulls the main readable text out of a page. Knows about the DOM only.
import { Readability } from "@mozilla/readability";
import { MAX_READ_CHARS } from "../config/constants";
import type { ExtractedPage } from "../shared/types";
import {
  capAtSentence,
  collapseWhitespace,
  collectSnippet,
  extractEmail,
  extractGoogleDocs,
  extractPdfOrDrive,
  extractSelection,
  extractTelegram,
  extractWhatsApp,
} from "./sites";
import { extractVisibleText } from "./visible";

/** Below this, visible-text extraction is taken to have missed the article. */
const MIN_VISIBLE_CHARS = 200;
/** Below this, the page yielded too little text and triggers Gemini auto-summary fallback. */
const MIN_READABLE_CHARS = 80;

/**
 * Full extraction pipeline for a tab (supports async Google Docs export).
 * Order: selection -> Google Docs -> PDF/Drive -> site strategies -> visible -> Readability.
 */
export async function extractPageAsync(doc: Document): Promise<ExtractedPage> {
  const selected = extractSelection(doc);
  if (selected) return selected;

  const googleDoc = await extractGoogleDocs(doc);
  if (googleDoc) return googleDoc;

  return extractMainText(doc);
}

/** Synchronous DOM extraction: selection -> PDF/Drive -> site strategies -> visible -> Readability. */
export function extractMainText(doc: Document): ExtractedPage {
  const selected = extractSelection(doc);
  if (selected) return selected;

  const pdf = extractPdfOrDrive(doc);
  if (pdf) return pdf;

  const hostname = safeHostname(doc.URL);
  const site =
    extractTelegram(doc, hostname) ??
    extractWhatsApp(doc, hostname) ??
    extractEmail(doc, hostname);
  if (site) return site;

  const visible = extractVisibleText(doc);
  if (visible.text.length >= MIN_VISIBLE_CHARS) {
    return {
      text: capAtSentence(visible.text, MAX_READ_CHARS),
      title: (visible.title || doc.title || "").trim(),
      htmlLang: doc.documentElement.lang || "",
      url: doc.URL,
      method: "visible",
    };
  }

  const readable = extractWithReadability(doc);
  if (readable.text.length < MIN_READABLE_CHARS) {
    return {
      ...readable,
      blocked: true,
      blockReason: "empty",
      snippet: collectSnippet(doc),
    };
  }
  return readable;
}

function extractWithReadability(doc: Document): ExtractedPage {
  const article = new Readability(doc.cloneNode(true) as Document).parse();
  const raw = article?.textContent?.trim() ? article.textContent : bodyText(doc);
  return {
    text: capAtSentence(collapseWhitespace(raw), MAX_READ_CHARS),
    title: (article?.title || doc.title || "").trim(),
    htmlLang: doc.documentElement.lang || "",
    url: doc.URL,
    method: "readability",
  };
}

function bodyText(doc: Document): string {
  const body = doc.body;
  if (!body) return "";
  return body.innerText;
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export { capAtSentence };
