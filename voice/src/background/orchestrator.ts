// Player commands, and the one place the pipeline steps are chained:
// extract -> language -> [summarize if blocked] -> translate (free-first -> Gemini) -> voice.
import { summarizeBlockedPage } from "../ai/summarize";
import { LANGUAGE_SAMPLE_CHARS, PAUSE_METHOD, type Speed } from "../config/constants";
import { FLAGS } from "../config/flags";
import { getLanguageInfo, type SupportedLanguage } from "../config/languages";
import { loadCachedVoiceCatalog, refreshVoiceCatalog, resolveVoiceChoice, voiceByKey } from "../config/voices";
import { detectLanguage } from "../language/detect";
import { platform } from "../platform";
import { getSettings, updateSettings } from "../shared/settings";
import type {
  ExtractedPage,
  PlayerCommand,
  PlayerError,
  PlayerState,
  ReadingMode,
  TargetLanguage,
  TranslationEngine,
} from "../shared/types";
import {
  canTranslateOnDevice,
  chromeTranslatorProvider,
  geminiTranslateProvider,
} from "../translate";
import type { SwitchOutcome, VoiceProvider } from "../voice/provider";
import { ALL_PROVIDERS, providerFor, silenceAfterRestart } from "../voice/providers";
import { setLookEverywhere } from "./icon-state";
import {
  EMPTY_STATE,
  commit,
  getReading,
  getState,
  ready,
  sendToPopupTab,
  setReading,
  setViewFor,
  type ReadingContext,
} from "./player-state";

const SENTENCE_END = /[。！？.!?]/g;
const MIN_READABLE_CHARS = 80;
const POPUP_TRANSLATE_TIMEOUT_MS = 15_000;

/** Bumped on every start, pause-by-restart and stop, so late events of an old utterance are ignored. */
let generation = 0;
/** True while an utterance started by this worker instance exists (playing or natively paused). */
let utteranceAlive = false;
/** AbortController for an in-flight summarize or translate network request. */
let activeRequestAbort: AbortController | null = null;
/** Pending popup on-device translation request, keyed by requestId. */
let nextTranslateRequestId = 1;
const pendingPopupTranslations = new Map<
  number,
  {
    tabId: number;
    resolve: (reply: { translatedText?: string; translationEngine?: TranslationEngine; failed?: boolean }) => void;
  }
>();

/** Rejects any waiting popup translation for `tabId` immediately when its last popup disconnects. */
export function cancelPendingPopupTranslation(tabId: number): void {
  for (const [requestId, entry] of pendingPopupTranslations) {
    if (entry.tabId !== tabId) continue;
    pendingPopupTranslations.delete(requestId);
    entry.resolve({ failed: true });
  }
}

/**
 * The voice and language being heard when the first of a run of switch taps came in, so a switch
 * that fails can put the choice back. Null while no switch is pending.
 */
let beforeSwitch: {
  voiceId: string;
  language: SupportedLanguage;
  sourceLanguage: PlayerState["sourceLanguage"];
  languageChosenBy: PlayerState["languageChosenBy"];
  languageBySite: Record<string, SupportedLanguage>;
} | null = null;

/**
 * The provider of the read in progress (playing or paused), picked from the chosen voice when
 * speaking starts. Pause, resume, speed and in-provider switches go to it.
 */
let active: VoiceProvider = providerFor(voiceByKey(undefined));

setViewFor(viewFor);

/**
 * The saved state is loaded and, if a worker restart cut off a read, its audio is silenced
 * (playback is shown as paused; Play speaks again from the sentence). Runs when the worker starts.
 */
const started: Promise<void> = ready.then(async (cutOffWhilePlaying) => {
  await loadCachedVoiceCatalog();
  void refreshVoiceCatalog();
  if (cutOffWhilePlaying) await silenceAfterRestart();
});

