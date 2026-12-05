// Popup entry: finds its tab, connects to the service worker, sends commands, renders pushed state.
// Runs on-device Chrome Translator requests inside the popup's window/gesture context when available.
import { isValidLanguageCode, type SupportedLanguage } from "../config/languages";
import {
  getActiveVoices,
  loadCachedVoiceCatalog,
  refreshVoiceCatalog,
  resolveVoiceChoice,
} from "../config/voices";
import { platform, type PlatformPort } from "../platform";
import { PLAYER_PORT_NAME, type PlayerCommand, type PlayerState, type PlayerUpdate } from "../shared/types";
import { chromeTranslatorProvider, warmupOnDeviceTranslator } from "../translate/chromeTranslator";
import { createView } from "./view";

// Warm up the on-device translator only for a pair we know: the page's detected language and a
// different target. No guessed sources (each guess could hold a translator Chrome counts).
function warmupKnownPair(state: PlayerState | null, target: string): void {
  const source = state?.sourceLanguage;
  if (!source || target === "original" || source === target) return;
  if (!isValidLanguageCode(source) || !isValidLanguageCode(target)) return;
  void warmupOnDeviceTranslator(source as SupportedLanguage, target as SupportedLanguage);
}

async function main(): Promise<void> {
  const root = document.getElementById("app");
  if (!root) return;
  const [tab] = await platform.tabs.query({ active: true, currentWindow: true });
  const tabId = tab?.id;
  if (tabId === undefined) return;

  await loadCachedVoiceCatalog();

  let latestState: PlayerState | null = null;
  let port = connect();
  const send = (command: PlayerCommand) => port.postMessage(command);

  const view = createView(root, {
    play: () => {
      const target = latestState?.targetLanguage;
      if (target) warmupKnownPair(latestState, target);
      send({ type: "play", tabId });
    },
    pause: () => send({ type: "pause", tabId }),
    stop: () => send({ type: "stop", tabId }),
    setLanguage: (language) => send({ type: "setLanguage", tabId, language }),
    setTargetLanguage: (targetLanguage) => {
      warmupKnownPair(latestState, targetLanguage);
      send({ type: "setTargetLanguage", tabId, targetLanguage });
    },
    setMaster: (enabled) => send({ type: "setMaster", tabId, enabled }),
    setVoice: (voiceKey) => send({ type: "setVoice", tabId, voiceKey }),
    setSpeed: (speed) => send({ type: "setSpeed", tabId, speed }),
  });

  function renderWithCatalog(state: PlayerState): void {
    const resolved = resolveVoiceChoice(state.voiceKey);
    const retiredVoiceNotice = state.retiredVoiceNotice ?? resolved.retiredNotice;
    const normalized: PlayerState =
      resolved.voice.key !== state.voiceKey || retiredVoiceNotice !== state.retiredVoiceNotice
        ? { ...state, voiceKey: resolved.voice.key, retiredVoiceNotice }
        : state;
    latestState = normalized;
    view.render(normalized, getActiveVoices());
  }

  function connect(): PlatformPort {
    const next = platform.runtime.connect(PLAYER_PORT_NAME);
    let accepted = false;
    next.onMessage((raw: unknown) => {
      const update = raw as PlayerUpdate;
      accepted = true;
      if (update.type === "state") {
        renderWithCatalog(update.state);
      } else if (update.type === "translateRequest") {
        void handleTranslateRequest(update);
      }
    });
    // The service worker can restart; reconnect and ask for the state again. A port it refused
    // (this page opened in a tab, not as the popup) never got a state: don't retry in a loop.
    next.onDisconnect(() => {
      if (!accepted) return;
      port = connect();
      send({ type: "getState", tabId: tabId! });
    });
    return next;
  }

  async function handleTranslateRequest(
    req: Extract<PlayerUpdate, { type: "translateRequest" }>,
  ): Promise<void> {
    try {
      if (!(await chromeTranslatorProvider.canTranslate(req.sourceLanguage, req.targetLanguage))) {
        send({ type: "translateResult", tabId: req.tabId, requestId: req.requestId, failed: true });
        return;
      }
      const res = await chromeTranslatorProvider.translate({
        text: req.text,
        sourceLanguage: req.sourceLanguage,
        targetLanguage: req.targetLanguage,
      });
      send({
        type: "translateResult",
        tabId: req.tabId,
        requestId: req.requestId,
        translatedText: res.translatedText,
        translationEngine: res.engine,
      });
    } catch {
      send({ type: "translateResult", tabId: req.tabId, requestId: req.requestId, failed: true });
    }
  }

  send({ type: "getState", tabId });

  // Softly refresh dynamic catalog from GET /api/voices without blocking popup open.
  void refreshVoiceCatalog().then(() => {
    if (latestState) renderWithCatalog(latestState);
  });
}

void main();
