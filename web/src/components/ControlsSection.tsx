import React, { useEffect, useRef, useState } from "react";
import {
  formatDetectedLanguage,
  LANGUAGE_ORDER,
  LANGUAGES,
  SupportedLanguage,
  TargetLanguageOption,
} from "../config/languages";
import {
  getVoiceById,
  VOICE_GROUPS,
  VoiceGroup,
  VoiceOption,
} from "../config/voices";
import { TranslationEngine } from "../providers/translate";
import { ChevronDownIcon } from "./Icons";

interface ControlsSectionProps {
  voices: VoiceOption[];
  detectedLanguage: SupportedLanguage | null;
  targetLanguage: TargetLanguageOption;
  onTargetLanguageChange: (target: TargetLanguageOption) => void;
  translationEngine: TranslationEngine;
  selectedVoice: string;
  switchingVoice: string | null;
  retiredVoiceNotice: string | null;
  onVoiceSelect: (voiceId: string) => void;
  disabled?: boolean;
  mode?: "full" | "summary" | null;
}

export const ControlsSection: React.FC<ControlsSectionProps> = ({
  voices,
  detectedLanguage,
  targetLanguage,
  onTargetLanguageChange,
  translationEngine,
  selectedVoice,
  switchingVoice,
  retiredVoiceNotice,
  onVoiceSelect,
  disabled = false,
  mode = null,
}) => {
  const activeVoices = voices.filter((v) => !v.deprecated);
  const currentVoice = getVoiceById(activeVoices, selectedVoice);

  const [activeTab, setActiveTab] = useState<VoiceGroup>(currentVoice.group);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    setActiveTab(currentVoice.group);
  }, [currentVoice.id, currentVoice.group]);

  const tabVoices = activeVoices.filter((v) => v.group === activeTab);
  const hasOverflow = tabVoices.length > 6;
  const visibleChips = hasOverflow ? tabVoices.slice(0, 4) : tabVoices;
  const activeGroupMeta =
    VOICE_GROUPS.find((g) => g.key === activeTab) ?? VOICE_GROUPS[0];

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    let next: number | null = null;
    if (e.key === "ArrowRight") {
      next = (idx + 1) % VOICE_GROUPS.length;
    } else if (e.key === "ArrowLeft") {
      next = (idx - 1 + VOICE_GROUPS.length) % VOICE_GROUPS.length;
    }
    if (next !== null) {
      e.preventDefault();
      setActiveTab(VOICE_GROUPS[next].key);
      tabRefs.current[next]?.focus();
    }
  };

  const handleChipKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    const total = visibleChips.length;
    if (total === 0) return;
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIndex = (index + 1) % total;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIndex = (index - 1 + total) % total;
    }
    if (nextIndex !== null) {
      e.preventDefault();
      const targetVoice = visibleChips[nextIndex];
      onVoiceSelect(targetVoice.id);
      chipRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <section className="controls-section" aria-label="Language and voice settings">
      <div className="language-bar">
        <div className="detected-lang">
          <span className="control-label">{mode === "summary" ? "Summary in:" : "Detected:"}</span>{" "}
          <span className="detected-lang-value">
            {formatDetectedLanguage(detectedLanguage)}
          </span>
        </div>

        <div className="translate-control">
          <label htmlFor="translate-to-select" className="control-label">
            Translate to
          </label>
          <div className="select-wrap">
            <select
              id="translate-to-select"
              className="translate-select"
              value={targetLanguage}
              disabled={disabled}
              onChange={(e) =>
                onTargetLanguageChange(e.target.value as TargetLanguageOption)
              }
            >
              <option value="original">Original</option>
              {LANGUAGE_ORDER.map((code) => (
                <option key={code} value={code}>
                  {LANGUAGES[code].selectLabel}
                </option>
              ))}
            </select>
            <ChevronDownIcon size={14} className="select-chevron" />
          </div>

          {targetLanguage === "original" ? (
            <span className="engine-pill engine-pill-original">Original audio</span>
          ) : translationEngine === "on-device" ? (
            <span className="engine-pill engine-pill-free">Chrome AI · Free</span>
          ) : translationEngine === "gemini" ? (
            <span className="engine-pill engine-pill-gemini">Gemini 3.5 Flash</span>
          ) : null}
        </div>
      </div>

      <div className="voice-picker">
        <div className="voice-picker-top">
          <span className="voice-picker-label">Voice</span>
          <div
            className="voice-tablist"
            role="tablist"
            aria-label="Voice categories"
          >
            {VOICE_GROUPS.map((group, idx) => {
              const isSelectedTab = activeTab === group.key;
              return (
                <button
                  key={group.key}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`voice-tab-${group.key}`}
                  aria-selected={isSelectedTab}
                  aria-controls={`voice-panel-${group.key}`}
                  tabIndex={isSelectedTab ? 0 : -1}
                  className={`voice-tab${isSelectedTab ? " is-active" : ""}`}
                  onClick={() => setActiveTab(group.key)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                >
                  {group.label}
                </button>
              );
            })}
          </div>
        </div>

        <div
          id={`voice-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`voice-tab-${activeTab}`}
          className="voice-tabpanel"
        >
          <div
            className="voice-chips"
            role="radiogroup"
            aria-label={`${activeGroupMeta.label} voices`}
          >
            {visibleChips.map((voice, idx) => {
              const isSelected = selectedVoice === voice.id;
              const isSwitching = switchingVoice === voice.id;
              return (
                <button
                  key={voice.id}
                  ref={(el) => {
                    chipRefs.current[idx] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  tabIndex={isSelected || (idx === 0 && !visibleChips.some((v) => v.id === selectedVoice)) ? 0 : -1}
                  title={voice.tagline}
                  disabled={disabled}
                  className={`voice-chip${isSelected ? " is-selected" : ""}`}
                  onClick={() => onVoiceSelect(voice.id)}
                  onKeyDown={(e) => handleChipKeyDown(e, idx)}
                >
                  <span>{voice.label}</span>
                  {isSwitching && (
                    <span className="chip-spinner" aria-hidden="true" />
                  )}
                </button>
              );
            })}

            {hasOverflow && (
              <div className="select-wrap">
                <select
                  aria-label={`All ${activeGroupMeta.label} voices`}
                  className="voice-overflow-select"
                  value={tabVoices.some((v) => v.id === selectedVoice) ? selectedVoice : ""}
                  disabled={disabled}
                  onChange={(e) => {
                    if (e.target.value) onVoiceSelect(e.target.value);
                  }}
                >
                  <option value="" disabled>
                    All {activeGroupMeta.label} voices ({tabVoices.length})
                  </option>
                  {tabVoices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon size={14} className="select-chevron" />
              </div>
            )}
          </div>
        </div>

        <p className="voice-tagline" aria-live="polite">
          {retiredVoiceNotice ? (
            <span>{retiredVoiceNotice}</span>
          ) : (
            <>
              <strong>{currentVoice.label}</strong> · {currentVoice.tagline}
            </>
          )}
        </p>
      </div>
    </section>
  );
};
