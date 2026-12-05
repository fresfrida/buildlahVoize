import { PLAYER_TEXT } from "../../ui/tokens";
import { ICONS } from "./icons";

export interface SummaryNotice {
  el: HTMLElement;
  set(visible: boolean): void;
}

/** Calm warm amber-cream banner shown when full DOM extraction is blocked and Gemini summarizes instead. */
export function createSummaryNotice(): SummaryNotice {
  const el = document.createElement("div");
  el.className = "summary-notice";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.hidden = true;

  const icon = document.createElement("span");
  icon.className = "summary-notice__icon";
  icon.innerHTML = ICONS.info;

  const text = document.createElement("p");
  text.className = "summary-notice__text";
  const lead = document.createElement("strong");
  lead.textContent = PLAYER_TEXT.summaryNoticeLead;
  text.append(lead, ` ${PLAYER_TEXT.summaryNoticeBody}`);

  el.append(icon, text);
  return {
    el,
    set(visible) {
      el.hidden = !visible;
    },
  };
}
