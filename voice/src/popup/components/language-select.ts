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
      select.replaceChildren(
        ...options.map((option) => {
          const optionEl = document.createElement("option");
          optionEl.value = option.value;
          optionEl.textContent = option.label;
          return optionEl;
        }),
      );
      select.value = value;
      select.disabled = disabled;
    },
  };
}
