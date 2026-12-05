import type { VoiceEntry, VoiceGroup } from "../../config/voices";
import { PLAYER_TEXT } from "../../ui/tokens";
import { syncSelect } from "./language-select";

export interface VoicePicker {
  el: HTMLElement;
  /**
   * Updates selection, disabled state, active voice catalog, and optional retired-voice notice.
   * `busyKey`: the chip whose voice is being switched to (shows a spinner), or null.
   */
  set(
    selectedKey: string,
    disabled: boolean,
    busyKey: string | null,
    voices: readonly VoiceEntry[],
    retiredNotice?: string,
  ): void;
}

const GROUPS: readonly VoiceGroup[] = ["free", "fun", "natural"];
const HOVER_INTENT_MS = 200;
const SELECT_THRESHOLD = 8;

/**
 * Scalable tabbed voice picker (Free | Fun | Natural) with flex-wrap pills (<=8 per tab),
 * compact <select> overflow (>8), and a 1-line voice vibe tagline underneath.
 */
export function createVoicePicker(
  label: string,
  onSelect: (key: string) => void,
  onIntent: (key: string) => void,
): VoicePicker {
  const el = document.createElement("div");
  el.className = "voice-picker";

  const header = document.createElement("div");
  header.className = "voice-picker__header";

  const heading = document.createElement("p");
  heading.className = "field__label";
  heading.id = "voice-picker-label";
  heading.textContent = label;

  const tabsEl = document.createElement("div");
  tabsEl.className = "voice-tabs";
  tabsEl.setAttribute("role", "tablist");
  tabsEl.setAttribute("aria-labelledby", heading.id);

  header.append(heading, tabsEl);

  const panel = document.createElement("div");
  panel.className = "voice-picker__panel";
  panel.setAttribute("role", "tabpanel");

  const tagline = document.createElement("p");
  tagline.className = "voice-picker__tagline";
  tagline.setAttribute("aria-live", "polite");

  el.append(header, panel, tagline);

  let activeTab: VoiceGroup = "free";
  let lastSelectedKey: string | null = null;
  let lastSnapshot: {
    selectedKey: string;
    disabled: boolean;
    busyKey: string | null;
    voices: readonly VoiceEntry[];
    retiredNotice?: string;
  } | null = null;

  const tabButtons = new Map<VoiceGroup, HTMLButtonElement>();
  for (const group of GROUPS) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "voice-tab";
    tab.setAttribute("role", "tab");
    tab.dataset.group = group;
    tab.textContent = PLAYER_TEXT.voiceGroups[group];
    tab.addEventListener("click", () => {
      activeTab = group;
      renderCurrent();
    });
    tabButtons.set(group, tab);
    tabsEl.append(tab);
  }

  tabsEl.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = GROUPS.indexOf(activeTab);
    const nextGroup = GROUPS[(index + step + GROUPS.length) % GROUPS.length];
    activeTab = nextGroup;
    renderCurrent();
    tabButtons.get(nextGroup)?.focus();
  });

  /** What the panel was built for; the chips/select are rebuilt only when this changes. */
  let builtFor = "";
  let pillButtons: HTMLButtonElement[] = [];
  let voiceSelect: HTMLSelectElement | null = null;

  function renderCurrent(): void {
    if (!lastSnapshot) return;
    const { selectedKey, disabled, busyKey, voices, retiredNotice } = lastSnapshot;
    const selectedVoice = voices.find((v) => v.key === selectedKey);

    for (const [group, btn] of tabButtons) {
      const isSelected = group === activeTab;
      setAttr(btn, "aria-selected", String(isSelected));
      if (btn.tabIndex !== (isSelected ? 0 : -1)) btn.tabIndex = isSelected ? 0 : -1;
      if (btn.disabled !== disabled) btn.disabled = disabled;
    }

    const groupVoices = voices.filter((v) => v.group === activeTab);
    const signature = `${activeTab}|${groupVoices.map((v) => `${v.key}:${v.label}`).join(",")}`;
    if (signature !== builtFor) {
      builtFor = signature;
      if (groupVoices.length > SELECT_THRESHOLD) buildSelect();
      else buildPills(groupVoices);
    }

    if (voiceSelect) {
      syncSelect(
        voiceSelect,
        groupVoices.map((v) => ({ value: v.key, label: v.label })),
        groupVoices.some((v) => v.key === selectedKey) ? selectedKey : (groupVoices[0]?.key ?? ""),
        disabled,
      );
    } else {
      updatePills(selectedKey, disabled, busyKey);
    }

    const taglineText = retiredNotice || selectedVoice?.tagline || "";
    if (tagline.textContent !== taglineText) {
      tagline.textContent = taglineText;
      if (taglineText) tagline.title = taglineText;
      else tagline.removeAttribute("title");
    }
  }

  /** Builds the chips for one tab. Later renders only update their attributes (updatePills). */
  function buildPills(groupVoices: readonly VoiceEntry[]): void {
    const pillsWrap = document.createElement("div");
    pillsWrap.className = "voice-picker__pills";
    pillsWrap.setAttribute("role", "radiogroup");
    pillsWrap.setAttribute("aria-label", PLAYER_TEXT.voiceGroups[activeTab]);

    const buttons: HTMLButtonElement[] = [];
    for (const voice of groupVoices) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.setAttribute("role", "radio");
      btn.dataset.key = voice.key;
      btn.textContent = voice.label;
      btn.title = voice.tagline;

      btn.addEventListener("click", () => onSelect(voice.key));
      let hover: ReturnType<typeof setTimeout> | undefined;
      btn.addEventListener("pointerenter", () => {
        hover = setTimeout(() => onIntent(voice.key), HOVER_INTENT_MS);
      });
      btn.addEventListener("pointerleave", () => clearTimeout(hover));
      btn.addEventListener("focus", () => onIntent(voice.key));

      buttons.push(btn);
      pillsWrap.append(btn);
    }

    pillsWrap.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (!step || buttons.length === 0) return;
      event.preventDefault();
      const index = Math.max(0, buttons.indexOf(document.activeElement as HTMLButtonElement));
      const next = buttons[(index + step + buttons.length) % buttons.length];
      next.focus();
      onSelect(next.dataset.key!);
    });

    pillButtons = buttons;
    voiceSelect = null;
    panel.replaceChildren(pillsWrap);
  }

  function updatePills(selectedKey: string, disabled: boolean, busyKey: string | null): void {
    const anySelected = pillButtons.some((btn) => btn.dataset.key === selectedKey);
    pillButtons.forEach((btn, index) => {
      const isSelected = btn.dataset.key === selectedKey;
      setAttr(btn, "aria-checked", String(isSelected));
      setAttr(btn, "aria-busy", String(btn.dataset.key === busyKey));
      const tabIndex = isSelected || (!anySelected && index === 0) ? 0 : -1;
      if (btn.tabIndex !== tabIndex) btn.tabIndex = tabIndex;
      if (btn.disabled !== disabled) btn.disabled = disabled;
    });
  }

  /** Builds an empty select for a large tab; syncSelect fills and updates it. */
  function buildSelect(): void {
    const select = document.createElement("select");
    select.className = "field__select";
    select.setAttribute("aria-label", PLAYER_TEXT.voiceGroups[activeTab]);
    select.addEventListener("change", () => onSelect(select.value));
    pillButtons = [];
    voiceSelect = select;
    panel.replaceChildren(select);
  }

  return {
    el,
    set(selectedKey, disabled, busyKey, voices, retiredNotice) {
      const selectedChanged = selectedKey !== lastSelectedKey;
      lastSelectedKey = selectedKey;
      if (selectedChanged) {
        const match = voices.find((v) => v.key === selectedKey);
        if (match) activeTab = match.group;
      }
      lastSnapshot = { selectedKey, disabled, busyKey, voices, retiredNotice };
      renderCurrent();
    },
  };
}

function setAttr(element: Element, name: string, value: string): void {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}