export async function handleCommand(command: PlayerCommand): Promise<void> {
  await started;
  switch (command.type) {
    case "getState":
      return; // the caller already registered the port; broadcast happens below
    case "play":
      return play(command.tabId);
    case "pause":
      return pause(command.tabId);
    case "stop":
      return stop(command.tabId);
    case "setLanguage":
      return setLanguage(command.tabId, command.language);
    case "setTargetLanguage":
      return setTargetLanguage(command.tabId, command.targetLanguage);
    case "setMaster":
      return setMaster(command.enabled);
    case "setVoice":
      return setVoice(command.tabId, command.voiceKey);
    case "setSpeed":
      return setSpeed(command.tabId, command.speed);
    case "translateResult": {
      const entry = pendingPopupTranslations.get(command.requestId);
      if (entry) {
        pendingPopupTranslations.delete(command.requestId);
        entry.resolve(command);
      }
      return;
    }
  }
}

/** Keyboard shortcut: pause if this tab is playing, else play (start or resume). */
export async function togglePlayback(tabId: number): Promise<void> {
  await started;
  const state = getState();
  if (state.tabId === tabId && state.status === "playing") return pause(tabId);
  return play(tabId);
}

async function play(tabId: number): Promise<void> {
  const state = getState();
  if (state.tabId === tabId) {
    if (state.status === "paused") return resume();
    if (state.status === "playing" || state.status === "working" || state.status === "translating") return;
  }
  return startRead(tabId);
}

async function startRead(tabId: number): Promise<void> {
  await silence();
  const settings = await getSettings();
  if (!FLAGS.HEAR || !settings.masterEnabled) {
    await commit({ ...(await idleStateFor(tabId)), status: "off" });
    return;
  }

  const gen = generation;
  const tab = await tabInfo(tabId);
  const base = await idleStateFor(tabId);
  await commit({ ...base, status: "working", workingPhase: "extracting", mode: "full", progress: null });

  const page = await extractFromTab(tabId);
  if (gen !== generation) return; // stopped while extracting

  const url = page?.url || tab.url;
  const hostname = safeHostname(url) || base.hostname;
  const withPage: PlayerState = {
    ...base,
    status: "working",
    progress: null,
    title: page?.title || tab.title || base.title,
    hostname,
    targetLanguage: settings.targetLanguage,
  };

  if (page === null && (!url || isInternalUrl(url))) {
    return fail(withPage, { kind: "cannotRead" });
  }

  // Blocked / empty / injection-refused on a web/PDF tab -> Gemini Auto-Summary fallback.
  if (page === null || page.blocked || page.text.trim().length < MIN_READABLE_CHARS) {
    return startSummaryRead(tabId, withPage, page, url, settings.targetLanguage, gen);
  }

  const siteChoice = (await getSettings()).languageBySite[hostname];
  const detected = siteChoice ? null : detectLanguage(page.text.slice(0, LANGUAGE_SAMPLE_CHARS), page.htmlLang);
  if (detected?.code === "unsupported") return fail(withPage, { kind: "unknownLanguage" });
  const sourceLanguage = siteChoice ?? (detected!.code as SupportedLanguage);
  const languageChosenBy = siteChoice ? "site" : "detected";

  let spokenText = page.text;
  let spokenLanguage: SupportedLanguage = sourceLanguage;
  let translationEngine: TranslationEngine | undefined;

  if (FLAGS.TRANSLATION && settings.targetLanguage !== "original" && settings.targetLanguage !== sourceLanguage) {
    const targetLanguage = settings.targetLanguage;
    await commit({
      ...withPage,
      status: "translating",
      mode: "full",
      language: sourceLanguage,
      sourceLanguage,
      languageChosenBy,
      targetLanguage,
      translationEngine: undefined,
      progress: null,
    });
    try {
      const translated = await translateStep(tabId, page.text, sourceLanguage, targetLanguage, "full", gen);
      if (gen !== generation) return;
      spokenText = translated.text;
      spokenLanguage = translated.language;
      translationEngine = translated.engine;
    } catch (error) {
      if (gen !== generation) return;
      setReading(null); // nothing of this page was spoken: a new target starts the read again
      return fail({ ...withPage, translationEngine: undefined }, { kind: "speechFailed", detail: (error as Error).message });
    }
  }

  await commit({
    ...withPage,
    mode: "full",
    summaryReason: undefined,
    language: spokenLanguage,
    sourceLanguage,
    languageChosenBy,
    targetLanguage: settings.targetLanguage,
    translationEngine,
  });

  await speakFrom({
    text: spokenText,
    language: spokenLanguage,
    offset: 0,
    charIndex: 0,
    originalText: page.text,
    originalLanguage: sourceLanguage,
    mode: "full",
    translationEngine,
  });
}

