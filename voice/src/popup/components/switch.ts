export interface Switch {
  el: HTMLButtonElement;
  set(checked: boolean, stateText: string): void;
}

/** An on/off switch: a button with role="switch", labelled, at least 44 px tall. */
export function createSwitch(label: string, onToggle: (checked: boolean) => void): Switch {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "switch";
  el.setAttribute("role", "switch");
  el.setAttribute("aria-label", label);
  const track = document.createElement("span");
  track.className = "switch__track";
  track.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.className = "switch__text";
  text.setAttribute("aria-hidden", "true");
  el.append(track, text);
  let checked = false;
  el.addEventListener("click", () => onToggle(!checked));
  return {
    el,
    set(next, stateText) {
      checked = next;
      el.setAttribute("aria-checked", String(next));
      text.textContent = stateText;
    },
  };
}
