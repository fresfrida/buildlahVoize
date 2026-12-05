// The one place that decides which messages are trusted: who may send them, and which values are
// allowed. Anything else is dropped (null or false), never thrown. TypeScript types are not checked
// at runtime, so every message from another part of the extension comes through here first.
import { SPEEDS, type Speed } from "../config/constants";
import { isValidLanguageCode } from "../config/languages";
import { isKnownVoiceKey } from "../config/voices";
import { platform, type PlatformMessageSender } from "../platform";
import { OFFSCREEN_PATH, type OffscreenEvent } from "./offscreen-messages";
import { POPUP_PATH, type PlayerCommand } from "./types";

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null;
const isTabId = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isLanguage = (value: unknown): value is string => isValidLanguageCode(value);
const isVoiceKey = (value: unknown): value is string => typeof value === "string" && isKnownVoiceKey(value);
const isSpeed = (value: unknown): value is Speed => (SPEEDS as readonly unknown[]).includes(value);

/** A player command from the popup, rebuilt from known fields only; null if anything is off. */
export function parsePlayerCommand(raw: unknown): PlayerCommand | null {
  if (!isObject(raw) || !isTabId(raw.tabId)) return null;
  const tabId = raw.tabId;
  switch (raw.type) {
    case "getState":
    case "play":
    case "pause":
    case "stop":
      return { type: raw.type, tabId };
    case "setLanguage":
      return raw.language === "auto" || isLanguage(raw.language) ? { type: "setLanguage", tabId, language: raw.language } : null;
    case "setTargetLanguage":
      return raw.targetLanguage === "original" || isLanguage(raw.targetLanguage)
        ? { type: "setTargetLanguage", tabId, targetLanguage: raw.targetLanguage }
        : null;
    case "translateResult":
      return Number.isInteger(raw.requestId)
        ? {
            type: "translateResult",
            tabId,
            requestId: raw.requestId as number,
            translatedText: typeof raw.translatedText === "string" ? raw.translatedText : undefined,
            translationEngine:
              raw.translationEngine === "on-device" || raw.translationEngine === "gemini"
                ? raw.translationEngine
                : undefined,
            failed: typeof raw.failed === "boolean" ? raw.failed : undefined,
          }
        : null;
    case "setMaster":
      return typeof raw.enabled === "boolean" ? { type: "setMaster", tabId, enabled: raw.enabled } : null;
    case "setVoice":
    case "prefetchVoice":
      return isVoiceKey(raw.voiceKey) ? { type: raw.type, tabId, voiceKey: raw.voiceKey } : null;
    case "setSpeed":
      return isSpeed(raw.speed) ? { type: "setSpeed", tabId, speed: raw.speed } : null;
    default:
      return null;
  }
}

/** An audio event from the offscreen document, rebuilt from known fields only; null if anything is off. */
export function parseOffscreenEvent(raw: unknown): OffscreenEvent | null {
  if (!isObject(raw) || raw.target !== "service-worker" || raw.source !== "offscreen" || !Number.isInteger(raw.id)) return null;
  const base = { target: "service-worker", source: "offscreen", id: raw.id as number } as const;
  switch (raw.event) {
    case "playing":
    case "ended":
      return { ...base, event: raw.event };
    case "time":
      return Number.isFinite(raw.currentTime) && Number.isFinite(raw.duration)
        ? { ...base, event: "time", currentTime: raw.currentTime as number, duration: raw.duration as number }
        : null;
    case "error":
      return typeof raw.message === "string" ? { ...base, event: "error", message: raw.message } : null;
    default:
      return null;
  }
}

/** The extension's own popup: this extension, the popup page, and not a tab (a tab could be any page that opened it). */
export function isFromPopup(sender: PlatformMessageSender | undefined): boolean {
  return isOwnPage(sender, POPUP_PATH) && sender?.tab === undefined;
}

/** The extension's own offscreen audio document. */
export function isFromOffscreen(sender: PlatformMessageSender | undefined): boolean {
  return isOwnPage(sender, OFFSCREEN_PATH) && sender?.tab === undefined;
}

/** This extension, and not from a tab (in practice the service worker). */
export function isFromExtension(sender: PlatformMessageSender | undefined): boolean {
  return Boolean(sender?.id) && sender!.id === platform.runtime.id() && sender!.tab === undefined;
}

/** Same extension and exactly this page (a query or hash is allowed, another path is not). */
function isOwnPage(sender: PlatformMessageSender | undefined, path: string): boolean {
  if (!sender?.id || sender.id !== platform.runtime.id() || !sender.url) return false;
  return sender.url.split(/[?#]/)[0] === platform.runtime.getURL(path);
}