/** Blocked-page auto-summary: summarizes via Gemini, shows Summary mode banner, and speaks it. */
async function startSummaryRead(
  tabId: number,
  base: PlayerState,
  page: ExtractedPage | null,
  url: string,
  targetLanguage: TargetLanguage,
  gen: number,
): Promise<void> {
  const reason = page?.blockReason ?? (url.toLowerCase().includes(".pdf") ? "drive-pdf" : "blocked");
  await commit({
    ...base,
    status: "working",
    workingPhase: "summarizing",
    mode: "summary",
    summaryReason: reason,
    progress: null,
  });

  const controller = new AbortController();
  activeRequestAbort = controller;
  try {
    const summaryResult = await summarizeBlockedPage({
      title: base.title,
      url,
      snippet: page?.snippet || base.title || url,
      targetLanguage,
      reason,
      signal: controller.signal,
    });
    if (activeRequestAbort === controller) activeRequestAbort = null;
    if (gen !== generation) return;

    let spokenText = summaryResult.summary;
    let spokenLanguage = summaryResult.language;
    let translationEngine: TranslationEngine | undefined =
      targetLanguage !== "original" && targetLanguage !== summaryResult.language ? "gemini" : undefined;

    // If backend returned summary in another language than requested target, translate via Gemini.
    if (
      FLAGS.TRANSLATION &&
      targetLanguage !== "original" &&
      targetLanguage !== summaryResult.language
    ) {
      await commit({
        ...base,
        status: "translating",
        mode: "summary",
        summaryReason: summaryResult.summaryReason,
        language: summaryResult.language,
        sourceLanguage: summaryResult.language,
        targetLanguage,
        translationEngine: undefined,
        progress: null,
      });
      const translated = await translateStep(
        tabId,
        summaryResult.summary,
        summaryResult.language,
        targetLanguage,
        "summary",
        gen,
      );
      if (gen !== generation) return;
      spokenText = translated.text;
      spokenLanguage = translated.language;
      translationEngine = translated.engine;
    } else if (targetLanguage !== "original") {
      translationEngine = "gemini";
    }

    await commit({
      ...base,
      mode: "summary",
      summaryReason: summaryResult.summaryReason,
      language: spokenLanguage,
      sourceLanguage: summaryResult.language,
      languageChosenBy: "detected",
      targetLanguage,
      translationEngine,
      workingPhase: undefined,
    });

    await speakFrom({
      text: spokenText,
      language: spokenLanguage,
      offset: 0,
      charIndex: 0,
      originalText: summaryResult.summary,
      originalLanguage: summaryResult.language,
      mode: "summary",
      summaryReason: summaryResult.summaryReason,
      translationEngine,
    });
  } catch (error) {
    if (activeRequestAbort === controller) activeRequestAbort = null;
    if (gen !== generation) return;
    console.warn("Voize: auto-summary failed", error);
    return fail({ ...base, mode: "full", workingPhase: undefined }, { kind: "cannotRead" });
  }
}

