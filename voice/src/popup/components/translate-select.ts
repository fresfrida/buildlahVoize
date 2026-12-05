import type { TargetLanguage, TranslationEngine } from "../../shared/types";
import { PLAYER_TEXT } from "../../ui/tokens";
import type { SelectOption } from "./language-select";

export interface TranslateSelect {
  el: HTMLElement;
  set(
    options: SelectOption[],
    value: TargetLanguage,
    engine: TranslationEngine | undefined,
    disabled: boolean,
  ): void;
}

/** Target language select + right-aligned inline capability pill (On-device · Free vs Gemini). */
export function createTranslateSelect(
  label: string,
  onChange: (value: TargetLanguage) => void,
): TranslateSelect {
  const el = document.createElement("div");
  el.className = "translate-field";

  const row = document.createElement("div");
  row.className = "field";

  const id = "translate-select";
  const labelEl = document.createElement("label");
  labelEl.className = "field__label";
  labelEl.htmlFor = id;
  labelEl.textContent = label;

  const select = document.createElement("select");
  select.id = id;
  select.className = "field__select";
  select.addEventListener("change", () => onChange(select.value as TargetLanguage));

  row.append(labelEl, select);

  const meta = document.createElement("div");
  meta.className = "translate-field__meta";
  const pill = document.createElement("span");
  pill.className = "engine-pill";
  meta.append(pill);

  el.append(row, meta);

  return {
    el,
    set(options, value, engine, disabled) {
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

      if (value === "original") {
        pill.textContent = PLAYER_TEXT.enginePills.original;
        pill.dataset.engine = "original";
        pill.hidden = false;
      } else if (engine === "on-device") {
        pill.textContent = PLAYER_TEXT.enginePills.onDevice;
        pill.dataset.engine = "on-device";
        pill.hidden = false;
      } else if (engine === "gemini") {
        pill.textContent = PLAYER_TEXT.enginePills.gemini;
        pill.dataset.engine = "gemini";
        pill.hidden = false;
      } else {
        pill.hidden = true;
      }
    },
  };
}
