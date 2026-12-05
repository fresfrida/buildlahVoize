// Offscreen document (reason AUDIO_PLAYBACK): plays the MP3 the service worker sends.
// It only has chrome.runtime, so everything arrives by message; it never reads storage.
import { SWITCH_FADE_MS } from "../config/constants";
import { platform } from "../platform";
import type { OffscreenCommand, OffscreenEffect, OffscreenEvent, OffscreenEventBody, OffscreenReply } from "../shared/offscreen-messages";
import { isFromExtension } from "../shared/validate";
import { connectRobotEffect } from "./robot-effect";

const audio = new Audio();
// Speed changes keep the voice's pitch.
audio.preservesPitch = true;
let currentId = -1;
let objectUrl: string | null = null;

function report(event: OffscreenEventBody): void {
  const message = { target: "service-worker", source: "offscreen", id: currentId, ...event } as OffscreenEvent;
  void platform.runtime.sendMessage(message);
}

audio.addEventListener("playing", () => report({ event: "playing" }));
audio.addEventListener("timeupdate", () =>
  report({ event: "time", currentTime: audio.currentTime, duration: Number.isFinite(audio.duration) ? audio.duration : 0 }),
);
audio.addEventListener("ended", () => {
  report({ event: "ended" });
  playNextQueued();
});
audio.addEventListener("error", () => report({ event: "error", message: audio.error?.message || "audio could not play" }));

/**
 * Web Audio routing: element → [effect] → master gain → speakers. The master gain fades a voice
 * switch; effects (Robot) sit before it. A media element can be attached to Web Audio only once,
 * so the graph is created on the first play and kept. If Web Audio fails, playback stays dry and
 * switches cut without a fade.
 */
let graph: { ctx: AudioContext; source: MediaElementAudioSourceNode; master: GainNode } | null = null;
let graphFailed = false;
let disconnectEffect: (() => void) | null = null;

function ensureGraph(): boolean {
  if (graph) return true;
  if (graphFailed) return false;
  try {
    const ctx = new AudioContext();
    const master = ctx.createGain();
    master.connect(ctx.destination);
    // Last, because once attached the element only sounds through the graph.
    const source = ctx.createMediaElementSource(audio);
    source.connect(master);
    graph = { ctx, source, master };
    return true;
  } catch (error) {
    graphFailed = true;
    console.error("Voice: Web Audio unavailable, playing dry without effects or fades", error);
    return false;
  }
}

function applyEffect(effect: OffscreenEffect): void {
  if (!ensureGraph() || !graph) return;
  try {
    void graph.ctx.resume();
    disconnectEffect?.();
    disconnectEffect = null;
    graph.source.disconnect();
    if (effect === "robot") {
      disconnectEffect = connectRobotEffect(graph.ctx, graph.source, graph.master);
    } else {
      graph.source.connect(graph.master);
    }
  } catch (error) {
    console.error("Voice: effect failed, playing dry", error);
    try {
      graph.source.disconnect();
      graph.source.connect(graph.master);
    } catch {
      // Nothing more to do; the error is logged.
    }
  }
}

/** Ramps the master gain to `value` over `ms` (no-op without Web Audio). */
function fadeTo(value: number, ms: number): void {
  if (!graph) return;
  const gain = graph.master.gain;
  const now = graph.ctx.currentTime;
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(gain.value, now);
  gain.linearRampToValueAtTime(value, now + ms / 1000);
}

/** The next chunk, played the moment the current one ends (no message round trip). */
let queued: { id: number; audio: string; mimeType?: string; effect: OffscreenEffect } | null = null;
let currentRate = 1;

/**
 * A switch's new audio waiting for the old voice to fade out. Its id is not current yet, so the
 * old audio's last events keep the old id (the service worker ignores them).
 */
let fadingIn: { id: number; timer: ReturnType<typeof setTimeout> } | null = null;
let startListenerAbort: AbortController | null = null;

function cancelFadeIn(): void {
  if (fadingIn) clearTimeout(fadingIn.timer);
  fadingIn = null;
}