/** Free-first translation: tries on-device Chrome Translator (SW or open popup gesture context), else Gemini. */
async function translateStep(
  tabId: number,
  text: string,
  sourceLanguage: SupportedLanguage,
  targetLanguage: SupportedLanguage,
  mode: ReadingMode,
  gen: number,
): Promise<{ text: string; language: SupportedLanguage; engine: TranslationEngine }> {
  if (sourceLanguage === targetLanguage) {
    return { text, language: sourceLanguage, engine: "on-device" };
  }

  // Summary mode goes straight to Gemini; full pages try Chrome AI Translator dynamically first.
  if (mode !== "summary") {
    if (await canTranslateOnDevice(sourceLanguage, targetLanguage)) {
      const controller = new AbortController();
      activeRequestAbort = controller;
      try {
        const res = await chromeTranslatorProvider.translate({
          text,
          sourceLanguage,
          targetLanguage,
          signal: controller.signal,
        });
        if (activeRequestAbort === controller) activeRequestAbort = null;
        return { text: res.translatedText, language: targetLanguage, engine: "on-device" };
      } catch (err) {
        if (activeRequestAbort === controller) activeRequestAbort = null;
        if (gen !== generation) throw err;
        console.warn("Voize: SW on-device translation failed, checking popup/Gemini", err);
      }
    }

    const popupRes = await tryPopupOnDeviceTranslate(tabId, text, sourceLanguage, targetLanguage, gen);
    if (gen !== generation) throw new Error("Cancelled");
    if (popupRes) return popupRes;
  }

  const controller = new AbortController();
  activeRequestAbort = controller;
  try {
    const res = await geminiTranslateProvider.translate({
      text,
      sourceLanguage,
      targetLanguage,
      signal: controller.signal,
    });
    if (activeRequestAbort === controller) activeRequestAbort = null;
    return { text: res.translatedText, language: targetLanguage, engine: "gemini" };
  } finally {
    if (activeRequestAbort === controller) activeRequestAbort = null;
  }
}

async function tryPopupOnDeviceTranslate(
  tabId: number,
  text: string,
  sourceLanguage: SupportedLanguage,
  targetLanguage: SupportedLanguage,
  gen: number,
): Promise<{ text: string; language: SupportedLanguage; engine: TranslationEngine } | null> {
  const requestId = nextTranslateRequestId++;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingPopupTranslations.delete(requestId);
      resolve(null);
    }, POPUP_TRANSLATE_TIMEOUT_MS);

    pendingPopupTranslations.set(requestId, {
      tabId,
      resolve: (reply) => {
        clearTimeout(timer);
        if (gen !== generation || reply.failed || !reply.translatedText) {
          resolve(null);
        } else {
          resolve({
            text: reply.translatedText,
            language: targetLanguage,
            engine: reply.translationEngine ?? "on-device",
          });
        }
      },
    });

    const sent = sendToPopupTab(tabId, {
      type: "translateRequest",
      requestId,
      tabId,
      text,
      sourceLanguage,
      targetLanguage,
    });
    if (!sent) {
      clearTimeout(timer);
      pendingPopupTranslations.delete(requestId);
      resolve(null);
    }
  });
}

/** Speaks reading.text from reading.offset, reporting progress over the whole text. */
async function speakFrom(context: ReadingContext): Promise<void> {
  const gen = ++generation;
  beforeSwitch = null;
  setReading(context);
  const settings = await getSettings();
  const chosenVoice = voiceByKey(settings.voiceId);
  const provider = providerFor(chosenVoice);
  const canSpeak = await provider.hasVoiceFor(context.language);
  if (gen !== generation) return; // stopped meanwhile
  if (!canSpeak) {
    // The computer has no voice for this language: say so instead of reading in a wrong voice.
    await commit({ ...getState(), status: "error", progress: 0, error: { kind: "noFreeVoice" } });
    return;
  }
  active = provider;
  utteranceAlive = true;
  const current = () => gen === generation;
  const whole = context.text.length;
  const slice = context.text.slice(context.offset);
  const cue = getLanguageInfo(context.language).finishedCue;
  const spoken = slice.trim() ? `${slice.trimEnd()}\n${cue}` : "";

  provider.speak(spoken, context.language, chosenVoice, settings.speed, {
    onStart: () => {
      // A pending switch keeps its pendingVoice until it settles (the old voice may start its next sentence first).
      if (current()) {
        void commit({
          ...getState(),
          status: "playing",
          workingPhase: undefined,
          pendingVoice: beforeSwitch ? getState().pendingVoice : undefined,
          error: undefined,
        });
      }
    },
    onWaiting: () => {
      // A gap between chunks stays silent; a pending switch already shows "Switching to …".
    },
    onProgress: (charIndex) => {
      if (!current()) return;
      const reading = getReading();
      const clamped = Math.min(whole, context.offset + charIndex);
      if (reading) reading.charIndex = clamped;
      void commit({ ...getState(), progress: whole > 0 ? clamped / whole : 1 });
    },
    onEnd: () => {
      if (!current()) return;
      utteranceAlive = false;
      setReading(null);
      beforeSwitch = null;
      void commit({ ...getState(), status: "ended", progress: 1, pendingVoice: undefined });
    },
    onInterrupted: () => {
      if (!current()) return;
      utteranceAlive = false;
      void commit({ ...getState(), status: "idle", progress: 0 });
    },
    onError: (message) => {
      if (!current()) return;
      utteranceAlive = false;
      for (const p of ALL_PROVIDERS) p.stop();
      void commit({ ...getState(), status: "error", error: { kind: "speechFailed", detail: message } });
    },
  });
}

