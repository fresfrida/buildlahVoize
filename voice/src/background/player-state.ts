// The single PlayerState. Saved to storage.session on every change (survives a
// service-worker restart), mirrored on the badge, and pushed to every open popup. The text being
// read is saved under its own key, only when it changes: progress commits come several times a
// second, and a long article must not be rewritten on each one.
import { DEFAULT_SPEED } from "../config/constants";
import type { SupportedLanguage } from "../config/languages";
import { DEFAULT_VOICE_KEY, voiceByKey } from "../config/voices";
import { platform, type PlatformPort } from "../platform";
import { getSettings } from "../shared/settings";
import type { PlayerState, PlayerUpdate, ReadingMode, TranslationEngine } from "../shared/types";
import { globalLook, iconStateFor, setIconState } from "./icon-state";

/** What is being spoken, kept so a pause or target-language switch can resume after a worker restart. */
export interface ReadingContext {
  text: string;
  language: SupportedLanguage;
  /** Where in `text` the current utterance starts. */
  offset: number;
  /** Last word boundary reached, as an index into `text`. */
  charIndex: number;
  originalText: string;
  originalLanguage: SupportedLanguage;
  mode: ReadingMode;
  summaryReason?: string;
  translationEngine?: TranslationEngine;
}

/** The state and the reading position (small; written on every commit). */
const STORAGE_KEY = "voizePlayer";
/** The text being read (large; written once per read). */
const TEXT_KEY = "voizeReadingText";
/** The pre-translation text (large; written once per read so switching languages needs no re-extraction). */
const ORIGINAL_TEXT_KEY = "voizeOriginalText";

/** The reading context without its large texts, as saved on every commit. */
type ReadingPosition = Omit<ReadingContext, "text" | "originalText">;

export const EMPTY_STATE: PlayerState = {
  tabId: null,
  status: "idle",
  title: "",
  hostname: "",
  language: null,
  languageChosenBy: "detected",
  targetLanguage: "original",
  mode: "full",
  progress: 0,
  voiceKey: DEFAULT_VOICE_KEY,
  speed: DEFAULT_SPEED,
};

let state: PlayerState = EMPTY_STATE;
let reading: ReadingContext | null = null;
/** The texts last saved under TEXT_KEY / ORIGINAL_TEXT_KEY, so they are written only when changed. */
let savedText: string | null = null;
let savedOriginalText: string | null = null;

/** Popups that are open, with the tab each one shows. */
const ports = new Map<PlatformPort, number>();

/** How a popup sees its tab. Set by the orchestrator (needs settings and tab info). */
let viewFor: (tabId: number) => Promise<PlayerState> = async () => state;

export function setViewFor(fn: (tabId: number) => Promise<PlayerState>): void {
  viewFor = fn;
}

/**
 * Resolves once the state saved before a service-worker restart is loaded: true if a read was
 * playing when the old worker stopped (its audio may still be sounding; the orchestrator silences it).
 */
export const ready: Promise<boolean> = (async () => {
  const saved = await platform.storage.sessionGet([STORAGE_KEY, TEXT_KEY, ORIGINAL_TEXT_KEY]);
  const stored = saved[STORAGE_KEY] as { state: PlayerState; reading: ReadingPosition | null } | undefined;
  if (!stored) return false;
  state = { ...EMPTY_STATE, ...stored.state };
  savedText = typeof saved[TEXT_KEY] === "string" ? saved[TEXT_KEY] : null;
  savedOriginalText = typeof saved[ORIGINAL_TEXT_KEY] === "string" ? saved[ORIGINAL_TEXT_KEY] : null;
  reading =
    stored.reading && savedText !== null
      ? {
          ...stored.reading,
          text: savedText,
          originalText: savedOriginalText ?? savedText,
          originalLanguage: stored.reading.originalLanguage ?? stored.reading.language,
          mode: stored.reading.mode ?? "full",
        }
      : null;
  if (state.status === "playing") {
    state = { ...state, status: "paused" };
    return true;
  }
  if (state.status === "working" || state.status === "translating") {
    state = { ...state, status: "idle", progress: 0 };
  }
  return false;
})();

export function getState(): PlayerState {
  return state;
}

export function getReading(): ReadingContext | null {
  return reading;
}

export function setReading(next: ReadingContext | null): void {
  reading = next;
}

/** The one way the state changes: save, update the badge, tell every open popup. */
export async function commit(next: PlayerState): Promise<void> {
  const previous = state;
  state = next;
  await save();
  await updateBadges(previous, next);
  await broadcast();
}

/** Writes the state and position; the large texts only if changed since last written. */
async function save(): Promise<void> {
  const position: ReadingPosition | null = reading && {
    language: reading.language,
    offset: reading.offset,
    charIndex: reading.charIndex,
    originalLanguage: reading.originalLanguage,
    mode: reading.mode,
    summaryReason: reading.summaryReason,
    translationEngine: reading.translationEngine,
  };
  const text = reading?.text ?? null;
  const originalText = reading?.originalText ?? null;

  const updates: Record<string, unknown> = { [STORAGE_KEY]: { state, reading: text ? position : null } };
  const removals: string[] = [];

  if (text !== savedText) {
    savedText = text;
    if (text === null) removals.push(TEXT_KEY);
    else updates[TEXT_KEY] = text;
  }
  if (originalText !== savedOriginalText) {
    savedOriginalText = originalText;
    if (originalText === null) removals.push(ORIGINAL_TEXT_KEY);
    else updates[ORIGINAL_TEXT_KEY] = originalText;
  }

  await platform.storage.sessionSet(updates);
  if (removals.length > 0) await platform.storage.sessionRemove(removals);
}

export function addPort(port: PlatformPort, tabId: number): void {
  ports.set(port, tabId);
}

export function removePort(port: PlatformPort): number | undefined {
  const tabId = ports.get(port);
  ports.delete(port);
  return tabId;
}

export function hasPortForTab(tabId: number): boolean {
  for (const portTabId of ports.values()) {
    if (portTabId === tabId) return true;
  }
  return false;
}

/** Sends a one-off message (e.g. `translateRequest`) to an open popup showing `tabId`. */
export function sendToPopupTab(tabId: number, update: PlayerUpdate): boolean {
  for (const [port, portTabId] of ports) {
    if (portTabId !== tabId) continue;
    try {
      port.postMessage(update);
      return true;
    } catch {
      ports.delete(port);
    }
  }
  return false;
}

export async function broadcast(): Promise<void> {
  await Promise.all(
    Array.from(ports, async ([port, tabId]) => {
      const update: PlayerUpdate = { type: "state", state: await viewFor(tabId) };
      try {
        port.postMessage(update);
      } catch {
        ports.delete(port); // popup closed
      }
    }),
  );
}

async function updateBadges(previous: PlayerState, next: PlayerState): Promise<void> {
  const { masterEnabled, voiceId } = await getSettings();
  if (previous.tabId !== null && previous.tabId !== next.tabId) {
    await ignoreClosedTab(() => setIconState(previous.tabId, globalLook(masterEnabled)));
  }
  if (next.tabId !== null) {
    await ignoreClosedTab(() => setIconState(next.tabId, iconStateFor(next, masterEnabled, voiceByKey(voiceId).provider)));
  }
}

async function ignoreClosedTab(apply: () => Promise<void>): Promise<void> {
  try {
    await apply();
  } catch {
    // The tab is gone; nothing to show.
  }
}
