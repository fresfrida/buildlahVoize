import { ICONS, type IconName } from "./icons";

export interface IconButton {
  el: HTMLButtonElement;
  set(icon: IconName, label: string, disabled: boolean): void;
}

/** A round icon-only button with an accessible label. */
export function createIconButton(variant: "primary" | "secondary", onClick: () => void): IconButton {
  const el = document.createElement("button");
  el.type = "button";
  el.className = `icon-button icon-button--${variant}`;
  el.addEventListener("click", onClick);
  let shown: IconName | null = null;
  return {
    el,
    set(icon, label, disabled) {
      if (icon !== shown) {
        el.innerHTML = ICONS[icon];
        shown = icon;
      }
      el.setAttribute("aria-label", label);
      el.title = label;
      el.disabled = disabled;
    },
  };
}
