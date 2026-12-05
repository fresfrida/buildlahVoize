import React, { useRef, useState } from "react";
import { CheckIcon, PlayIcon, WaveLogoIcon } from "./Icons";

interface HeroAndInputProps {
  url: string;
  onUrlChange: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  isBusy: boolean;
}

export const HeroAndInput: React.FC<HeroAndInputProps> = ({
  url,
  onUrlChange,
  onSubmit,
  isBusy,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [emptyHint, setEmptyHint] = useState(false);

  const handleFormSubmit = (e: React.FormEvent) => {
    if (url.trim().length === 0) {
      e.preventDefault();
      setEmptyHint(true);
      inputRef.current?.focus();
      return;
    }
    setEmptyHint(false);
    onSubmit(e);
  };

  return (
    <section className="hero-section">
      <div className="hero-inner">
        <p className="hero-eyebrow">
          <WaveLogoIcon size={14} className="hero-eyebrow-icon" />
          <span>A little less screen. A little more listening.</span>
        </p>
        <h1 className="hero-title">
          Turn any article
          <br />
          into <em className="hero-title-italic">listening.</em>
        </h1>
        <p className="hero-subtitle">
          Paste a link. Listen in the article&apos;s language — or translate on the fly.
        </p>
      </div>

      <form className="url-form" onSubmit={handleFormSubmit} noValidate>
        <div className="url-input-card">
          <label htmlFor="voize-url-input" className="sr-only">
            Article, PDF, or Google Doc URL
          </label>
          <input
            ref={inputRef}
            id="voize-url-input"
            type="url"
            className="url-input"
            placeholder="Paste an article, PDF, or Google Doc link here"
            value={url}
            onChange={(e) => {
              if (emptyHint && e.target.value.trim().length > 0) {
                setEmptyHint(false);
              }
              onUrlChange(e.target.value);
            }}
            autoComplete="url"
            inputMode="url"
          />
          <button
            type="submit"
            className="url-submit-btn"
            disabled={isBusy}
          >
            <PlayIcon size={14} />
            <span>{isBusy ? "Loading…" : "Read aloud"}</span>
          </button>
        </div>

        {emptyHint && (
          <p className="url-empty-hint" role="status" aria-live="polite">
            Paste a link to listen
          </p>
        )}

        <ul className="capability-pills" aria-label="Supported sources">
          <li className="capability-pill">
            <CheckIcon size={11} className="capability-check" />
            <span>Articles</span>
          </li>
          <li className="capability-dot" aria-hidden="true">·</li>
          <li className="capability-pill">Telegram / WhatsApp / Gmail</li>
          <li className="capability-dot" aria-hidden="true">·</li>
          <li className="capability-pill">Google Docs &amp; PDFs</li>
          <li className="capability-dot" aria-hidden="true">·</li>
          <li className="capability-pill">Safari-ready</li>
        </ul>
      </form>
    </section>
  );
};
