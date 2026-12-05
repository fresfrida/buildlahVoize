import { getLanguageInfo, type SupportedLanguage } from "../config/languages";
import type { VoiceProviderName } from "../config/voices";
import { platform } from "../platform";
import type { PlayerState } from "../shared/types";
import { BADGE_COLORS, BADGE_TEXT, ERROR_REASONS, PROVIDER_LABELS, TOOLTIPS } from "../ui/tokens";

export type IconState =
  | { kind: "idle" }
  | { kind: "working" }
  | { kind: "translating"; language: SupportedLanguage }
  | { kind: "speaking"; language: SupportedLanguage; provider: VoiceProviderName; summary?: boolean }
  | { kind: "unknownLanguage" }
  | { kind: "noFreeVoice" }
  | { kind: "error"; reason: string }
  | { kind: "off" };

interface IconLook {
  text: string;
  color?: string;
  title: string;
}

function lookFor(state: IconState): IconLook {
  switch (state.kind) {
    case "idle":
      return { text: "", title: TOOLTIPS.idle };
    case "working":
      return { text: BADGE_TEXT.working, color: BADGE_COLORS.working, title: TOOLTIPS.working };
    case "translating":
      return {
        text: BADGE_TEXT.working,
        color: BADGE_COLORS.working,
        title: TOOLTIPS.translating(getLanguageInfo(state.language).englishName),
      };
    case "speaking": {
      const lang = getLanguageInfo(state.language);
      const providerLabel = PROVIDER_LABELS[state.provider];
      return {
        text: lang.badge,
        color: BADGE_COLORS.speaking,
        title: state.summary
          ? TOOLTIPS.summarySpeaking(providerLabel)
          : TOOLTIPS.speaking(lang.nativeName, lang.englishName, providerLabel),
      };
    }
    case "unknownLanguage":
      return { text: BADGE_TEXT.unknownLanguage, color: BADGE_COLORS.unknownLanguage, title: TOOLTIPS.unknownLanguage };
    case "noFreeVoice":
      return { text: BADGE_TEXT.unknownLanguage, color: BADGE_COLORS.unknownLanguage, title: TOOLTIPS.noFreeVoice };
    case "error":
      return { text: BADGE_TEXT.error, color: BADGE_COLORS.error, title: TOOLTIPS.error(state.reason) };
    case "off":
      return { text: BADGE_TEXT.off, color: BADGE_COLORS.off, title: TOOLTIPS.off };
  }
}

/** Sets badge text, colour and tooltip. tabId null means the global (all-tabs) look. */
export async function setIconState(tabId: number | null, state: IconState): Promise<void> {
  const look = lookFor(state);
  const target = tabId === null ? {} : { tabId };
  await platform.action.setBadgeText({ ...target, text: look.text });
  if (look.color) await platform.action.setBadgeBackgroundColor({ ...target, color: look.color });
  await platform.action.setTitle({ ...target, title: look.title });
}

/** The look every tab falls back to: OFF while the master switch is off, else idle. */
export function globalLook(masterEnabled: boolean): IconState {
  return masterEnabled ? { kind: "idle" } : { kind: "off" };
}

/**
 * Sets the global look and the same look on every open tab, so an earlier per-tab badge
 * (for example "中文" or "!") never hides OFF. Tab ids need no "tabs" permission.
 */
export async function setLookEverywhere(masterEnabled: boolean): Promise<void> {
  const look = globalLook(masterEnabled);
  await setIconState(null, look);
  const tabs = await platform.tabs.query({});
  await Promise.all(tabs.map((tab) => (tab.id === undefined ? undefined : setIconState(tab.id, look))));
}

/** The badge for the player's tab, driven by PlayerState and the chosen voice's provider. */
export function iconStateFor(state: PlayerState, masterEnabled: boolean, provider: VoiceProviderName): IconState {
  if (!masterEnabled) return { kind: "off" };
  switch (state.status) {
    case "working":
      return { kind: "working" };
    case "translating":
      return state.targetLanguage !== "original"
        ? { kind: "translating", language: state.targetLanguage }
        : { kind: "working" };
    case "playing":
    case "paused":
      return state.language
        ? { kind: "speaking", language: state.language, provider, summary: state.mode === "summary" }
        : { kind: "working" };
    case "error":
      if (state.error?.kind === "unknownLanguage") return { kind: "unknownLanguage" };
      if (state.error?.kind === "noFreeVoice") return { kind: "noFreeVoice" };
      return { kind: "error", reason: ERROR_REASONS[state.error?.kind ?? "speechFailed"] };
    case "idle":
    case "ended":
    case "off":
      return globalLook(masterEnabled);
  }
}