async function pause(tabId: number): Promise<void> {
  const state = getState();
  if (state.tabId !== tabId || state.status !== "playing") return;
  if (PAUSE_METHOD === "native" && utteranceAlive) {
    active.pause();
  } else {
    await silence(); // resume() speaks again from the sentence start
  }
  await commit({ ...getState(), status: "paused", notice: undefined });
}

async function resume(): Promise<void> {
  if (PAUSE_METHOD === "native" && utteranceAlive && (await active.resume())) {
    await commit({ ...getState(), status: "playing", notice: undefined });
    return;
  }
  return speakFromCurrentSentence({});
}

/** Speaks again from the start of the sentence being read, optionally with updated reading fields. */
async function speakFromCurrentSentence(change: Partial<ReadingContext>): Promise<void> {
  const reading = getReading();
  if (!reading) return startRead(getState().tabId!);
  await silence();
  const next = { ...reading, ...change };
  const from = sentenceStart(next.text, next.charIndex);
  await speakFrom({ ...next, offset: from, charIndex: from });
}

/**
 * Saves the speed for every page. Hosted TTS changes it instantly with no new request; the Chrome
 * voice can't change mid-utterance, so it continues from the current sentence at the new speed.
 */
async function setSpeed(tabId: number, speed: Speed): Promise<void> {
  await updateSettings({ speed });
  const state = getState();
  if (state.tabId !== tabId || !utteranceAlive) return; // applies on the next Play
  if (active.setSpeed(speed)) return;
  if (state.status === "playing") return speakFromCurrentSentence({});
  if (state.status === "paused") await silence(); // Play then speaks from the sentence at the new speed
}

/**
 * Saves the voice for every language; a read in progress switches to it from the current
 * sentence. Within hosted TTS the old voice keeps playing until the new one is ready (or gives up);
 * across providers the old one stops and the new one speaks from the sentence start.
 */
async function setVoice(tabId: number, voiceKey: string): Promise<void> {
  const chosen = voiceByKey(voiceKey);
  const settings = await getSettings();
  if (chosen.key === settings.voiceId && !getState().retiredVoiceNotice) return;
  const state = getState();
  const reading = getReading();
  const live = state.tabId === tabId && (state.status === "playing" || state.status === "paused") && reading !== null;
  if (live && utteranceAlive) rememberBeforeSwitch(settings.voiceId, settings.languageBySite);
  await updateSettings({ voiceId: chosen.key });
  if (state.tabId !== tabId) return; // the popup re-renders with the new voice
  if (live) {
    if (utteranceAlive && providerFor(chosen) === active && active.switchVoice(chosen, reading.language, settleSwitch(generation))) {
      await commit({ ...getState(), pendingVoice: chosen.key, retiredVoiceNotice: undefined, notice: undefined });
      return;
    }
    await commit({ ...state, status: "working", retiredVoiceNotice: undefined, notice: undefined, progress: state.progress });
    return speakFromCurrentSentence({});
  }
  if (state.status === "working" || state.status === "translating") return startRead(tabId);
  // The computer had no voice for this language: the newly picked voice reads the page.
  if (state.status === "error" && state.error?.kind === "noFreeVoice") return startRead(tabId);
  // The voice failed mid-read: the newly picked voice goes on from the sentence it stopped at.
  if (state.status === "error" && state.error?.kind === "speechFailed" && getReading()) {
    await commit({ ...state, status: "working", error: undefined, retiredVoiceNotice: undefined });
    return speakFromCurrentSentence({});
  }
  await commit({ ...state, retiredVoiceNotice: undefined });
}

