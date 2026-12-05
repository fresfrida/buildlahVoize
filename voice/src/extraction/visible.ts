// Collects the article text a person actually sees, from the live page (real layout and CSS).
// Screen-reader-only text (for example BBC's "图像来源，") is skipped.

const ARTICLE_SELECTORS = ["article", "main", '[role="main"]'];
const PORTAL_SELECTORS = ["main", '[role="main"]'];
const BLOCKS = "h1, h2, h3, h4, p, li, blockquote";
const SKIPPED_ANCESTORS = 'nav, aside, footer, header, figure, figcaption, form, button, table, [aria-hidden="true"]';
/** Footnote markers such as "[1]" or "[f]" (Wikipedia's sup.reference, and similar). */
const FOOTNOTE_MARKER = /^\[[^\]]{1,4}\]$/;
const NON_TEXT_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);
/** The usual screen-reader-only patterns, normalised (spaces and "px" removed). */
const HIDDEN_CLIP_PATHS = new Set(["inset(100%)", "inset(50%)"]);
const HIDDEN_CLIPS = new Set(["rect(0,0,0,0)", "rect(1,1,1,1)"]);
const SENTENCE_END = /[。！？.!?：:;；…"”'’)）]$/;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]$/u;
const MIN_PORTAL_BLOCK_CHARS = 15;
const MIN_PORTAL_TEXT_CHARS = 200;

export interface VisibleText {
  title: string;
  text: string;
}

export function extractVisibleText(doc: Document): VisibleText {
  const seen = new Map<Element, boolean>();
  const h1 = Array.from(doc.querySelectorAll("h1")).find((el) => isSeen(el, seen) && !el.closest('[aria-hidden="true"]'));
  const title = h1 ? visibleTextOf(h1, seen) : "";
  const isPortal = doc.querySelectorAll("article").length > 2;
  const root = findArticleRoot(doc, seen, isPortal);
  let blocks = root ? collectBlocks(root, h1, title, seen, isPortal) : [];
  if (isPortal && blocks.join(" ").length < MIN_PORTAL_TEXT_CHARS && doc.body && root !== doc.body) {
    blocks = collectBlocks(doc.body, h1, title, seen, true);
  }
  const parts = [title, ...blocks].filter(Boolean).map(withSentenceEnd);
  return { title, text: parts.join(" ") };
}

function findArticleRoot(doc: Document, seen: Map<Element, boolean>, isPortal: boolean): Element | null {
  const selectors = isPortal ? PORTAL_SELECTORS : ARTICLE_SELECTORS;
  for (const selector of selectors) {
    const match = Array.from(doc.querySelectorAll(selector)).find((el) => isSeen(el, seen));
    if (match) return match;
  }
  // No landmark (or multi-card portal without <main>): pick the parent with the longest visible blocks.
  const blockTag = isPortal ? "p, h2, h3, h4" : "p";
  const totals = new Map<Element, number>();
  for (const block of Array.from(doc.querySelectorAll(blockTag))) {
    const parent = block.parentElement;
    if (!parent || !isSeen(block, seen)) continue;
    const len = visibleTextOf(block, seen).length;
    if (isPortal && len < MIN_PORTAL_BLOCK_CHARS) continue;
    totals.set(parent, (totals.get(parent) ?? 0) + len);
  }
  let best: Element | null = null;
  let bestLength = 0;
  for (const [el, length] of totals) {
    if (length > bestLength) [best, bestLength] = [el, length];
  }
  return best ?? (isPortal ? doc.body : null);
}

function collectBlocks(
  root: Element,
  h1: Element | undefined,
  title: string,
  seen: Map<Element, boolean>,
  isPortal: boolean,
): string[] {
  const texts: string[] = [];
  const seenTexts = new Set<string>();
  if (title) seenTexts.add(title.toLowerCase());

  for (const block of Array.from(root.querySelectorAll(BLOCKS))) {
    if (h1 && (h1 === block || h1.contains(block))) continue;
    if (block.closest(SKIPPED_ANCESTORS)) continue;
    const outer = block.parentElement?.closest(BLOCKS);
    if (outer && root.contains(outer)) continue; // read once, as part of the outer block
    const text = visibleTextOf(block, seen);
    if (!text) continue;
    if (isPortal && text.length < MIN_PORTAL_BLOCK_CHARS) continue;
    const key = text.toLowerCase();
    if (seenTexts.has(key)) continue;
    seenTexts.add(key);
    texts.push(text);
  }
  return texts;
}

/** Text of the visible text nodes under `el`, whitespace collapsed. */
function visibleTextOf(el: Element, seen: Map<Element, boolean>): string {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || NON_TEXT_TAGS.has(parent.tagName)) continue;
    if (parent !== el && parent.closest(SKIPPED_ANCESTORS) && !el.closest(SKIPPED_ANCESTORS)) continue;
    if (isInFootnoteMarker(parent)) continue;
    if (!isChainSeen(parent, el, seen)) continue;
    text += node.textContent ?? "";
  }
  return text.replace(/\s+/g, " ").trim();
}

function isInFootnoteMarker(el: Element): boolean {
  const sup = el.closest("sup");
  if (!sup) return false;
  return sup.classList.contains("reference") || FOOTNOTE_MARKER.test((sup.textContent ?? "").trim());
}

/** The text's element and its ancestors up to the block must all be seen. */
function isChainSeen(from: Element, upTo: Element, seen: Map<Element, boolean>): boolean {
  for (let el: Element | null = from; el; el = el.parentElement) {
    if (!isSeen(el, seen)) return false;
    if (el === upTo) return true;
  }
  return true;
}

function isSeen(el: Element, seen: Map<Element, boolean>): boolean {
  const cached = seen.get(el);
  if (cached !== undefined) return cached;
  const result = computeSeen(el);
  seen.set(el, result);
  return result;
}

function computeSeen(el: Element): boolean {
  if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) {
    return false;
  }
  const style = getComputedStyle(el);
  if (style.display !== "contents") {
    const box = el.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1) return false;
  }
  if (HIDDEN_CLIP_PATHS.has(normalise(style.clipPath))) return false;
  if (HIDDEN_CLIPS.has(normalise(style.clip))) return false;
  return true;
}

function normalise(value: string): string {
  return value.replace(/\s+/g, "").replace(/px/g, "");
}

/** Blocks are joined with a sentence break so the voice pauses between them. */
function withSentenceEnd(text: string): string {
  if (SENTENCE_END.test(text)) return text;
  return text + (CJK.test(text) ? "。" : ".");
}
