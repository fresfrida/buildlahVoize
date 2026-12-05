import React, { useRef } from "react";
import { getLanguageMeta, SupportedLanguage } from "../config/languages";
import { PlaybackSpeed, SPEED_OPTIONS, VoiceOption } from "../config/voices";
import {
  Forward15Icon,
  HeadphonesIcon,
  InfoIcon,
  PauseIcon,
  PlayIcon,
  Rewind15Icon,
  StopIcon,
  VolumeIcon,
  VolumeMutedIcon,
} from "./Icons";
import { SHOW_EXTENSION_HINT_EVENT } from "./ExtensionBand";

export type PlayerStatus =
  | "idle"
  | "ready"
  | "working"
  | "translating"
  | "playing"
  | "paused"
  | "ended"
  | "error";

interface PlayerCardProps {
  title: string;
  sourceUrl: string;
  mode: "full" | "summary" | null;
  status: PlayerStatus;
  translatingTo: SupportedLanguage | null;
  activeVoice: VoiceOption;
  switchingVoiceLabel: string | null;
  errorMessage: string | null;
  noticeMessage: string | null;
  elapsedSec: number;
  totalSec: number;
  isMuted: boolean;
  speed: PlaybackSpeed;
  hasContent: boolean;
  onTogglePlayPause: () => void;
  onStop: () => void;
  onRewind15: () => void;
  onForward15: () => void;
  onSeekFraction: (fraction: number) => void;
  onToggleMute: () => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
}

const WAVEFORM_HEIGHTS = [
  24, 38, 52, 34, 68, 84, 46, 62, 92, 54, 40, 74,
  88, 50, 32, 66, 94, 72, 44, 58, 82, 48, 36, 70,
  96, 64, 42, 76, 86, 52, 34, 60, 90, 68, 46, 78,
  56, 38, 72, 84, 48, 62, 40, 54, 32, 46, 36, 26,
];

function formatTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

function getStatusMeta(
  status: PlayerStatus,
  mode: "full" | "summary" | null,
  translatingTo: SupportedLanguage | null,
  switchingVoiceLabel: string | null,
  errorMessage: string | null
): { label: string; tone: "muted" | "working" | "speaking" | "danger" } {
  if (switchingVoiceLabel && status === "playing") {
    return { label: `Switching to ${switchingVoiceLabel}…`, tone: "working" };
  }
  switch (status) {
    case "idle":
      return { label: "Nothing queued", tone: "muted" };
    case "ready":
      return { label: "Ready", tone: "muted" };
    case "working":
      return { label: "Getting page ready…", tone: "working" };
    case "translating": {
      const langName = translatingTo ? getLanguageMeta(translatingTo).englishName : "target language";
      return { label: `Translating to ${langName}…`, tone: "working" };
    }
    case "playing":
      if (mode === "summary") {
        return { label: "Summary mode", tone: "working" };
      }
      return { label: "Speaking", tone: "speaking" };
    case "paused":
      return { label: "Paused", tone: "muted" };
    case "ended":
      return { label: "Finished", tone: "speaking" };
    case "error":
      return {
        label: errorMessage || "Could not load link — check URL or try extension",
        tone: "danger",
      };
  }
}

function siteName(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return "This site";
  }
}

function showExtensionInstall(): void {
  document.getElementById("extension-band")?.scrollIntoView({ behavior: "smooth", block: "center" });
  window.dispatchEvent(new Event(SHOW_EXTENSION_HINT_EVENT));
}

