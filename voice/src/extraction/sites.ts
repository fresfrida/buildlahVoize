// Site-aware extraction helpers: selection, Telegram Web, WhatsApp Web, Gmail/Outlook,
// Google Docs, and Google Drive / PDF viewers. Pure DOM + same-origin fetch only.
import { MAX_READ_CHARS } from "../config/constants";
import type { ExtractedPage, ExtractionMethod } from "../shared/types";

const MIN_SELECTION_CHARS = 20;
const MIN_SITE_CHARS = 20;
const MIN_PDF_CHARS = 80;
const GOOGLE_DOC_URL_RE = /^https:\/\/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/;
const DRIVE_PDF_URL_RE = /^https:\/\/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/;
const SENTENCE_ENDS = /[。！？.!?]/g;
const SENTENCE_LOOKBACK = 300;
const SENTENCE_TERMINATOR = /[。！？.!?：:;；…"”'’)）]$/;
const EXPORT_TIMEOUT_MS = 5000;

export function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function capAtSentence(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  let lastEnd = -1;
  for (const match of cut.matchAll(SENTENCE_ENDS)) lastEnd = match.index;
  return lastEnd >= max - SENTENCE_LOOKBACK ? cut.slice(0, lastEnd + 1) : cut;
}

function endSentence(text: string): string {
  const clean = collapseWhitespace(text);
  if (!clean) return "";
  return SENTENCE_TERMINATOR.test(clean) ? clean : `${clean}.`;
}

function isElementVisible(el: Element): boolean {
  if (typeof el.checkVisibility === "function") {
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
  }
  return true;
}

function buildResult(
  doc: Document,
  text: string,
  method: ExtractionMethod,
  titleOverride?: string,
): ExtractedPage {
  return {
    text: capAtSentence(collapseWhitespace(text), MAX_READ_CHARS),
    title: (titleOverride || doc.title || "").trim(),
    htmlLang: doc.documentElement.lang || "",
    url: doc.URL,
    method,
  };
}

export function collectSnippet(doc: Document): string {
  const metaDesc = doc.querySelector('meta[name="description"], meta[property="og:description"]')?.getAttribute("content") ?? "";
  const body = doc.body?.innerText ? collapseWhitespace(doc.body.innerText).slice(0, 600) : "";
  return collapseWhitespace([doc.title, metaDesc, body].filter(Boolean).join(" — ")).slice(0, 800);
}

/** 1. Direct user selection (>= 20 chars) always wins on any page. */
export function extractSelection(doc: Document): ExtractedPage | null {
  const selection = (doc.defaultView?.getSelection?.() ?? doc.getSelection?.())?.toString().trim() ?? "";
  if (selection.length < MIN_SELECTION_CHARS) return null;
  return buildResult(doc, selection, "selection");
}

/** 2. Telegram Web (web.telegram.org): active chat pane only, skipping left sidebar. */
export function extractTelegram(doc: Document, hostname: string): ExtractedPage | null {
  if (hostname !== "web.telegram.org" && !hostname.endsWith(".telegram.org")) return null;
  const pane =
    doc.querySelector("#MiddleColumn .messages-layout") ??
    doc.querySelector(".messages-container") ??
    doc.querySelector(".bubbles-inner") ??
    doc.querySelector(".MessageList");
  if (!pane) return null;

  const selectors = [".text-content", ".translatable-message", ".bubble .message", "[data-message-id] .text-content"];
  const seen = new Set<Element>();
  const parts: string[] = [];
  for (const el of Array.from(pane.querySelectorAll(selectors.join(", ")))) {
    if (seen.has(el) || el.closest("#column-left, .chat-list, .sidebar, [class*='sidebar']")) continue;
    // Skip nested duplicates
    if (Array.from(seen).some((parent) => parent.contains(el))) continue;
    if (!isElementVisible(el)) continue;
    seen.add(el);
    const text = endSentence(el.textContent ?? "");
    if (text) parts.push(text);
  }
  const combined = parts.join(" ");
  if (combined.length < MIN_SITE_CHARS) return null;
  const chatTitle =
    collapseWhitespace(
      doc.querySelector("#MiddleColumn .ChatInfo .title, .top .peer-title, .chat-info .peer-title")?.textContent ?? "",
    ) || doc.title;
  return buildResult(doc, combined, "telegram", chatTitle);
}

/** 3. WhatsApp Web (web.whatsapp.com): visible message bubbles in #main, skipping #pane-side. */
export function extractWhatsApp(doc: Document, hostname: string): ExtractedPage | null {
  if (hostname !== "web.whatsapp.com") return null;
  const main = doc.querySelector("#main");
  if (!main) return null;

  const nodes = Array.from(
    main.querySelectorAll(
      '[data-testid="msg-container"] .selectable-text, .message-in .selectable-text, .message-out .selectable-text, [data-pre-plain-text] .selectable-text',
    ),
  );
  const seen = new Set<Element>();
  const parts: string[] = [];
  for (const el of nodes) {
    if (el.closest("#pane-side")) continue;
    if (nodes.some((other) => other !== el && other.contains(el))) continue;
    if (seen.has(el) || !isElementVisible(el)) continue;
    seen.add(el);
    const text = endSentence(el.textContent ?? "");
    if (text) parts.push(text);
  }
  const combined = parts.join(" ");
  if (combined.length < MIN_SITE_CHARS) return null;
  const chatTitle =
    collapseWhitespace(main.querySelector("header [title], header span[dir='auto']")?.textContent ?? "") || doc.title;
  return buildResult(doc, combined, "whatsapp", chatTitle);
}

/** 4. Gmail & Outlook Web: open email subject + visible message bodies (skip inbox list/nav). */
export function extractEmail(doc: Document, hostname: string): ExtractedPage | null {
  const isGmail = hostname === "mail.google.com";
  const isOutlook = hostname === "outlook.live.com" || hostname === "outlook.office.com" || hostname === "outlook.office365.com";
  if (!isGmail && !isOutlook) return null;

  if (isGmail) {
    const subjectEl = doc.querySelector('[role="main"] h2.hP, [data-thread-perm-id] h2, [role="main"] h2');
    const subject = collapseWhitespace(subjectEl?.textContent ?? "");
    const bodies = Array.from(doc.querySelectorAll('[role="main"] .a3s, [data-message-id] .a3s')).filter(
      (el) => isElementVisible(el) && !el.closest('[aria-hidden="true"]'),
    );
    const bodyParts = bodies.map((el) => endSentence(el.textContent ?? "")).filter(Boolean);
    const combined = [subject ? endSentence(subject) : "", ...bodyParts].filter(Boolean).join(" ");
    if (combined.length < MIN_SITE_CHARS) return null;
    return buildResult(doc, combined, "email", subject || doc.title);
  }

  // Outlook Web
  const main = doc.querySelector('[role="main"]') ?? doc;
  const subjectEl = main.querySelector('[role="heading"][aria-level="2"], [aria-label*="Subject"], span[class*="subject"]');
  const subject = collapseWhitespace(subjectEl?.textContent ?? "");
  const bodies = Array.from(
    main.querySelectorAll('[aria-label="Message body"], .ReadingPaneContents [role="document"], [role="document"]'),
  ).filter((el) => isElementVisible(el) && !el.closest('[role="listbox"], nav'));
  const bodyParts = bodies.map((el) => endSentence(el.textContent ?? "")).filter(Boolean);
  const combined = [subject ? endSentence(subject) : "", ...bodyParts].filter(Boolean).join(" ");
  if (combined.length < MIN_SITE_CHARS) return null;
  return buildResult(doc, combined, "email", subject || doc.title);
}

/** 5. Google Docs (docs.google.com/document/d/<id>): same-origin export or accessibility fallback. */
export async function extractGoogleDocs(doc: Document): Promise<ExtractedPage | null> {
  const match = doc.URL.match(GOOGLE_DOC_URL_RE);
  if (!match) return null;
  const docId = match[1];
  const cleanTitle = (doc.title || "").replace(/\s*-\s*Google Docs\s*$/i, "").trim();

  // First try same-origin text export with user's cookies.
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EXPORT_TIMEOUT_MS);
    const res = await fetch(`https://docs.google.com/document/d/${docId}/export?format=txt`, {
      credentials: "include",
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (res.ok) {
      const raw = await res.text();
      const trimmed = raw.trim();
      if (trimmed.length >= MIN_PDF_CHARS && !/^<!doctype|^<html/i.test(trimmed)) {
        return buildResult(doc, trimmed, "google-docs", cleanTitle || doc.title);
      }
    }
  } catch {
    // Export blocked or timed out; fall through to accessibility DOM check / blocked fallback.
  }

  // Fallback: check accessibility DOM text if screen reader / DOM text layer is enabled.
  const domText = Array.from(doc.querySelectorAll(".kix-paragraphrenderer, [role='textbox']"))
    .map((el) => el.textContent ?? "")
    .join(" ");
  const collapsed = collapseWhitespace(domText);
  if (collapsed.length >= MIN_PDF_CHARS) {
    return buildResult(doc, collapsed, "google-docs", cleanTitle || doc.title);
  }

  return {
    text: "",
    title: cleanTitle || (doc.title || "").trim(),
    htmlLang: doc.documentElement.lang || "",
    url: doc.URL,
    method: "google-docs",
    blocked: true,
    blockReason: "google-docs",
    snippet: collectSnippet(doc),
  };
}

/** 6. Google Drive PDF viewer / PDF documents: read .textLayer spans if rendered, else mark blocked. */
export function extractPdfOrDrive(doc: Document): ExtractedPage | null {
  const url = doc.URL;
  const isDriveFile = DRIVE_PDF_URL_RE.test(url);
  const isPdfUrl = /\.pdf([?#]|$)/i.test(url);
  const isPdfDoc =
    doc.contentType === "application/pdf" || Boolean(doc.querySelector('embed[type="application/pdf"]'));
  if (!isDriveFile && !isPdfUrl && !isPdfDoc) return null;

  const spans = Array.from(doc.querySelectorAll(".textLayer span, .ndfHFb-c4YZDc-cYSp0e-DARUcf span"));
  const text = collapseWhitespace(spans.map((span) => span.textContent ?? "").join(" "));
  if (text.length >= MIN_PDF_CHARS) {
    return buildResult(doc, text, "pdf");
  }

  return {
    text: "",
    title: (doc.title || "").replace(/\s*-\s*Google Drive\s*$/i, "").trim(),
    htmlLang: doc.documentElement.lang || "",
    url: doc.URL,
    method: "pdf",
    blocked: true,
    blockReason: "drive-pdf",
    snippet: collectSnippet(doc),
  };
}
