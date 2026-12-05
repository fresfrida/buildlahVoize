import type {
  PlatformAdapter,
  PlatformMessageSender,
  PlatformPort,
  PlatformTab,
} from "./types";

let creatingOffscreen: Promise<void> | null = null;

function wrapSender(sender: chrome.runtime.MessageSender | undefined): PlatformMessageSender | undefined {
  if (!sender) return undefined;
  return {
    id: sender.id,
    url: sender.url,
    tab: sender.tab ? { id: sender.tab.id, title: sender.tab.title, url: sender.tab.url } : undefined,
  };
}

function wrapPort(port: chrome.runtime.Port): PlatformPort {
  return {
    name: port.name,
    sender: wrapSender(port.sender),
    postMessage: (message) => port.postMessage(message),
    disconnect: () => port.disconnect(),
    onMessage: (listener) => port.onMessage.addListener(listener),
    onDisconnect: (listener) => port.onDisconnect.addListener(listener),
  };
}

function wrapTab(tab: chrome.tabs.Tab): PlatformTab {
  return { id: tab.id, title: tab.title, url: tab.url };
}

export const chromePlatform: PlatformAdapter = {
  storage: {
    localGet: (keys) => chrome.storage.local.get(keys),
    localSet: (items) => chrome.storage.local.set(items),
    sessionGet: (keys) => chrome.storage.session.get(keys),
    sessionSet: (items) => chrome.storage.session.set(items),
    sessionRemove: (keys) => chrome.storage.session.remove(keys),
  },
  tabs: {
    get: async (tabId) => wrapTab(await chrome.tabs.get(tabId)),
    query: async (queryInfo) => (await chrome.tabs.query(queryInfo)).map(wrapTab),
    onUpdated: (listener) => chrome.tabs.onUpdated.addListener((tabId, info) => listener(tabId, info)),
    onRemoved: (listener) => chrome.tabs.onRemoved.addListener((tabId) => listener(tabId)),
  },
  scripting: {
    executeFile: async (tabId, file) => {
      await chrome.scripting.executeScript({ target: { tabId }, files: [file] });
    },
    executeFunc: async <T = unknown>(tabId: number, func: () => T) => {
      const [result] = await chrome.scripting.executeScript({ target: { tabId }, func });
      return (result?.result as T | undefined) ?? undefined;
    },
  },
  runtime: {
    id: () => chrome.runtime?.id,
    getURL: (path) => chrome.runtime.getURL(path),
    connect: (name) => wrapPort(chrome.runtime.connect({ name })),
    onConnect: (listener) => chrome.runtime.onConnect.addListener((port) => listener(wrapPort(port))),
    sendMessage: async <T = unknown>(message: unknown) => {
      try {
        return (await chrome.runtime.sendMessage(message)) as T | undefined;
      } catch {
        return undefined;
      }
    },
    onMessage: (listener) =>
      chrome.runtime.onMessage.addListener((message, sender, sendResponse) =>
        listener(message, wrapSender(sender), sendResponse),
      ),
    onInstalled: (listener) => chrome.runtime.onInstalled.addListener(() => listener()),
    onStartup: (listener) => chrome.runtime.onStartup.addListener(() => listener()),
    lastErrorMessage: () => chrome.runtime.lastError?.message,
  },
  commands: {
    onCommand: (listener) =>
      chrome.commands.onCommand.addListener((command, tab) => listener(command, tab ? wrapTab(tab) : undefined)),
  },
  action: {
    setBadgeText: (details) => chrome.action.setBadgeText(details),
    setBadgeBackgroundColor: (details) => chrome.action.setBadgeBackgroundColor(details),
    setTitle: (details) => chrome.action.setTitle(details),
  },
  offscreen: {
    hasDocument: async (path) => {
      const url = chrome.runtime.getURL(path);
      const existing = await chrome.runtime.getContexts({
        contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
        documentUrls: [url],
      });
      return existing.length > 0;
    },
    ensureDocument: async (path, justification) => {
      const url = chrome.runtime.getURL(path);
      const existing = await chrome.runtime.getContexts({
        contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
        documentUrls: [url],
      });
      if (existing.length > 0) return;
      creatingOffscreen ??= chrome.offscreen
        .createDocument({
          url: path,
          reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK],
          justification,
        })
        .finally(() => {
          creatingOffscreen = null;
        });
      await creatingOffscreen;
    },
    closeDocument: async () => {
      try {
        await chrome.offscreen.closeDocument();
      } catch {
        // Already closed.
      }
    },
  },
  tts: {
    getVoices: () => chrome.tts.getVoices(),
    speak: (text, options, onCallback) => {
      const ttsOptions: chrome.tts.TtsOptions = {
        voiceName: options.voiceName,
        lang: options.lang,
        pitch: options.pitch,
        rate: options.rate,
        onEvent: (event) => options.onEvent(event),
      };
      if (onCallback) chrome.tts.speak(text, ttsOptions, onCallback);
      else chrome.tts.speak(text, ttsOptions);
    },
    pause: () => chrome.tts.pause(),
    resume: () => chrome.tts.resume(),
    stop: () => chrome.tts.stop(),
  },
};
