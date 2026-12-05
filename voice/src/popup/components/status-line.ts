export interface StatusLine {
  el: HTMLElement;
  /** progress null = indeterminate. */
  set(progress: number | null, text: string, tone: "normal" | "working" | "speaking" | "danger"): void;
}

/** Progress bar plus a short status text. */
export function createStatusLine(progressLabel: string): StatusLine {
  const el = document.createElement("div");
  el.className = "status-line";
  const bar = document.createElement("div");
  bar.className = "progress";
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-label", progressLabel);
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  const fill = document.createElement("div");
  fill.className = "progress__fill";
  bar.append(fill);
  const text = document.createElement("p");
  text.className = "status-line__text";
  text.setAttribute("role", "status");
  el.append(bar, text);
  return {
    el,
    set(progress, message, tone) {
      const indeterminate = progress === null;
      bar.classList.toggle("progress--indeterminate", indeterminate);
      bar.dataset.tone = tone;
      if (indeterminate) {
        bar.removeAttribute("aria-valuenow");
        fill.style.removeProperty("width");
      } else {
        const percent = Math.round(Math.min(1, Math.max(0, progress)) * 100);
        bar.setAttribute("aria-valuenow", String(percent));
        fill.style.width = `${percent}%`;
      }
      text.textContent = message;
      text.dataset.tone = tone;
    },
  };
}
