// The computer's own voice over chrome.tts: free, no Inworld call. Used by the Standard voice.
// Only voices on this computer are used (remote: false): an online voice (Chrome's "Google …"
// voices) would send the page text off the machine, so it never speaks the free voice.
// The text is spoken one chunk (sentence) at a time, with the same chunks as Inworld
// (src/voice/chunks.ts): each chunk is spoken when the one before it ends, so only one utterance
// is ever in Chrome's hands and a long article never meets chrome.tts's utterance size limit.
import { getLanguageInfo, type SupportedLanguage } from "../config/languages";
import type { VoiceEntry } from "../config/voices";
import { platform, type PlatformTtsVoice } from "../platform";
import { splitIntoChunks, type TextChunk } from "./chunks";
import type { SpeakEvents, VoiceProvider } from "./provider";

/**
 * Bumped by stop() and by every speak(), so a speak still looking up its voice, or the next chunk
 * of a stopped read, never starts after a stop.
 */
let speakToken = 0;
/** A chunk with something to say: chrome.tts may never report the end of a blank utterance. */
const SPEAKABLE = /[\p{L}\p{N}]/u;

export const browserProvider: VoiceProvider = {
  /** True if a voice on this computer matches the language (zh-CN → any local "zh" voice). */
  async hasVoiceFor(lang) {
    return (await localVoiceFor(lang)) !== null;
  },
  speak(text, lang, voice, speed, events) {
    const token = ++speakToken;
    void localVoiceFor(lang).then((voiceName) => {
      if (token !== speakToken) return; // stopped while looking up the voice
      if (voiceName === null) return events.onError("no voice on this computer for this language");
      const chunks = splitIntoChunks(text).filter((chunk) => SPEAKABLE.test(chunk.text));
      if (chunks.length === 0) {
        events.onStart();
        return events.onEnd();
      }
      speakChunk({ token, voiceName, chunks, lang, preset: voice.browser, speed, events }, 0);
    });
  },
  setSpeed() {
    return false; // chrome.tts can't change rate mid-utterance
  },
  switchVoice() {
    return false; // chrome.tts can't change voice mid-utterance
  },
  prefetch() {
    // Nothing to prefetch: the computer's voice is local.
  },
  pause() {
    platform.tts.pause();
  },
  async resume() {
    platform.tts.resume();
    return true;
  },
  stop() {
    speakToken++;
    platform.tts.stop();
  },
  async stopLeftover() {
    browserProvider.stop(); // chrome.tts outlives the worker; its old utterance has no listener any more
  },
};

/**
 * The local voice that speaks `lang`, the same way every time: the first local voice (in
 * Chrome's order, which lists the system default first) whose language is exactly the
 * language's ttsLang (zh-CN), else the first whose primary subtag matches (zh-TW). Null if none.
 */
async function localVoiceFor(lang: SupportedLanguage): Promise<string | null> {
  const wanted = normalize(getLanguageInfo(lang).ttsLang);
  const local = (await installedVoices()).filter((voice) => voice.remote !== true && voice.voiceName && voice.lang);
  const exact = local.find((voice) => normalize(voice.lang!) === wanted);
  const sameLanguage = local.find((voice) => primarySubtag(voice.lang!) === primarySubtag(wanted));
  return (exact ?? sameLanguage)?.voiceName ?? null;
}

/** One read: the chunks to speak and how, the same voice for all of them. */
interface Read {
  token: number;
  voiceName: string;
  chunks: TextChunk[];
  lang: SupportedLanguage;
  preset: VoiceEntry["browser"];
  speed: number;
  events: SpeakEvents;
}

/**
 * Speaks chunk `index` with exactly the read's voice, so Chrome can't fall back to another
 * (possibly online) one, and the next chunk when it ends. The orchestrator hears one read:
 * onStart on the first chunk, progress as an index into the whole text, onEnd after the last.
 */
function speakChunk(read: Read, index: number): void {
  const chunk = read.chunks[index];
  const { events } = read;
  const live = () => read.token === speakToken; // false once stopped or replaced
  platform.tts.speak(
    chunk.text,
    {
      voiceName: read.voiceName,
      lang: getLanguageInfo(read.lang).ttsLang,
      pitch: read.preset.pitch,
      // chrome.tts accepts 0.1 to 10.
      rate: Math.min(10, Math.max(0.1, read.preset.rate * read.speed)),
      onEvent: (event) => {
        if (!live()) return;
        switch (event.type) {
          case "start":
            return index === 0 ? events.onStart() : events.onProgress(chunk.start);
          case "word":
            return events.onProgress(chunk.start + (event.charIndex ?? 0));
          case "end":
            return index + 1 < read.chunks.length ? speakChunk(read, index + 1) : events.onEnd();
          case "interrupted":
          case "cancelled":
            return events.onInterrupted();
          case "error":
            return events.onError(event.errorMessage ?? "speech failed");
        }
      },
    },
    () => {
      const errMsg = platform.runtime.lastErrorMessage();
      if (errMsg && live()) events.onError(errMsg || "speech failed");
    },
  );
}

/** Retries for an empty voice list: 8 × 200 ms, about 1.6 s. */
const VOICE_LIST_RETRIES = 8;
const VOICE_LIST_RETRY_MS = 200;

/**
 * Chrome's voice list. Right after Chrome starts it is empty for a moment (seen on macOS), which
 * would wrongly say this computer has no voice: an empty list is asked again for about 1.6 s.
 * A non-empty list is used at once.
 */
async function installedVoices(): Promise<PlatformTtsVoice[]> {
  let voices = await platform.tts.getVoices();
  for (let retry = 0; voices.length === 0 && retry < VOICE_LIST_RETRIES; retry++) {
    await new Promise((resolve) => setTimeout(resolve, VOICE_LIST_RETRY_MS));
    voices = await platform.tts.getVoices();
  }
  return voices;
}

/** "zh_CN" → "zh-cn", so Chrome's and the config's spellings compare equal. */
function normalize(tag: string): string {
  return tag.replace(/_/g, "-").toLowerCase();
}

function primarySubtag(tag: string): string {
  return tag.split(/[-_]/)[0].toLowerCase();
}
