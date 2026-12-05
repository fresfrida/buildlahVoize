export interface SelectOption {
  value: string;
  label: string;
}

export interface LanguageSelect {
  el: HTMLElement;
  set(options: SelectOption[], value: string, disabled: boolean): void;
}

/** Labelled native select (keyboard and screen-reader friendly by default). */
export function createLanguageSelect(label: string, onChange: (value: string) => void): LanguageSelect {
  const el = document.createElement("div");
  el.className = "field";
  const id = "language-select";
  const labelEl = document.createElement("label");
  labelEl.className = "field__label";
  labelEl.htmlFor = id;
  labelEl.textContent = label;
  const select = document.createElement("select");
  select.id = id;
  select.className = "field__select";
  select.addEventListener("change", () => onChange(select.value));
  el.append(labelEl, select);
  return {
    el,
    set(options, value, disabled) {
      syncSelect(select, options, value, disabled);
    },
  };
}

/**
 * Updates a native select in place. Options are rebuilt only when the list itself changed, and a
 * select the user is using (focused, maybe with its dropdown open) is never touched, so a render
 * cannot close the dropdown or undo a choice in progress.
 */
export function syncSelect(select: HTMLSelectElement, options: readonly SelectOption[], value: string, disabled: boolean): void {
  if (document.activeElement === select && !disabled) {
    // Applied when the user leaves the select instead.
    if (!listening.has(select)) {
      listening.add(select);
      select.addEventListener("blur", () => applyDeferred(select));
    }
    deferred.set(select, { options, value, disabled });
    return;
  }
  deferred.delete(select);
  const signature = options.map((option) => `${option.value}\u0000${option.label}`).join("\u0001");
  if (select.dataset.signature !== signature) {
    select.replaceChildren(
      ...options.map((option) => {
        const optionEl = document.createElement("option");
        optionEl.value = option.value;
        optionEl.textContent = option.label;
        return optionEl;
      }),
    );
    select.dataset.signature = signature;
  }
  if (select.value !== value) select.value = value;
  if (select.disabled !== disabled) select.disabled = disabled;
}

const listening = new WeakSet<HTMLSelectElement>();
const deferred = new Map<HTMLSelectElement, { options: readonly SelectOption[]; value: string; disabled: boolean }>();

function applyDeferred(select: HTMLSelectElement): void {
  const latest = deferred.get(select);
  if (latest) syncSelect(select, latest.options, latest.value, latest.disabled);
}
