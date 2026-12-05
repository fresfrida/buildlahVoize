export interface TextSentence {
  index: number;
  text: string;
}

const FIRST_CHUNK_MAX_CHARS = 90;
const MAX_TTS_CHUNK_CHARS = 380;

function splitAtNaturalBoundary(text: string, maxChars: number): [string, string] {
  if (text.length <= maxChars) return [text, ""];

  // Prefer clause/comma boundary first, then whitespace
  const slice = text.slice(0, maxChars + 1);
  const sentenceEnd = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
    slice.lastIndexOf("。"),
    slice.lastIndexOf("！"),
    slice.lastIndexOf("？")
  );
  if (sentenceEnd >= Math.floor(maxChars * 0.35)) {
    return [text.slice(0, sentenceEnd + 1).trim(), text.slice(sentenceEnd + 1).trim()];
  }

  const clauseEnd = Math.max(
    slice.lastIndexOf(", "),
    slice.lastIndexOf("; "),
    slice.lastIndexOf(": "),
    slice.lastIndexOf("，"),
    slice.lastIndexOf("、")
  );
  if (clauseEnd >= Math.floor(maxChars * 0.35)) {
    return [text.slice(0, clauseEnd + 1).trim(), text.slice(clauseEnd + 1).trim()];
  }

  let spaceAt = slice.lastIndexOf(" ");
  if (spaceAt < Math.floor(maxChars * 0.35)) {
    spaceAt = maxChars;
  }
  return [text.slice(0, spaceAt).trim(), text.slice(spaceAt).trim()];
}

/**
 * Splits article or summary text into spoken sentences:
 * first chunk <= 90 chars for fast first-byte TTS, remaining chunks <= 380 chars.
 */
export function splitIntoSentences(rawText: string): TextSentence[] {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const paragraphs = normalized.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const rawSentences: string[] = [];

  for (const para of paragraphs) {
    const parts = para.match(/[^.!?。！？।]+(?:[.!?。！？।]+|$)/g) ?? [para];
    for (const part of parts) {
      let remaining = part.trim();
      while (remaining) {
        const limit = rawSentences.length === 0 ? FIRST_CHUNK_MAX_CHARS : MAX_TTS_CHUNK_CHARS;
        if (remaining.length <= limit) {
          rawSentences.push(remaining);
          break;
        }
        const [head, tail] = splitAtNaturalBoundary(remaining, limit);
        if (head) rawSentences.push(head);
        remaining = tail;
      }
    }
  }

  return rawSentences.map((text, index) => ({ index, text }));
}

/**
 * Estimates total spoken duration in seconds based on word/character count and speed.
 */
export function estimateSecondsForText(text: string, speed = 1): number {
  const nonSpaceScriptChars = (
    text.match(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af\u0e00-\u0e7f\u0b80-\u0bff]/g) ?? []
  ).length;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const baseSec = Math.max(1, words / 2.5 + nonSpaceScriptChars / 4.5);
  return Math.max(1, Math.round(baseSec / speed));
}