/** Keeps what was being heard before the first of a run of switch taps (later taps keep it). */
function rememberBeforeSwitch(voiceId: string, languageBySite: Record<string, SupportedLanguage>): void {
  const state = getState();
  const reading = getReading();
  if (beforeSwitch || !reading) return;
  beforeSwitch = {
    voiceId,
    language: reading.language,
    sourceLanguage: state.sourceLanguage,
    languageChosenBy: state.languageChosenBy,
    languageBySite: { ...languageBySite },
  };
}

/** What a switch's outcome does to the player. Ignored once the read it belongs to is gone. */
function settleSwitch(gen: number): (outcome: SwitchOutcome) => void {
  return (outcome) => {
    if (gen !== generation || outcome === "cancelled") return; // replaced by a newer tap, or stopped
    const before = beforeSwitch;
    beforeSwitch = null;
    if (outcome === "switched") {
      void commit({ ...getState(), pendingVoice: undefined });
      return;
    }
    // Failed: the old voice is still reading, so the choice shown goes back to it.
    void (async () => {
      if (before) {
        await updateSettings({ voiceId: before.voiceId, languageBySite: before.languageBySite });
        const reading = getReading();
        if (reading) setReading({ ...reading, language: before.language });
      }
      await commit({
        ...getState(),
        pendingVoice: undefined,
        notice: "switchFailed",
        ...(before
          ? { language: before.language, sourceLanguage: before.sourceLanguage, languageChosenBy: before.languageChosenBy }
          : {}),
      });
    })();
  };
}

async function stop(tabId: number): Promise<void> {
  const state = getState();
  if (state.tabId !== tabId) return;
  await silence();
  setReading(null);
  await commit({
    ...state,
    status: "idle",
    mode: "full",
    summaryReason: undefined,
    workingPhase: undefined,
    translationEngine: undefined,
    progress: 0,
    error: undefined,
    pendingVoice: undefined,
    notice: undefined,
  });
}

/** Navigation or tab close: stop if this tab is the one being read. */
export async function stopIfReading(tabId: number): Promise<void> {
  await started;
  if (getState().tabId !== tabId) return;
  await silence();
  setReading(null);
  await commit(EMPTY_STATE);
}

async function setLanguage(tabId: number, language: SupportedLanguage | "auto"): Promise<void> {
  const state = getState();
  const switchable =
    state.tabId === tabId &&
    (state.status === "playing" || state.status === "paused") &&
    getReading() !== null &&
    language !== "auto" &&
    utteranceAlive;
  if (switchable) {
    const settings = await getSettings();
    rememberBeforeSwitch(settings.voiceId, settings.languageBySite);
  }
  const hostname = state.tabId === tabId && state.hostname ? state.hostname : (await tabInfo(tabId)).hostname;
  if (hostname) {
    const languageBySite = { ...(await getSettings()).languageBySite };
    if (language === "auto") delete languageBySite[hostname];
    else languageBySite[hostname] = language;
    await updateSettings({ languageBySite });
  }
  if (state.tabId !== tabId) return; // the popup re-renders from the saved choice
  if ((state.status === "playing" || state.status === "paused") && getReading() && language !== "auto") {
    const reading = getReading()!;
    const chosenVoice = voiceByKey((await getSettings()).voiceId);
    if (utteranceAlive && providerFor(chosenVoice) === active && active.switchVoice(chosenVoice, language, settleSwitch(generation))) {
      setReading({ ...reading, language });
      await commit({ ...getState(), language, sourceLanguage: language, languageChosenBy: "site", pendingVoice: chosenVoice.key, notice: undefined });
      return;
    }
    await commit({ ...state, status: "working", language, sourceLanguage: language, languageChosenBy: "site" });
    return speakFromCurrentSentence({ language });
  }
  if (["working", "translating", "playing", "paused"].includes(state.status)) return startRead(tabId);
  const chosen = language === "auto" ? null : language;
  const shown = chosen ?? (state.languageChosenBy === "detected" ? state.language : null);
  await commit({ ...state, language: shown, sourceLanguage: shown, languageChosenBy: chosen ? "site" : "detected" });
}

