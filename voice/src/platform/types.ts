// Platform abstraction layer so Chrome-specific APIs are isolated in one place
// for straightforward porting to Safari Web Extensions (browser.*, speechSynthesis, <audio>).

export interface PlatformTab {
  id?: number;
  title?: string;
  url?: string;
}

export interface PlatformPort {
  readonly name: string;
  readonly sender?: PlatformMessageSender;
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage(listener: (message: unknown) => void): void;
  onDisconnect(listener: () => void): void;
}

export interface PlatformMessageSender {
  id?: string;
  url?: string;
  tab?: PlatformTab;
}

export interface PlatformTtsVoice {
  voiceName?: string;
  lang?: string;
  remote?: boolean;
}

export interface PlatformTtsEvent {
  type: "start" | "word" | "end" | "interrupted" | "cancelled" | "error" | string;
  charIndex?: number;
  errorMessage?: string;
}

export interface PlatformTtsSpeakOptions {
  voiceName?: string;
  lang?: string;
  pitch?: number;
  rate?: number;
  onEvent: (event: PlatformTtsEvent) => void;
}

export interface PlatformAdapter {
  storage: {
    localGet(keys: string[]): Promise<Record<string, unknown>>;
    localSet(items: Record<string, unknown>): Promise<void>;
    sessionGet(keys: string[]): Promise<Record<string, unknown>>;
    sessionSet(items: Record<string, unknown>): Promise<void>;
    sessionRemove(keys: string | string[]): Promise<void>;
  };
  tabs: {
    get(tabId: number): Promise<PlatformTab>;
    query(queryInfo: { active?: boolean; currentWindow?: boolean }): Promise<PlatformTab[]>;
    onUpdated(listener: (tabId: number, changeInfo: { status?: string }) => void): void;
    onRemoved(listener: (tabId: number) => void): void;
  };
  scripting: {
    executeFile(tabId: number, file: string): Promise<void>;
    executeFunc<T = unknown>(tabId: number, func: () => T): Promise<T | undefined>;
  };
  runtime: {
    id(): string | undefined;
    getURL(path: string): string;
    connect(name: string): PlatformPort;
    onConnect(listener: (port: PlatformPort) => void): void;
    sendMessage<T = unknown>(message: unknown): Promise<T | undefined>;
    onMessage(
      listener: (
        message: unknown,
        sender: PlatformMessageSender | undefined,
        sendResponse: (reply?: unknown) => void,
      ) => boolean | void,
    ): void;
    onInstalled(listener: () => void): void;
    onStartup(listener: () => void): void;
    lastErrorMessage(): string | undefined;
  };
  commands: {
    onCommand(listener: (command: string, tab?: PlatformTab) => void): void;
  };
  action: {
    setBadgeText(details: { tabId?: number; text: string }): Promise<void>;
    setBadgeBackgroundColor(details: { tabId?: number; color: string }): Promise<void>;
    setTitle(details: { tabId?: number; title: string }): Promise<void>;
  };
  offscreen: {
    hasDocument(path: string): Promise<boolean>;
    ensureDocument(path: string, justification: string): Promise<void>;
    closeDocument(): Promise<void>;
  };
  tts: {
    getVoices(): Promise<PlatformTtsVoice[]>;
    speak(text: string, options: PlatformTtsSpeakOptions, onCallback?: () => void): void;
    pause(): void;
    resume(): void;
    stop(): void;
  };
}
