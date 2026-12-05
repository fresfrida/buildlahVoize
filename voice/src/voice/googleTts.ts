// Google Gemini / Cloud TTS via backend proxy: POST ${BACKEND_URL}/api/tts.
// Text is synthesized sentence by sentence (src/voice/chunks.ts): chunk 1 plays as soon as it
// arrives, and the next CHUNKS_AHEAD chunks are synthesized ahead with hover prefetch, in-memory
// chunk cache, playbackRate speed, Web Audio Robot effect, and 120ms voice-switch crossfade.
import {
  BACKEND_URL,
  CHUNK_CACHE_SIZE,
  CHUNKED_PLAYBACK,
  CHUNKS_AHEAD,
  SWITCH_TIMEOUT_MS,
  type Speed,
} from "../config/constants";
import { getLanguageInfo, type SupportedLanguage } from "../config/languages";
import type { VoiceEntry } from "../config/voices";
import { platform } from "../platform";
import {
  OFFSCREEN_PATH,
  type OffscreenCommand,
  type OffscreenEffect,
  type OffscreenReply,
} from "../shared/offscreen-messages";
import { isFromOffscreen, parseOffscreenEvent } from "../shared/validate";
import { splitIntoChunks, type TextChunk } from "./chunks";
import type { SpeakEvents, SwitchOutcome, VoiceProvider } from "./provider";

const MAX_IN_FLIGHT = CHUNKS_AHEAD;

/** The Voize server's /api/tts reply (server/src/index.ts): WAV audio as base64. */
interface TtsApiResponse {
  audioBase64?: string;
  mimeType?: string;
  error?: string;
  message?: string;
}

interface ChunkAudio {
  audio: string;
  mimeType?: string;
  effect: OffscreenEffect;
}

interface ChunkState extends TextChunk {
  audio: ChunkAudio | null;
  token: number;
  controller: AbortController | null;
}

interface PendingSwitch {
  voice: VoiceEntry;
  lang: SupportedLanguage;
  audio: Map<number, ChunkAudio>;
  requests: Map<number, AbortController>;
  timer: ReturnType<typeof setTimeout>;
  applied: boolean;
  onSettled(outcome: SwitchOutcome): void;
}

interface Prefetch {
  controller: AbortController;
  promise: Promise<ChunkAudio>;
}

interface Session {
  id: number;
  chunks: ChunkState[];
  voice: VoiceEntry;
  lang: SupportedLanguage;
  events: SpeakEvents;
  rate: Speed;
  current: number;
  playing: number | null;
  queued: number | null;
  paused: boolean;
  lastTime: number;
  duration: number;
  prefetched: Set<string>;
  prefetches: Map<string, Prefetch>;
  switching: PendingSwitch | null;
}

let session: Session | null = null;
let nextSessionId = 1;
let nextToken = 1;
const cache = new Map<string, ChunkAudio>();