function start(
  id: number,
  base64: string,
  mimeType: string | undefined,
  effect: OffscreenEffect,
  startAt: number,
  fadeIn = false,
): boolean {
  startListenerAbort?.abort();
  startListenerAbort = new AbortController();
  const { signal } = startListenerAbort;

  currentId = id;
  if (!load(base64, mimeType)) return false;
  setRate(currentRate); // after load: a new src resets playbackRate to defaultPlaybackRate
  applyEffect(effect);
  if (fadeIn) {
    fadeTo(0, 0);
    audio.addEventListener("playing", () => fadeTo(1, SWITCH_FADE_MS), { once: true, signal });
  } else {
    fadeTo(1, 0);
  }
  if (startAt > 0) {
    audio.addEventListener("loadedmetadata", () => { audio.currentTime = startAt; }, { once: true, signal });
  }
  audio.play().catch((error: Error) => report({ event: "error", message: error.message }));
  return true;
}

function playNextQueued(): void {
  const next = queued;
  queued = null;
  if (next) start(next.id, next.audio, next.mimeType, next.effect, 0);
  else currentId = -1; // idle until the service worker sends the next chunk
}

function setRate(rate: number): void {
  currentRate = rate;
  audio.defaultPlaybackRate = rate;
  audio.playbackRate = rate;
}

function sniffMimeType(base64: string, explicit?: string): string {
  if (explicit) return explicit;
  // "RIFF" in base64 starts with "UklGR" (WAV)
  if (base64.startsWith("UklGR")) return "audio/wav";
  return "audio/mpeg";
}

function load(base64: string, mimeType?: string): boolean {
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  try {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    objectUrl = URL.createObjectURL(new Blob([bytes], { type: sniffMimeType(base64, mimeType) }));
    audio.src = objectUrl;
    return true;
  } catch (error) {
    currentId = -1;
    report({ event: "error", message: error instanceof Error ? error.message : "invalid audio data" });
    return false;
  }
}

function unload(): void {
  startListenerAbort?.abort();
  startListenerAbort = null;
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = null;
  currentId = -1;
}

platform.runtime.onMessage((raw, sender, sendResponse: (reply: OffscreenReply) => void) => {
  const message = raw as OffscreenCommand;
  // Commands come only from this extension's service worker, never from a page.
  if (message?.target !== "offscreen" || !isFromExtension(sender)) return;
  switch (message.type) {
    case "play": {
      queued = null;
      cancelFadeIn();
      currentRate = message.rate;
      const { id, audio: base64, mimeType, effect, startAt } = message;
      let ok = true;
      if (message.fade && graph && !audio.paused) {
        // Voice switch: fade the old voice out on the same element, then fade the new one in.
        fadeTo(0, SWITCH_FADE_MS);
        fadingIn = { id, timer: setTimeout(() => { fadingIn = null; start(id, base64, mimeType, effect, startAt, true); }, SWITCH_FADE_MS) };
      } else {
        ok = start(id, base64, mimeType, effect, startAt, message.fade);
      }
      sendResponse({ ok });
      return;
    }
    case "enqueue": {
      let ok = true;
      if (currentId === -1) ok = start(message.id, message.audio, message.mimeType, message.effect, 0); // idle: play now
      else queued = { id: message.id, audio: message.audio, mimeType: message.mimeType, effect: message.effect };
      sendResponse({ ok });
      return;
    }
    case "clearQueue":
      queued = null;
      sendResponse({ ok: true });
      return;
    case "setRate":
      if (message.id === currentId) setRate(message.rate);
      sendResponse({ ok: message.id === currentId });
      return;
    case "pause":
      if (fadingIn) {
        // Paused during the switch fade: the new audio never started; Play loads it again.
        cancelFadeIn();
        audio.pause();
        sendResponse({ ok: true, currentTime: 0 });
        return;
      }
      if (currentId !== -1) audio.pause();
      sendResponse({ ok: currentId !== -1, currentTime: audio.currentTime });
      return;
    case "resume":
      if (message.id !== currentId || !objectUrl) {
        sendResponse({ ok: false });
        return;
      }
      audio.play().catch((error: Error) => report({ event: "error", message: error.message }));
      sendResponse({ ok: true });
      return;
    case "stop":
      queued = null;
      cancelFadeIn();
      unload();
      sendResponse({ ok: true });
      return;
  }
});