/** Sets the target listening language; if actively reading/paused, translates & restarts from current paragraph. */
async function setTargetLanguage(tabId: number, targetLanguage: TargetLanguage): Promise<void> {
  await updateSettings({ targetLanguage });
  const state = getState();
  if (state.tabId !== tabId) return;

  const reading = getReading();
  // A read that failed (e.g. its translation) restarts with the new target, like a live read.
  const failed = state.status === "error" && state.error?.kind === "speechFailed";
  const live = (state.status === "playing" || state.status === "paused" || failed) && reading !== null;
  if (!live) {
    if (state.status === "working" || state.status === "translating") return startRead(tabId);
    if (failed) return startRead(tabId); // failed before anything was spoken: read the page again
    await commit({
      ...state,
      targetLanguage,
      // The pill names the engine of the text being heard; a new target has none yet.
      translationEngine: targetLanguage === state.targetLanguage ? state.translationEngine : undefined,
    });
    return;
  }

  const ratio = reading.text.length > 0 ? reading.charIndex / reading.text.length : 0;
  await silence();
  const gen = generation;

  if (targetLanguage === "original" || targetLanguage === reading.originalLanguage) {
    const nextText = reading.originalText;
    const approxIndex = Math.floor(ratio * nextText.length);
    const offset = sentenceStart(nextText, approxIndex);
    await commit({
      ...getState(),
      status: failed ? "working" : getState().status,
      error: undefined,
      notice: undefined,
      language: reading.originalLanguage,
      sourceLanguage: reading.originalLanguage,
      targetLanguage,
      translationEngine: undefined,
      progress: nextText.length > 0 ? offset / nextText.length : 0,
    });
    await speakFrom({
      ...reading,
      text: nextText,
      language: reading.originalLanguage,
      offset,
      charIndex: offset,
      translationEngine: undefined,
    });
    return;
  }

  await commit({
    ...getState(),
    status: "translating",
    error: undefined,
    notice: undefined,
    sourceLanguage: reading.originalLanguage,
    targetLanguage,
    translationEngine: undefined,
    progress: null,
  });

  try {
    const translated = await translateStep(
      tabId,
      reading.originalText,
      reading.originalLanguage,
      targetLanguage,
      reading.mode,
      gen,
    );
    if (gen !== generation) return;
    const approxIndex = Math.floor(ratio * translated.text.length);
    const offset = sentenceStart(translated.text, approxIndex);
    await commit({
      ...getState(),
      language: translated.language,
      sourceLanguage: reading.originalLanguage,
      targetLanguage,
      translationEngine: translated.engine,
      progress: translated.text.length > 0 ? offset / translated.text.length : 0,
    });
    await speakFrom({
      ...reading,
      text: translated.text,
      language: translated.language,
      offset,
      charIndex: offset,
      translationEngine: translated.engine,
    });
  } catch (error) {
    if (gen !== generation) return;
    await fail(getState(), { kind: "speechFailed", detail: (error as Error).message });
  }
}

async function setMaster(enabled: boolean): Promise<void> {
  if (!enabled) {
    await silence();
    setReading(null);
  }
  await updateSettings({ masterEnabled: enabled });
  await setLookEverywhere(enabled);
  const state = getState();
  const wasReading = ["working", "translating", "playing", "paused", "off"].includes(state.status);
  await commit(wasReading ? { ...state, status: "idle", mode: "full", summaryReason: undefined, progress: 0 } : state);
}