export const googleTtsProvider: VoiceProvider = {
  async hasVoiceFor() {
    return true;
  },

  speak(text, lang, voice, speed, events) {
    stopSession();
    const chunks = splitIntoChunks(text).map((chunk) => ({ ...chunk, audio: null, token: 0, controller: null }));
    session = {
      id: nextSessionId++,
      chunks,
      voice,
      lang,
      events,
      rate: speed,
      current: 0,
      playing: null,
      queued: null,
      paused: false,
      lastTime: 0,
      duration: 0,
      prefetched: new Set(),
      prefetches: new Map(),
      switching: null,
    };
    if (chunks.length === 0) return events.onEnd();
    request(session, 0);
    if (CHUNKED_PLAYBACK) {
      request(session, 1);
      request(session, 2);
    }
    void ensureOffscreenDocument();
  },

  setSpeed(speed) {
    if (!session) return false;
    session.rate = speed;
    if (session.playing !== null) {
      void send({ target: "offscreen", type: "setRate", id: audioId(session, session.playing), rate: speed });
    }
    return true;
  },

  switchVoice(voice, lang, onSettled) {
    const s = session;
    if (!s || !CHUNKED_PLAYBACK) return false;
    settleSwitch(s, "cancelled");
    for (const chunk of s.chunks) if (chunk.controller) resetChunk(chunk);
    const keep = s.chunks[s.current] ? cacheKey(voice, lang, s.chunks[s.current].text) : "";
    for (const [key, prefetch] of s.prefetches) {
      if (key !== keep) {
        prefetch.controller.abort();
        s.prefetches.delete(key);
      }
    }
    const pending: PendingSwitch = {
      voice,
      lang,
      audio: new Map(),
      requests: new Map(),
      timer: setTimeout(() => onSwitchTimeout(s, pending), SWITCH_TIMEOUT_MS),
      applied: false,
      onSettled,
    };
    s.switching = pending;
    requestSwitchAudio(s);
    return true;
  },

  prefetch(voice, lang) {
    const s = session;
    if (!s || !CHUNKED_PLAYBACK || s.switching) return;
    const index = s.current;
    const chunk = s.chunks[index];
    const marker = `${voice.key}|${lang}|${index}`;
    const key = chunk ? cacheKey(voice, lang, chunk.text) : "";
    if (!chunk || s.prefetched.has(marker) || cache.has(key) || s.prefetches.has(key)) return;
    if (inFlight(s) >= MAX_IN_FLIGHT) return;
    s.prefetched.add(marker);
    const controller = new AbortController();
    const promise = synthesize(chunk.text, voice, lang, controller.signal);
    s.prefetches.set(key, { controller, promise });
    promise.then(
      () => s.prefetches.delete(key),
      () => s.prefetches.delete(key),
    );
  },

  pause() {
    const s = session;
    if (!s) return;
    s.paused = true;
    if (s.playing === null) return;
    void send({ target: "offscreen", type: "pause", id: audioId(s, s.playing) }).then((reply) => {
      if (reply?.currentTime !== undefined) s.lastTime = reply.currentTime;
    });
  },

  async resume() {
    const s = session;
    if (!s) return false;
    s.paused = false;
    await ensureOffscreenDocument();
    if (applySwitchIfReady(s)) return true;
    if (s.playing === null) {
      playCurrentIfReady(s);
      return true;
    }
    const reply = await send({ target: "offscreen", type: "resume", id: audioId(s, s.playing) });
    if (!reply?.ok) {
      const chunk = s.chunks[s.playing];
      if (chunk.audio) {
        await send(playCommand(s, s.playing, chunk.audio, s.lastTime));
        s.queued = null;
        enqueueNextIfReady(s);
      }
    }
    return true;
  },

  stop() {
    stopSession();
  },

  async stopLeftover() {
    if (session) return;
    if (!(await platform.offscreen.hasDocument(OFFSCREEN_PATH))) return;
    await send({ target: "offscreen", type: "stop" });
    await closeOffscreenDocument();
  },
};

function request(s: Session, index: number): void {
  const chunk = s.chunks[index];
  if (!chunk || chunk.audio || chunk.controller) return;
  const token = nextToken++;
  chunk.token = token;
  const controller = new AbortController();
  chunk.controller = controller;
  const { voice, lang } = s;
  synthesize(chunk.text, voice, lang, controller.signal).then(
    (audio) => {
      if (session !== s || chunk.token !== token) return;
      chunk.controller = null;
      chunk.audio = audio;
      onChunkReady(s, index);
    },
    (error: Error) => {
      if (controller.signal.aborted || session !== s || chunk.token !== token) return;
      chunk.controller = null;
      s.events.onError(error.message);
    },
  );
}

function onChunkReady(s: Session, index: number): void {
  if (index === s.current) playCurrentIfReady(s);
  else if (index === s.current + 1) enqueueNextIfReady(s);
}

function playCurrentIfReady(s: Session): void {
  const chunk = s.chunks[s.current];
  if (s.paused || s.playing !== null || !chunk?.audio) return;
  s.playing = s.current;
  s.lastTime = 0;
  void (async () => {
    await ensureOffscreenDocument();
    if (session !== s || s.playing !== s.current) return;
    if (s.paused) {
      s.playing = null;
      return;
    }
    await send(playCommand(s, s.current, chunk.audio!, 0));
  })();
}

function enqueueNextIfReady(s: Session): void {
  const next = s.current + 1;
  const chunk = s.chunks[next];
  if (s.playing !== s.current || s.queued === next || !chunk?.audio) return;
  s.queued = next;
  void send({
    target: "offscreen",
    type: "enqueue",
    id: audioId(s, next),
    audio: chunk.audio.audio,
    mimeType: chunk.audio.mimeType,
    effect: chunk.audio.effect,
  });
}

