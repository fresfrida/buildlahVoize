// Splits text for /api/translate. Same rule as the website (web/src/providers/translate.ts
// splitTextForTranslation): paragraphs first, then a long paragraph at its last sentence end before
// the limit, else at a space, else a hard cut. One addition: Chinese/Japanese sentence ends
// (。！？), which have no space after them, also count as sentence ends.
const SENTENCE_ENDS = [". ", "。", "！", "？", "! ", "? "];

function lastSentenceEnd(text: string, maxChars: number): number {
  let best = -1;
  for (const end of SENTENCE_ENDS) {
    const at = text.lastIndexOf(end, maxChars - 1);
    if (at >= 0) best = Math.max(best, at + 1); // cut just after the punctuation mark
  }
  return best;
}

export function splitTextForTranslation(text: string, maxChars: number): string[] {
  const normalized = text.trim();
  if (normalized.length <= maxChars) return normalized ? [normalized] : [];

  const chunks: string[] = [];
  let current = "";
  const pushCurrent = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };

  for (const para of normalized.split(/\n{2,}/)) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    if (trimmed.length > maxChars) {
      pushCurrent();
      let remaining = trimmed;
      while (remaining.length > maxChars) {
        let splitAt = lastSentenceEnd(remaining, maxChars);
        if (splitAt < maxChars * 0.4) splitAt = remaining.lastIndexOf(" ", maxChars) + 1;
        if (splitAt < maxChars * 0.4) splitAt = maxChars;
        chunks.push(remaining.slice(0, splitAt).trim());
        remaining = remaining.slice(splitAt).trim();
      }
      if (remaining) current = remaining;
      continue;
    }

    const candidate = current ? `${current}\n\n${trimmed}` : trimmed;
    if (candidate.length > maxChars) {
      pushCurrent();
      current = trimmed;
    } else {
      current = candidate;
    }
  }
  pushCurrent();
  return chunks;
}