/** How a popup on `tabId` sees the player. */
async function viewFor(tabId: number): Promise<PlayerState> {
  const settings = await getSettings();
  const resolved = resolveVoiceChoice(settings.voiceId);
  if (resolved.retiredNotice && resolved.voice.key !== settings.voiceId) {
    await updateSettings({ voiceId: resolved.voice.key });
  }
  const state = getState();
  const base = state.tabId === tabId && state.status !== "idle" ? state : await idleStateFor(tabId);
  const view: PlayerState = {
    ...base,
    voiceKey: resolved.voice.key,
    retiredVoiceNotice: base.retiredVoiceNotice ?? resolved.retiredNotice,
    speed: settings.speed,
    targetLanguage: settings.targetLanguage,
  };
  if (!settings.masterEnabled) return { ...view, status: "off", progress: 0, error: undefined };
  return view;
}

/** A ready state for a tab: its title and host, and the site's saved language if any. */
async function idleStateFor(tabId: number): Promise<PlayerState> {
  const { title, hostname } = await tabInfo(tabId);
  const settings = await getSettings();
  const siteChoice = hostname ? settings.languageBySite[hostname] : undefined;
  const state = getState();
  const sameTab = state.tabId === tabId;
  return {
    ...EMPTY_STATE,
    tabId,
    title: title || (sameTab ? state.title : ""),
    hostname: hostname || (sameTab ? state.hostname : ""),
    language: siteChoice ?? null,
    sourceLanguage: siteChoice ?? null,
    languageChosenBy: siteChoice ? "site" : "detected",
    targetLanguage: settings.targetLanguage,
  };
}

/** Title, URL, and host of a tab. Readable because opening the popup or the shortcut grants activeTab. */
async function tabInfo(tabId: number): Promise<{ title: string; hostname: string; url: string }> {
  try {
    const tab = await platform.tabs.get(tabId);
    const url = tab.url ?? "";
    return { title: tab.title ?? "", hostname: safeHostname(url), url };
  } catch {
    return { title: "", hostname: "", url: "" };
  }
}

/**
 * Stops any sound and invalidates every pending event, extraction, and network call.
 */
async function silence(): Promise<void> {
  generation++;
  beforeSwitch = null;
  utteranceAlive = false;
  activeRequestAbort?.abort();
  activeRequestAbort = null;
  for (const [id, entry] of pendingPopupTranslations) {
    pendingPopupTranslations.delete(id);
    entry.resolve({ failed: true });
  }
  for (const provider of ALL_PROVIDERS) provider.stop();
}

async function fail(state: PlayerState, error: PlayerError): Promise<void> {
  await commit({ ...state, status: "error", progress: 0, workingPhase: undefined, error });
}

/** Injects extraction into the tab. Returns null when Chrome refuses (chrome://, Web Store, PDF viewer). */
async function extractFromTab(tabId: number): Promise<ExtractedPage | null> {
  try {
    await platform.scripting.executeFile(tabId, "extraction/inject.js");
    const result = await platform.scripting.executeFunc(tabId, () => {
      const scope = globalThis as { __voizeExtract?: () => unknown };
      const extract = scope.__voizeExtract;
      delete scope.__voizeExtract;
      return extract ? extract() : null;
    });
    return (result as ExtractedPage | null | undefined) ?? null;
  } catch (error) {
    console.warn("Voize: extraction refused", error);
    return null;
  }
}

function isInternalUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.startsWith("chrome://") ||
    lower.startsWith("chrome-extension://") ||
    lower.startsWith("edge://") ||
    lower.startsWith("about:") ||
    lower.startsWith("devtools://") ||
    lower.startsWith("view-source:") ||
    lower.startsWith("https://chromewebstore.google.com") ||
    lower.startsWith("https://chrome.google.com/webstore")
  );
}

/** Index just after the last sentence end before `index` (0 if none). */
function sentenceStart(text: string, index: number): number {
  let start = 0;
  for (const match of text.slice(0, index).matchAll(SENTENCE_END)) start = match.index + 1;
  return start;
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