platform.runtime.onMessage((raw: unknown, sender) => {
  if (!isFromOffscreen(sender)) return;
  const message = parseOffscreenEvent(raw);
  if (!message) return;
  const s = session;
  if (!s) return;
  const index = indexOf(s, message.id);
  if (index === null) return;
  switch (message.event) {
    case "playing":
      if (s.paused) {
        s.current = index;
        s.playing = index;
        if (s.queued === index) s.queued = null;
        void send({ target: "offscreen", type: "pause", id: audioId(s, index) });
        return;
      }
      s.current = index;
      s.playing = index;
      if (s.queued === index) s.queued = null;
      s.events.onStart();
      if (s.switching?.applied) settleSwitch(s, "switched");
      if (s.switching) {
        requestSwitchAudio(s);
        if (applySwitchIfReady(s)) return;
      } else {
        requestAhead(s, index);
      }
      enqueueNextIfReady(s);
      return;
    case "time": {
      if (index !== s.playing) return;
      s.lastTime = message.currentTime;
      s.duration = message.duration;
      const chunk = s.chunks[index];
      return s.events.onProgress(chunk.start + charIndexAt(chunk, message.currentTime, message.duration));
    }
    case "ended": {
      if (index !== s.playing) return;
      if (index === s.chunks.length - 1) {
        settleSwitch(s, "cancelled");
        session = null;
        void closeOffscreenDocument();
        return s.events.onEnd();
      }
      s.current = index + 1;
      s.lastTime = 0;
      if (s.queued === index + 1) return;
      s.playing = null;
      if (s.switching) {
        requestSwitchAudio(s);
        if (applySwitchIfReady(s)) return;
      }
      if (s.chunks[s.current].audio) playCurrentIfReady(s);
      else s.events.onWaiting();
      return;
    }
    case "error":
      return s.events.onError(message.message);
  }
});

function requestSwitchAudio(s: Session): void {
  const pending = s.switching;
  if (!pending || pending.applied) return;
  for (const [index, controller] of pending.requests) {
    if (index < s.current) {
      controller.abort();
      pending.requests.delete(index);
    }
  }
  for (const index of pending.audio.keys()) if (index < s.current) pending.audio.delete(index);
  if (pending.requests.size > 0) return;
  const index = [s.current, s.current + 1].find((i) => s.chunks[i] && !pending.audio.has(i));
  if (index === undefined) return;

  const text = s.chunks[index].text;
  const prefetch = s.prefetches.get(cacheKey(pending.voice, pending.lang, text));
  const controller = prefetch?.controller ?? new AbortController();
  pending.requests.set(index, controller);
  (prefetch?.promise ?? synthesize(text, pending.voice, pending.lang, controller.signal)).then(
    (audio) => {
      if (session !== s || s.switching !== pending) return;
      pending.requests.delete(index);
      pending.audio.set(index, audio);
      if (!applySwitchIfReady(s)) requestSwitchAudio(s);
    },
    (error: Error) => {
      if (controller.signal.aborted || session !== s || s.switching !== pending) return;
      console.warn(`Voize: switching to ${pending.voice.label} failed (${error.message})`);
      failSwitch(s);
    },
  );
}

function applySwitchIfReady(s: Session): boolean {
  const pending = s.switching;
  const audio = pending?.audio.get(s.current);
  if (!pending || pending.applied || s.paused || !audio) return false;
  clearTimeout(pending.timer);
  pending.applied = true;
  s.voice = pending.voice;
  s.lang = pending.lang;
  for (const chunk of s.chunks) resetChunk(chunk);
  for (const [index, ready] of pending.audio) s.chunks[index].audio = ready;
  s.id = nextSessionId++;
  s.playing = s.current;
  s.queued = null;
  s.lastTime = 0;
  s.prefetched.clear();
  void (async () => {
    await ensureOffscreenDocument();
    if (session !== s || s.playing !== s.current) return;
    await send(playCommand(s, s.current, audio, 0, true));
  })();
  return true;
}

