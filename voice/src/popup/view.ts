// Renders the popup from PlayerState. No Chrome calls and no decisions about playback:
// every button only reports what the user pressed.
import { SPEEDS, type Speed } from "../config/constants";
import { LANGUAGES, getLanguageInfo, type SupportedLanguage } from "../config/languages";
import { getActiveVoices, voiceByKey, type VoiceEntry } from "../config/voices";
import type { PlayerState, TargetLanguage } from "../shared/types";
import { ERROR_REASONS, PLAYER_TEXT, PROVIDER_LABELS } from "../ui/tokens";
import { createIconButton } from "./components/icon-button";
import { ICONS } from "./components/icons";
import { createLanguageSelect, type SelectOption } from "./components/language-select";
import { createSpeedControl } from "./components/speed-control";
import { createStatusLine } from "./components/status-line";
import { createSummaryNotice } from "./components/summary-notice";
import { createSwitch } from "./components/switch";
import { createTranslateSelect } from "./components/translate-select";
import { createVoicePicker } from "./components/voice-picker";

export interface ViewHandlers {
  play(): void;
  pause(): void;
  stop(): void;
  setLanguage(value: SupportedLanguage | "auto"): void;
  setTargetLanguage(value: TargetLanguage): void;
  setMaster(enabled: boolean): void;
  setVoice(key: string): void;
  setSpeed(speed: Speed): void;
}

export interface View {
  render(state: PlayerState, catalog?: readonly VoiceEntry[]): void;
}

const AUTO = "auto";

export function createView(root: HTMLElement, handlers: ViewHandlers): View {
  let current: PlayerState | null = null;
  /** The inputs the language, translate and voice controls were last set from. */
  let controlsKey = "";

  const header = el("header", "player__header");
  const brand = el("div", "brand");
  const mark = el("span", "brand__mark");
  mark.innerHTML = ICONS.mark;
  const name = el("span", "brand__name");
  name.textContent = PLAYER_TEXT.appName;
  brand.append(mark, name);
  const master = createSwitch(PLAYER_TEXT.switchLabel, (checked) => handlers.setMaster(checked));
  header.append(brand, master.el);

  const page = el("section", "page");
  const title = el("h1", "page__title");
  const host = el("p", "page__host");
  page.append(title, host);

  const summaryNotice = createSummaryNotice();

  const status = createStatusLine(PLAYER_TEXT.progressLabel);

  const controls = el("div", "controls");
  const stop = createIconButton("secondary", () => handlers.stop());
  const primary = createIconButton("primary", () => {
    if (current?.status === "playing") handlers.pause();
    else handlers.play();
  });
  controls.append(stop.el, primary.el);

  const speed = createSpeedControl(
    PLAYER_TEXT.speedLabel,
    SPEEDS.map((value) => ({ value, label: `${value}${PLAYER_TEXT.speedSuffix}` })),
    (value) => handlers.setSpeed(value as Speed),
  );

  const language = createLanguageSelect(PLAYER_TEXT.languageLabel, (value) =>
    handlers.setLanguage(value as SupportedLanguage | "auto"),
  );

  const translate = createTranslateSelect(PLAYER_TEXT.translateLabel, (value) =>
    handlers.setTargetLanguage(value),
  );

  const voices = createVoicePicker(PLAYER_TEXT.voiceLabel, (key) => handlers.setVoice(key));

  const provider = el("p", "provider");

  root.replaceChildren(
    header,
    page,
    summaryNotice.el,
    status.el,
    controls,
    speed.el,
    language.el,
    translate.el,
    voices.el,
    provider,
  );

  return {
    render(state, catalog) {
      current = state;
      const activeCatalog = catalog ?? getActiveVoices();
      const off = state.status === "off";
      const working = state.status === "working" || state.status === "translating";
      const playing = state.status === "playing";
      const switching = playing && state.pendingVoice ? state.pendingVoice : null;

      master.set(!off, off ? PLAYER_TEXT.switchOff : PLAYER_TEXT.switchOn);

      title.textContent = state.title || PLAYER_TEXT.untitledPage;
      title.lang = pageLanguage(state) ?? "";
      host.textContent = state.hostname;
      host.hidden = !state.hostname;

      const showSummaryBanner = state.mode === "summary" && state.status !== "off" && state.status !== "idle";
      summaryNotice.set(showSummaryBanner);

      status.set(progressOf(state), statusText(state), toneOf(state));

      primary.set(playing ? "pause" : "play", playing ? PLAYER_TEXT.pause : PLAYER_TEXT.play, off || working);
      const stoppable = working || playing || state.status === "paused";
      stop.set("stop", PLAYER_TEXT.stop, off || !stoppable);

      // Progress ticks arrive several times a second while reading; they must not touch these
      // controls, or a tap or an open dropdown in progress would be lost.
      const nextControlsKey = JSON.stringify([
        pageLanguage(state),
        state.languageChosenBy,
        state.targetLanguage,
        state.translationEngine,
        state.voiceKey,
        off,
        switching,
        state.retiredVoiceNotice,
        activeCatalog.map((voice) => `${voice.key}:${voice.label}:${voice.group}`),
      ]);
      if (nextControlsKey !== controlsKey) {
        controlsKey = nextControlsKey;
        language.set(
          languageOptions(state),
          state.languageChosenBy === "site" && pageLanguage(state) ? pageLanguage(state)! : AUTO,
          off,
        );
        translate.set(translateOptions(state), state.targetLanguage ?? "original", state.translationEngine, off);
        voices.set(state.voiceKey, off, switching, activeCatalog, state.retiredVoiceNotice);
      }
      speed.set(state.speed, off);
      provider.textContent = providerLine(state);
      root.dataset.status = state.status;
      root.hidden = false;
    },
  };
}

