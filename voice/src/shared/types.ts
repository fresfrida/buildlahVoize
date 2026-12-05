import type { SupportedLanguage } from "../config/languages";
import { DEFAULT_SPEED, type Speed } from "../config/constants";
import { DEFAULT_VOICE_KEY } from "../config/voices";

export type TargetLanguage = SupportedLanguage | "original";
export type TranslationEngine = "on-device" | "gemini";
export type ReadingMode = "full" | "summary";

export interface StoredSettings {
  masterEnabled: boolean;
  languageBySite: Record<string, SupportedLanguage>;
  /** Target listening language ("original" reads in the detected page language). */
  targetLanguage: TargetLanguage;
  /** Key of the chosen voice in src/config/voices.ts (applies to every language). */
  voiceId: string;
  /** Playback speed for every voice and page. */
  speed: Speed;
}

export const DEFAULT_SETTINGS: StoredSettings = {
  masterEnabled: true,
  languageBySite: {},
  targetLanguage: "original",
  voiceId: DEFAULT_VOICE_KEY,
  speed: DEFAULT_SPEED,
};

export type BlockReason = "google-docs" | "drive-pdf" | "empty";

export type ExtractionMethod =
  | "visible"
  | "readability"
  | "selection"
  | "telegram"
  | "whatsapp"
  | "email"
  | "google-docs"
  | "pdf";

/** What extraction returns from the tab. `text` stops at the MAX_READ_CHARS safety ceiling (ending at a sentence). */
export interface ExtractedPage {
  text: string;
  title: string;
  htmlLang: string;
  url: string;
  method: ExtractionMethod;
  /** True when verbatim DOM extraction is blocked or empty (triggers Gemini auto-summary). */
  blocked?: boolean;
  blockReason?: BlockReason;
  /** Short page snippet/metadata to ground the auto-summary when blocked. */
  snippet?: string;
}

export interface DetectedLanguage {
  code: SupportedLanguage | "unsupported";
  /** False when the text gave only a weak signal; the best guess is still read (DECISIONS 9). */
  sure: boolean;
}

export type PlayerStatus = "idle" | "working" | "translating" | "playing" | "paused" | "ended" | "error" | "off";

export type PlayerErrorKind = "cannotRead" | "noText" | "unknownLanguage" | "noFreeVoice" | "speechFailed";

export interface PlayerError {
  kind: PlayerErrorKind;
  /** Extra detail from Chrome or backend. */
  detail?: string;
}

/** The one player state. Owned by the service worker; the popup and badge only render it. */
export interface PlayerState {
  tabId: number | null;
  status: PlayerStatus;
  title: string;
  hostname: string;
  /** The language being spoken (the translation's language when translating). */
  language: SupportedLanguage | null;
  /** The page's own language (detected or chosen for the site); stays put when translating. */
  sourceLanguage?: SupportedLanguage | null;
  languageChosenBy: "detected" | "site";
  targetLanguage: TargetLanguage;
  translationEngine?: TranslationEngine;
  mode: ReadingMode;
  summaryReason?: string;
  workingPhase?: "extracting" | "summarizing";
  /** 0..1, or null while unknown (working/translating, or a voice without word events). */
  progress: number | null;
  /** The chosen voice's key (src/config/voices.ts); filled in from settings for the popup. */
  voiceKey: string;
  /** The chosen speed; filled in from settings for the popup. */
  speed: Speed;
  /** A voice the user just picked that is not heard yet: the old voice keeps reading until it is ready. */
  pendingVoice?: string;
  /** Calm muted notice when a saved voice was retired/deprecated on catalog refresh. */
  retiredVoiceNotice?: string;
  /** A recoverable problem shown in the status line while reading goes on (the switch timed out or failed). */
  notice?: "switchFailed";
  error?: PlayerError;
}

/** Popup → service worker, over the player port. Every command names the popup's tab. */
export type PlayerCommand =
  | { type: "getState"; tabId: number }
  | { type: "play"; tabId: number }
  | { type: "pause"; tabId: number }
  | { type: "stop"; tabId: number }
  | { type: "setLanguage"; tabId: number; language: SupportedLanguage | "auto" }
  | { type: "setTargetLanguage"; tabId: number; targetLanguage: TargetLanguage }
  | { type: "setMaster"; tabId: number; enabled: boolean }
  | { type: "setVoice"; tabId: number; voiceKey: string }
  | { type: "setSpeed"; tabId: number; speed: Speed }
  | {
      type: "translateResult";
      tabId: number;
      requestId: number;
      translatedText?: string;
      translationEngine?: TranslationEngine;
      failed?: boolean;
    };

/** Service worker → popup. */
export type PlayerUpdate =
  | { type: "state"; state: PlayerState }
  | {
      type: "translateRequest";
      requestId: number;
      tabId: number;
      text: string;
      sourceLanguage: SupportedLanguage;
      targetLanguage: SupportedLanguage;
    };

export const PLAYER_PORT_NAME = "voize-player";
/** The popup player page, as in the manifest's `default_popup`. */
export const POPUP_PATH = "popup/popup.html";