function onSwitchTimeout(s: Session, pending: PendingSwitch): void {
  if (session !== s || s.switching !== pending || pending.applied) return;
  if (s.paused && pending.audio.has(s.current)) return;
  console.warn(`Voize: switching to ${pending.voice.label} timed out after ${SWITCH_TIMEOUT_MS} ms`);
  failSwitch(s);
}

function failSwitch(s: Session): void {
  settleSwitch(s, "failed");
  if (s.playing === s.current) {
    requestAhead(s, s.current);
    enqueueNextIfReady(s);
  } else {
    request(s, s.current);
    request(s, s.current + 1);
    playCurrentIfReady(s);
  }
}

function settleSwitch(s: Session, outcome: SwitchOutcome): void {
  const pending = s.switching;
  if (!pending) return;
  s.switching = null;
  clearTimeout(pending.timer);
  for (const controller of pending.requests.values()) controller.abort();
  pending.onSettled(outcome);
}

async function synthesize(
  text: string,
  voice: VoiceEntry,
  lang: SupportedLanguage,
  signal: AbortSignal,
): Promise<ChunkAudio> {
  const key = cacheKey(voice, lang, text);
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }

  let response: Response;
  try {
    response = await fetch(`${BACKEND_URL}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        voiceKey: voice.key,
        voiceName: voice.geminiVoiceName,
        stylePrompt: voice.stylePrompt,
        language: getLanguageInfo(lang).ttsLang,
        languageCode: lang,
      }),
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(`TTS server could not be reached (${(error as Error).message})`);
  }

  const json = (await response.json().catch(() => ({}))) as TtsApiResponse;
  if (!response.ok) {
    throw new Error(json.message ?? json.error ?? `TTS ${response.status}`);
  }
  const base64 = json.audioBase64;
  if (!base64) throw new Error("TTS returned no audio");

  const audio: ChunkAudio = { audio: base64, mimeType: json.mimeType, effect: voice.effect ?? null };
  cache.set(key, audio);
  while (cache.size > CHUNK_CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return audio;
}

function cacheKey(voice: VoiceEntry, lang: SupportedLanguage, text: string): string {
  return `${voice.key}|${voice.geminiVoiceName ?? ""}|${lang}|${text}`;
}

function charIndexAt(chunk: ChunkState, time: number, duration: number): number {
  return duration > 0 ? Math.min(chunk.text.length, Math.floor((time / duration) * chunk.text.length)) : 0;
}

function playCommand(
  s: Session,
  index: number,
  audio: ChunkAudio,
  startAt: number,
  fade = false,
): OffscreenCommand {
  return {
    target: "offscreen",
    type: "play",
    id: audioId(s, index),
    audio: audio.audio,
    mimeType: audio.mimeType,
    startAt,
    rate: s.rate,
    effect: audio.effect,
    fade,
  };
}

function audioId(s: Session, index: number): number {
  return s.id * 10_000 + index;
}

function indexOf(s: Session, id: number): number | null {
  const index = id - s.id * 10_000;
  return index >= 0 && index < s.chunks.length ? index : null;
}

function requestAhead(s: Session, index: number): void {
  for (let next = index + 1; next <= index + CHUNKS_AHEAD; next++) request(s, next);
}

function inFlight(s: Session): number {
  return s.chunks.filter((chunk) => chunk.controller !== null).length;
}

function resetChunk(chunk: ChunkState): void {
  chunk.controller?.abort();
  chunk.controller = null;
  chunk.audio = null;
  chunk.token = 0;
}

function stopSession(): void {
  const s = session;
  session = null;
  if (!s) return;
  settleSwitch(s, "cancelled");
  for (const chunk of s.chunks) chunk.controller?.abort();
  for (const prefetch of s.prefetches.values()) prefetch.controller.abort();
  void send({ target: "offscreen", type: "stop" }).then(() => closeOffscreenDocument());
}

async function send(command: OffscreenCommand): Promise<OffscreenReply | undefined> {
  return platform.runtime.sendMessage<OffscreenReply>(command);
}

async function ensureOffscreenDocument(): Promise<void> {
  await platform.offscreen.ensureDocument(OFFSCREEN_PATH, "Plays the Gemini TTS voice reading the page");
}

async function closeOffscreenDocument(): Promise<void> {
  await platform.offscreen.closeDocument();
}
