import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import type { Response as UndiciResponse } from "undici";
import { extractText, getMeta } from "unpdf";
import { SupportedLanguage } from "../config.js";
import { detectLanguage } from "./language.js";
import { safeFetchPublicUrl, SsrfBlockedError } from "./ssrf.js";

const CHROME_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

const MIN_READABLE_CHARS = 150;
const MIN_READABILITY_THRESHOLD = 300;
const MAX_RETURN_CHARS = 200_000;
const MAX_HTML_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_PDF_BYTES = 12 * 1024 * 1024; // 12 MB
const BODY_READ_TIMEOUT_MS = 6_000;

export type ExtractionResult =
  | {
      ok: true;
      title: string;
      text: string;
      language: SupportedLanguage;
    }
  | {
      ok: false;
      reason: string;
      status?: number;
      title?: string;
      partialSnippet?: string;
    };

class PayloadTooLargeError extends Error {
  constructor(limitBytes: number) {
    super(`Response exceeded ${Math.round(limitBytes / (1024 * 1024))} MB limit`);
    this.name = "PayloadTooLargeError";
  }
}

async function readBoundedBytes(
  response: UndiciResponse,
  maxBytes: number
): Promise<Uint8Array> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw new PayloadTooLargeError(maxBytes);
    }
  }

  if (!response.body) {
    return new Uint8Array(0);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, BODY_READ_TIMEOUT_MS);

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (timedOut) {
        throw new Error("Timed out reading response body");
      }
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);

      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new PayloadTooLargeError(maxBytes);
      }
      chunks.push(chunk);
    }
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

async function readBoundedText(
  response: UndiciResponse,
  maxBytes: number
): Promise<string> {
  const bytes = await readBoundedBytes(response, maxBytes);
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function cleanText(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_RETURN_CHARS);
}

/**
 * Fallback extractor for news portals / multi-card homepages where Readability skips headline lists.
 */
function extractNewsPortalText(html: string): string {
  const { document } = parseHTML(html);
  const root = document.querySelector("main, [role='main']") ?? document.body;
  if (!root) return "";

  const noiseNodes = root.querySelectorAll(
    "nav, aside, footer, header, script, style, noscript, template, form, button, [aria-hidden='true']"
  );
  for (const node of noiseNodes) {
    node.remove();
  }

  const blocks = root.querySelectorAll("h1, h2, h3, h4, p, li, blockquote");
  const seen = new Set<string>();
  const lines: string[] = [];

  for (const el of blocks) {
    const tag = el.tagName?.toUpperCase() ?? "";
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (text.length < 15 && tag !== "P" && tag !== "H1") continue;
    if (text.length < 4) continue;

    const dedupeKey = text.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const withPunctuation = /[.!?。！？।…:]$/.test(text) ? text : `${text}.`;
    lines.push(withPunctuation);
  }

  return cleanText(lines.join("\n\n"));
}

