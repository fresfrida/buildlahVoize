import fs from "node:fs";
import path from "node:path";
import express, { Request, Response } from "express";
import { normalizeLanguageTag, PORT, PROJECT_ID, SupportedLanguage } from "./config.js";
import { corsMiddleware } from "./middleware/cors.js";
import { createRateLimiter } from "./middleware/rateLimit.js";
import { AiProvider, GeminiAiProvider } from "./providers/ai.js";
import {
  GeminiVoiceProvider,
  resolveServerVoiceKey,
  VOICE_CATALOG,
  VoiceProvider,
} from "./providers/voice.js";
import { extractReadableUrl } from "./utils/extract.js";
import { SsrfBlockedError } from "./utils/ssrf.js";

const MAX_URL_LENGTH = 2048;

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "64kb" }));
app.use(corsMiddleware);
app.use("/api", createRateLimiter());

const aiProvider: AiProvider = new GeminiAiProvider();
const voiceProvider: VoiceProvider = new GeminiVoiceProvider();

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ ok: true, project: PROJECT_ID });
});

app.get("/api/voices", (_req: Request, res: Response) => {
  res.json({ voices: VOICE_CATALOG });
});

app.post("/api/tts", async (req: Request, res: Response) => {
  const { text, voiceKey, language } = req.body ?? {};

  if (typeof text !== "string" || text.trim().length === 0) {
    res.status(400).json({ error: "Missing or empty text" });
    return;
  }
  if (text.length > 600) {
    res.status(400).json({ error: "Text exceeds 600 character TTS chunk limit" });
    return;
  }
  const resolvedVoiceKey = resolveServerVoiceKey(voiceKey);
  if (!resolvedVoiceKey) {
    res.status(400).json({ error: "Invalid voiceKey" });
    return;
  }

  const resolvedLang: SupportedLanguage = normalizeLanguageTag(language) ?? "en";

  try {
    const result = await voiceProvider.synthesize({
      text: text.trim(),
      voiceKey: resolvedVoiceKey,
      language: resolvedLang,
    });
    res.json(result);
  } catch (err) {
    console.error("[/api/tts]", err);
    res.status(502).json({ error: "TTS synthesis failed" });
  }
});

app.post("/api/translate", async (req: Request, res: Response) => {
  const { text, sourceLanguage, targetLanguage } = req.body ?? {};

  if (typeof text !== "string" || text.trim().length === 0) {
    res.status(400).json({ error: "Missing or empty text" });
    return;
  }
  if (text.length > 8000) {
    res.status(400).json({ error: "Text exceeds 8000 character translate limit" });
    return;
  }
  const normalizedTarget = normalizeLanguageTag(targetLanguage);
  if (!normalizedTarget) {
    res.status(400).json({ error: "Invalid targetLanguage (expected BCP-47 language tag, e.g. en, ja, fr, zh)" });
    return;
  }

  const resolvedSource = normalizeLanguageTag(sourceLanguage) ?? undefined;

  if (resolvedSource === normalizedTarget) {
    res.json({ translatedText: text, targetLanguage: normalizedTarget, provider: "gemini" });
    return;
  }

  try {
    const translatedText = await aiProvider.translate({
      text,
      sourceLanguage: resolvedSource,
      targetLanguage: normalizedTarget,
    });
    res.json({ translatedText, targetLanguage: normalizedTarget, provider: "gemini" });
  } catch (err) {
    console.error("[/api/translate]", err);
    res.status(502).json({ error: "Translation failed" });
  }
});

app.post("/api/read-url", async (req: Request, res: Response) => {
  const { url, targetLanguage } = req.body ?? {};

  if (typeof url !== "string" || url.trim().length === 0) {
    res.status(400).json({ error: "Missing url" });
    return;
  }
  const trimmedUrl = url.trim();
  if (trimmedUrl.length > MAX_URL_LENGTH) {
    res.status(400).json({ error: `URL exceeds ${MAX_URL_LENGTH} character limit` });
    return;
  }

  const targetLang = normalizeLanguageTag(targetLanguage) ?? undefined;

  try {
    const extracted = await extractReadableUrl(trimmedUrl);
    if (extracted.ok) {
      res.json({
        mode: "full",
        title: extracted.title,
        text: extracted.text,
        language: extracted.language,
      });
      return;
    }

    const summary = await aiProvider.summarizeForListening({
      url: trimmedUrl,
      title: extracted.title,
      snippet: extracted.partialSnippet,
      reason: extracted.reason,
      targetLanguage: targetLang,
    });

    res.json({
      mode: "summary",
      summaryReason: extracted.reason,
      title: extracted.title || new URL(trimmedUrl).hostname,
      text: summary.text,
      language: summary.language,
    });
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      res.status(400).json({ error: err.message });
      return;
    }
    console.error("[/api/read-url]", err);
    res.status(502).json({ error: "Could not read or summarize URL" });
  }
});

app.post("/api/summarize", async (req: Request, res: Response) => {
  const { title, url, snippet, targetLanguage } = req.body ?? {};
  const targetLang = normalizeLanguageTag(targetLanguage) ?? undefined;

  const cleanTitle = typeof title === "string" ? title.trim().slice(0, 300) : "";
  const cleanUrl = typeof url === "string" ? url.trim().slice(0, MAX_URL_LENGTH) : "";
  const cleanSnippet = typeof snippet === "string" ? snippet.trim().slice(0, 4000) : "";

  if (!cleanTitle && !cleanUrl && !cleanSnippet) {
    res.status(400).json({ error: "Provide at least one non-empty title, url, or snippet" });
    return;
  }

  try {
    const summary = await aiProvider.summarizeForListening({
      title: cleanTitle || undefined,
      url: cleanUrl || undefined,
      snippet: cleanSnippet || undefined,
      targetLanguage: targetLang,
    });

    res.json({
      mode: "summary",
      title: cleanTitle || "Page summary",
      text: summary.text,
      language: summary.language,
    });
  } catch (err) {
    console.error("[/api/summarize]", err);
    res.status(502).json({ error: "Could not generate summary" });
  }
});

const webDistDir = path.resolve(import.meta.dirname, "../../web/dist");
if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.get("/{*splat}", (req: Request, res: Response) => {
    if (req.path.startsWith("/api")) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.sendFile(path.join(webDistDir, "index.html"));
  });
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Voize server listening on http://0.0.0.0:${PORT} (project=${PROJECT_ID})`);
});
