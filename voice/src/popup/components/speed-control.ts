export interface SpeedOption {
  value: number;
  label: string;
}

export interface SpeedControl {
  el: HTMLElement;
  set(selected: number, disabled: boolean): void;
}

/**
 * A segmented single-select across the popup width: one radiogroup, roving tab stop, arrow keys
 * move and select, each segment at least 44 px tall.
 */
export function createSpeedControl(label: string, options: SpeedOption[], onSelect: (value: number) => void): SpeedControl {
  const el = document.createElement("div");
  el.className = "segmented";
  el.setAttribute("role", "radiogroup");
  el.setAttribute("aria-label", label);

  const segments = options.map((option) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "segmented__option";
    button.setAttribute("role", "radio");
    button.dataset.value = String(option.value);
    button.textContent = option.label;
    button.addEventListener("click", () => onSelect(option.value));
    el.append(button);
    return button;
  });

  el.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = segments.indexOf(document.activeElement as HTMLButtonElement);
    const next = segments[Math.min(segments.length - 1, Math.max(0, index + step))];
    next.focus();
    onSelect(Number(next.dataset.value));
  });

  return {
    el,
    set(selected, disabled) {
      for (const segment of segments) {
        const isSelected = Number(segment.dataset.value) === selected;
        segment.setAttribute("aria-checked", String(isSelected));
        segment.tabIndex = isSelected ? 0 : -1;
        segment.disabled = disabled;
      }
    },
  };
}
