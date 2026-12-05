import React from "react";
import { TextSentence } from "../audio/chunks";

interface TranscriptViewerProps {
  sentences: TextSentence[];
  activeIndex: number;
  mode: "full" | "summary" | null;
  onSentenceClick: (index: number) => void;
}

export const TranscriptViewer: React.FC<TranscriptViewerProps> = ({
  sentences,
  activeIndex,
  mode,
  onSentenceClick,
}) => {
  if (sentences.length === 0) {
    return (
      <section className="transcript-section" aria-label="Article transcript">
        <div className="transcript-idle">
          <div className="editorial-mark" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <h3 className="transcript-idle-title">A good read, without the reading.</h3>
          <p className="transcript-idle-sub">
            Your article — or Gemini summary — will appear here.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="transcript-section" aria-label="Article transcript">
      <div className="transcript-reader">
        {mode === "summary" && (
          <p className="transcript-eyebrow">GEMINI 3.5 FLASH AUDIO SUMMARY</p>
        )}
        <div className="transcript-body">
          {sentences.map((sentence, idx) => {
            const isActive = idx === activeIndex;
            return (
              <React.Fragment key={sentence.index}>
                <button
                  type="button"
                  className={`transcript-sentence${isActive ? " is-active" : ""}`}
                  onClick={() => onSentenceClick(idx)}
                >
                  {sentence.text}
                </button>{" "}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </section>
  );
};