function matchGoogleDocId(url: URL): string | null {
  if (url.hostname !== "docs.google.com") return null;
  const match = url.pathname.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

function matchGoogleDriveFileId(url: URL): string | null {
  if (url.hostname !== "drive.google.com") return null;
  const pathMatch = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (pathMatch) return pathMatch[1];
  const queryId = url.searchParams.get("id");
  if (url.pathname === "/open" && queryId && /^[a-zA-Z0-9_-]+$/.test(queryId)) {
    return queryId;
  }
  return null;
}

async function extractPdfBytes(bytes: Uint8Array, fallbackTitle: string): Promise<ExtractionResult> {
  try {
    const { text } = await extractText(bytes, { mergePages: true });
    let title = fallbackTitle;
    try {
      const meta = await getMeta(bytes);
      const pdfTitle = typeof meta?.info?.Title === "string" ? meta.info.Title.trim() : "";
      if (pdfTitle) title = pdfTitle;
    } catch {
      // Metadata is optional
    }

    const cleaned = cleanText(typeof text === "string" ? text : "");
    if (cleaned.length < MIN_READABLE_CHARS) {
      return {
        ok: false,
        reason: "PDF appears image-only or has too little selectable text",
        title,
        partialSnippet: cleaned,
      };
    }

    return {
      ok: true,
      title,
      text: cleaned,
      language: detectLanguage(cleaned),
    };
  } catch (err) {
    return {
      ok: false,
      reason: `Could not parse PDF: ${err instanceof Error ? err.message : "unknown error"}`,
      title: fallbackTitle,
    };
  }
}

export async function extractReadableUrl(rawUrl: string): Promise<ExtractionResult> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "Invalid URL" };
  }

  const baseTitle = parsed.hostname.replace(/^www\./, "");

  // 1. Google Docs special extractor
  const docId = matchGoogleDocId(parsed);
  if (docId) {
    const exportUrl = `https://docs.google.com/document/d/${docId}/export?format=txt`;
    let close: (() => Promise<void>) | undefined;
    try {
      const fetched = await safeFetchPublicUrl(exportUrl, {
        headers: { "User-Agent": CHROME_USER_AGENT },
      });
      close = fetched.close;
      const { response } = fetched;
      const contentType = response.headers.get("content-type") ?? "";
      if (!response.ok || contentType.includes("text/html")) {
        await response.body?.cancel().catch(() => {});
        return {
          ok: false,
          status: response.status,
          reason: "Google Doc is private or requires sign-in",
          title: "Google Doc",
        };
      }
      const txt = cleanText(await readBoundedText(response, MAX_HTML_BYTES));
      if (txt.length < MIN_READABLE_CHARS) {
        return {
          ok: false,
          reason: "Google Doc is empty or inaccessible",
          title: "Google Doc",
          partialSnippet: txt,
        };
      }
      const firstLine = txt.split("\n")[0]?.trim().slice(0, 120);
      return {
        ok: true,
        title: firstLine || "Google Doc",
        text: txt,
        language: detectLanguage(txt),
      };
    } catch (err) {
      if (err instanceof SsrfBlockedError) throw err;
      return {
        ok: false,
        reason: err instanceof PayloadTooLargeError ? err.message : "Failed to fetch Google Doc",
        title: "Google Doc",
      };
    } finally {
      await close?.();
    }
  }

  // 2. Google Drive PDF special extractor
  const driveId = matchGoogleDriveFileId(parsed);
  if (driveId) {
    const downloadUrl = `https://drive.google.com/uc?export=download&id=${driveId}`;
    let close: (() => Promise<void>) | undefined;
    try {
      const fetched = await safeFetchPublicUrl(downloadUrl, {
        headers: { "User-Agent": CHROME_USER_AGENT },
      });
      close = fetched.close;
      const { response } = fetched;
      const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
      if (!response.ok || !contentType.includes("application/pdf")) {
        await response.body?.cancel().catch(() => {});
        return {
          ok: false,
          status: response.status,
          reason: "Google Drive file is login-gated or not a direct PDF",
          title: "Google Drive Document",
        };
      }
      const bytes = await readBoundedBytes(response, MAX_PDF_BYTES);
      return await extractPdfBytes(bytes, "Google Drive PDF");
    } catch (err) {
      if (err instanceof SsrfBlockedError) throw err;
      return {
        ok: false,
        reason: err instanceof PayloadTooLargeError ? err.message : "Failed to fetch Google Drive file",
        title: "Google Drive Document",
      };
    } finally {
      await close?.();
    }
  }

  // 3. Standard web page or direct PDF
  let close: (() => Promise<void>) | undefined;
  try {
    const fetched = await safeFetchPublicUrl(rawUrl, {
      headers: {
        "User-Agent": CHROME_USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    close = fetched.close;
    const { response, finalUrl } = fetched;

    if ([401, 403, 429].includes(response.status) || !response.ok) {
      await response.body?.cancel().catch(() => {});
      return {
        ok: false,
        status: response.status,
        reason: `Site returned HTTP ${response.status}`,
        title: baseTitle,
      };
    }

    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("application/pdf") || finalUrl.toLowerCase().endsWith(".pdf")) {
      const bytes = await readBoundedBytes(response, MAX_PDF_BYTES);
      const fileName = decodeURIComponent(new URL(finalUrl).pathname.split("/").pop() || baseTitle);
      return await extractPdfBytes(bytes, fileName);
    }

    const html = await readBoundedText(response, MAX_HTML_BYTES);
    const { document } = parseHTML(html);
    const htmlLang = document.documentElement?.getAttribute("lang");
    const docTitle = document.title?.trim() || baseTitle;
    const isPortalLike =
      document.querySelectorAll("article").length >= 5 ||
      document.querySelectorAll("main h2, main h3, [role='main'] h2, [role='main'] h3").length >= 8;

    const reader = new Readability(document as unknown as Document);
    const article = reader.parse();

    const readabilityText = cleanText(article?.textContent || "");
    const resolvedTitle = article?.title?.trim() || docTitle;

    let finalText = readabilityText;
    if (readabilityText.length < MIN_READABILITY_THRESHOLD || isPortalLike) {
      const portalText = extractNewsPortalText(html);
      if (
        portalText.length > readabilityText.length &&
        (readabilityText.length < MIN_READABILITY_THRESHOLD || portalText.length > readabilityText.length * 1.25)
      ) {
        finalText = portalText;
      }
    }

    if (finalText.length < MIN_READABLE_CHARS) {
      return {
        ok: false,
        reason: "Page returned too little readable text (likely JS-rendered or paywalled)",
        title: resolvedTitle,
        partialSnippet: finalText,
      };
    }

    return {
      ok: true,
      title: resolvedTitle,
      text: finalText,
      language: detectLanguage(finalText, htmlLang),
    };
  } catch (err) {
    if (err instanceof SsrfBlockedError) throw err;
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Network error fetching URL",
      title: baseTitle,
    };
  } finally {
    await close?.();
  }
}