function providerLine(state: PlayerState): string {
  const voice = voiceByKey(state.voiceKey);
  const prefix = state.mode === "summary" ? PLAYER_TEXT.summaryProviderPrefix : PLAYER_TEXT.providerPrefix;
  const line = prefix + PROVIDER_LABELS[voice.provider];
  return voice.provider !== "browser" ? line + PLAYER_TEXT.providerVoiceSeparator + voice.label : line;
}

function statusText(state: PlayerState): string {
  if (state.status === "error") {
    const kind = state.error?.kind ?? "speechFailed";
    const detail = kind === "speechFailed" && state.error?.detail ? ` (${state.error.detail})` : "";
    return ERROR_REASONS[kind] + detail;
  }
  const reading = state.status === "playing" || state.status === "paused";
  if (reading && state.notice === "switchFailed") return PLAYER_TEXT.switchFailed;
  if (state.status === "playing" && state.pendingVoice) {
    return PLAYER_TEXT.switchingTo(voiceByKey(state.pendingVoice).label);
  }
  if (state.status === "translating") {
    const lang = state.targetLanguage !== "original" ? getLanguageInfo(state.targetLanguage).englishName : "";
    return PLAYER_TEXT.status.translating(lang || "target language");
  }
  if (state.status === "working") {
    return state.workingPhase === "summarizing" ? PLAYER_TEXT.status.summarizing : PLAYER_TEXT.status.working;
  }
  if (state.status === "playing") {
    return state.mode === "summary" ? PLAYER_TEXT.status.summaryPlaying : PLAYER_TEXT.status.playing;
  }
  if (state.status === "paused") {
    return state.mode === "summary" ? PLAYER_TEXT.status.summaryPaused : PLAYER_TEXT.status.paused;
  }
  return PLAYER_TEXT.status[state.status];
}

function toneOf(state: PlayerState): "normal" | "working" | "speaking" | "danger" {
  if (state.status === "error") return state.error?.kind === "noFreeVoice" ? "normal" : "danger";
  const reading = state.status === "playing" || state.status === "paused";
  if (reading && state.notice === "switchFailed") return "danger";
  if (state.status === "working" || state.status === "translating" || (state.status === "playing" && state.pendingVoice)) {
    return "working";
  }
  if (state.status === "playing" || state.status === "ended") return "speaking";
  return "normal";
}

function progressOf(state: PlayerState): number | null {
  switch (state.status) {
    case "working":
    case "translating":
      return null;
    case "playing":
    case "paused":
      return state.progress;
    case "ended":
      return 1;
    default:
      return 0;
  }
}

/** The page's own language for the language field; the spoken language may be a translation. */
function pageLanguage(state: PlayerState): SupportedLanguage | null {
  return state.sourceLanguage !== undefined ? state.sourceLanguage : state.language;
}

function languageOptions(state: PlayerState): SelectOption[] {
  const source = pageLanguage(state);
  const detected = state.languageChosenBy === "detected" && source;
  const autoLabel = detected
    ? `${getLanguageInfo(source!).label} ${PLAYER_TEXT.detectedSuffix}`
    : PLAYER_TEXT.autoLanguage;
  const options: SelectOption[] = [
    { value: AUTO, label: autoLabel },
    ...Object.values(LANGUAGES).map((lang) => ({ value: lang.code, label: lang.label })),
  ];
  if (source && !Object.hasOwn(LANGUAGES, source)) {
    const extra = getLanguageInfo(source);
    options.push({ value: extra.code, label: extra.label });
  }
  return options;
}

function translateOptions(state: PlayerState): SelectOption[] {
  const curated = Object.values(LANGUAGES).map((lang) => {
    const override = (PLAYER_TEXT.translateOptions as Record<string, string>)[lang.code];
    return { value: lang.code, label: override ?? `${lang.label} (${lang.badge})` };
  });
  const options: SelectOption[] = [
    { value: "original", label: PLAYER_TEXT.originalLanguage },
    ...curated,
  ];
  if (state.targetLanguage !== "original" && !Object.hasOwn(LANGUAGES, state.targetLanguage)) {
    const extra = getLanguageInfo(state.targetLanguage);
    options.push({ value: extra.code, label: `${extra.label} (${extra.badge})` });
  }
  return options;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}