export const PlayerCard: React.FC<PlayerCardProps> = ({
  title,
  sourceUrl,
  mode,
  status,
  translatingTo,
  activeVoice,
  switchingVoiceLabel,
  errorMessage,
  noticeMessage,
  elapsedSec,
  totalSec,
  isMuted,
  speed,
  hasContent,
  onTogglePlayPause,
  onStop,
  onRewind15,
  onForward15,
  onSeekFraction,
  onToggleMute,
  onSpeedChange,
}) => {
  const speedRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const isWorking = status === "working" || status === "translating";
  const isPlaying = status === "playing";
  const statusMeta = getStatusMeta(
    status,
    mode,
    translatingTo,
    switchingVoiceLabel,
    errorMessage
  );

  const progressFraction =
    status === "ended"
      ? 1
      : totalSec > 0
      ? Math.max(0, Math.min(1, elapsedSec / totalSec))
      : 0;
  const activeBars = Math.round(progressFraction * WAVEFORM_HEIGHTS.length);

  const handleSpeedKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      next = (idx + 1) % SPEED_OPTIONS.length;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      next = (idx - 1 + SPEED_OPTIONS.length) % SPEED_OPTIONS.length;
    }
    if (next !== null) {
      e.preventDefault();
      onSpeedChange(SPEED_OPTIONS[next]);
      speedRefs.current[next]?.focus();
    }
  };

  const attributionCopy =
    mode === "summary"
      ? `summarized by Gemini 3.5 Flash · voiced by ${activeVoice.providerLabel} · ${activeVoice.label}`
      : `voiced by ${activeVoice.providerLabel} · ${activeVoice.label}`;

  return (
    <section className="player-section" aria-label="Audio player">
      <div className="player-card">
        <div className="player-header">
          <div className="player-title-wrap">
            <HeadphonesIcon size={18} className="player-headphones-icon" />
            <h2 className="player-title">
              {title || "Your next listen"}
            </h2>
          </div>

          <div
            className={`player-status status-${statusMeta.tone}`}
            aria-live="polite"
          >
            <span className="status-dot" aria-hidden="true" />
            <span>{statusMeta.label}</span>
          </div>
        </div>

        {mode === "summary" && status !== "error" && (
          <div className="summary-banner" role="status" aria-live="polite">
            <InfoIcon size={14} className="summary-banner-icon" />
            <div className="summary-banner-body">
              <p className="summary-banner-text">
                <strong>{siteName(sourceUrl)} blocks our server</strong>, so here is a Gemini summary instead. To hear every word, please install the Voize extension. It reads the page right in your browser.
              </p>
              <button type="button" className="summary-banner-btn" onClick={showExtensionInstall}>
                Install the extension
              </button>
            </div>
          </div>
        )}

        {noticeMessage && status !== "error" && (
          <p className="player-notice" role="status" aria-live="polite">
            {noticeMessage}
          </p>
        )}

        <div className="waveform-row">
          <button
            type="button"
            className={`play-circle-btn${isPlaying ? " is-active" : ""}`}
            onClick={onTogglePlayPause}
            disabled={!hasContent || isWorking}
            aria-label={isPlaying ? "Pause audio" : "Play audio"}
          >
            {isPlaying ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
          </button>

          <div className="waveform-track-wrap">
            <div
              className={`waveform-bars${isWorking ? " is-working" : ""}`}
              role="group"
              aria-label="Audio progress waveform"
            >
              {WAVEFORM_HEIGHTS.map((heightPct, i) => {
                const isPlayed = !isWorking && i < activeBars;
                return (
                  <button
                    key={i}
                    type="button"
                    className={`waveform-bar-btn${isPlayed ? " is-played" : ""}`}
                    style={{ ["--bar-delay" as string]: `${(i % 12) * 80}ms` }}
                    disabled={!hasContent || isWorking}
                    aria-label={`Jump to ${Math.round((i / WAVEFORM_HEIGHTS.length) * 100)}%`}
                    onClick={() =>
                      onSeekFraction(i / WAVEFORM_HEIGHTS.length)
                    }
                  >
                    <span
                      className="waveform-bar-fill"
                      style={{ height: `${heightPct}%` }}
                    />
                  </button>
                );
              })}
            </div>

            <div className="waveform-times">
              <span>{formatTime(elapsedSec)}</span>
              <span>{formatTime(totalSec)}</span>
            </div>
          </div>
        </div>

        <div className="transport-row">
          <div className="transport-left">
            <button
              type="button"
              className="icon-btn"
              onClick={onRewind15}
              disabled={!hasContent || isWorking}
              aria-label="Rewind 15 seconds"
              title="Rewind 15s"
            >
              <Rewind15Icon size={18} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onForward15}
              disabled={!hasContent || isWorking}
              aria-label="Forward 15 seconds"
              title="Forward 15s"
            >
              <Forward15Icon size={18} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onStop}
              disabled={!hasContent || (status === "idle" && elapsedSec === 0)}
              aria-label="Stop playback"
              title="Stop"
            >
              <StopIcon size={14} />
            </button>
          </div>

          <div className="transport-right">
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleMute}
              aria-label={isMuted ? "Unmute" : "Mute"}
              title={isMuted ? "Unmute" : "Mute"}
            >
              {isMuted ? <VolumeMutedIcon size={18} /> : <VolumeIcon size={18} />}
            </button>

            <div
              className="speed-group"
              role="radiogroup"
              aria-label="Playback speed"
            >
              {SPEED_OPTIONS.map((opt, idx) => {
                const isSelected = speed === opt;
                return (
                  <button
                    key={opt}
                    ref={(el) => {
                      speedRefs.current[idx] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={isSelected ? 0 : -1}
                    className={`speed-btn${isSelected ? " is-selected" : ""}`}
                    onClick={() => onSpeedChange(opt)}
                    onKeyDown={(e) => handleSpeedKeyDown(e, idx)}
                  >
                    {opt}×
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <p className="player-attribution">{attributionCopy}</p>
      </div>
    </section>
  );
};
