import React, { useCallback, useEffect, useRef, useState } from "react";
import { splitIntoSentences, TextSentence } from "./audio/chunks";
import { VoizeAudioPlayer } from "./audio/player";
import { ControlsSection } from "./components/ControlsSection";
import { ExtensionBand } from "./components/ExtensionBand";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { HeroAndInput } from "./components/HeroAndInput";
import { PlayerCard, PlayerStatus } from "./components/PlayerCard";
import { TranscriptViewer } from "./components/TranscriptViewer";
import { SupportedLanguage, TargetLanguageOption } from "./config/languages";
import {
  DEFAULT_VOICES,
  getVoiceById,
  PlaybackSpeed,
  resolvePersistedVoice,
  VOICE_STORAGE_KEY,
  VoiceOption,
} from "./config/voices";
import { HybridTranslateProvider, TranslationEngine } from "./providers/translate";

interface ReadUrlResponse {
  mode: "full" | "summary";
  summaryReason?: string;
  title: string;
  text: string;
  language: SupportedLanguage;
  error?: string;
}

const translateProvider = new HybridTranslateProvider();

function readSavedVoiceId(): string | null {
  try {
    return window.localStorage.getItem(VOICE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeSavedVoiceId(id: string): void {
  try {
    window.localStorage.setItem(VOICE_STORAGE_KEY, id);
  } catch {
    // Ignore storage errors in private contexts
  }
}

export const App: React.FC = () => {
  const [voices, setVoices] = useState<VoiceOption[]>(DEFAULT_VOICES);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"full" | "summary" | null>(null);
  const [status, setStatus] = useState<PlayerStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  const [detectedLanguage, setDetectedLanguage] = useState<SupportedLanguage | null>(null);
  const [targetLanguage, setTargetLanguage] = useState<TargetLanguageOption>("original");
  const [translatingTo, setTranslatingTo] = useState<SupportedLanguage | null>(null);
  const [translationEngine, setTranslationEngine] = useState<TranslationEngine>("none");

  const [selectedVoice, setSelectedVoice] = useState<string>(() => {
    const resolved = resolvePersistedVoice(DEFAULT_VOICES, readSavedVoiceId());
    return resolved.voice.id;
  });
  const [retiredVoiceNotice, setRetiredVoiceNotice] = useState<string | null>(null);
  const [switchingVoice, setSwitchingVoice] = useState<string | null>(null);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [isMuted, setIsMuted] = useState(false);

  // Keep untranslated source text/language strictly separate from translated text
  const [originalText, setOriginalText] = useState("");
  const [originalLanguage, setOriginalLanguage] = useState<SupportedLanguage | null>(null);
  const [sentences, setSentences] = useState<TextSentence[]>([]);
  const [activeSentenceIndex, setActiveSentenceIndex] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [totalSec, setTotalSec] = useState(0);

  const playerRef = useRef<VoizeAudioPlayer | null>(null);
  const statusRef = useRef<PlayerStatus>(status);
  statusRef.current = status;

  const activeSentenceRef = useRef<number>(activeSentenceIndex);
  activeSentenceRef.current = activeSentenceIndex;

  const selectedVoiceRef = useRef<string>(selectedVoice);
  selectedVoiceRef.current = selectedVoice;

  const switchTimerRef = useRef<number | null>(null);
  const requestAbortRef = useRef<AbortController | null>(null);

  if (!playerRef.current) {
    playerRef.current = new VoizeAudioPlayer({
      onSentenceChange: (idx) => {
        setActiveSentenceIndex(idx);
      },
      onPlaybackStarted: () => {
        setSwitchingVoice(null);
        if (switchTimerRef.current !== null) {
          window.clearTimeout(switchTimerRef.current);
          switchTimerRef.current = null;
        }
      },
      onProgressChange: (elapsed, total) => {
        setElapsedSec(elapsed);
        setTotalSec(total);
      },
      onEnded: () => {
        setStatus("ended");
        setSwitchingVoice(null);
      },
      onError: (msg) => {
        setStatus("error");
        setErrorMessage(msg);
        setSwitchingVoice(null);
      },
      onNotice: (msg) => {
        setNoticeMessage(msg);
      },
    });
  }

  useEffect(() => {
    let active = true;
    fetch("/api/voices")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { voices?: VoiceOption[] } | null) => {
        if (!active || !data?.voices?.length) return;
        setVoices(data.voices);
        const resolved = resolvePersistedVoice(data.voices, readSavedVoiceId());
        setSelectedVoice(resolved.voice.id);
        selectedVoiceRef.current = resolved.voice.id;
        playerRef.current?.setVoice(resolved.voice.id);
        if (resolved.fallbackNotice) {
          setRetiredVoiceNotice(resolved.fallbackNotice);
          writeSavedVoiceId(resolved.voice.id);
        }
      })
      .catch(() => {
        // Offline / fallback uses DEFAULT_VOICES seamlessly
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const player = playerRef.current;
    return () => {
      requestAbortRef.current?.abort();
      if (switchTimerRef.current !== null) {
        window.clearTimeout(switchTimerRef.current);
      }
      player?.dispose();
    };
  }, []);

  const startReadingText = useCallback(
    async (textToRead: string, lang: SupportedLanguage, fromSentence = 0) => {
      const player = playerRef.current;
      if (!player) return;

      const chunks = splitIntoSentences(textToRead);
      setSentences(chunks);
      if (chunks.length === 0) {
        setStatus("error");
        setErrorMessage("No readable text found");
        return;
      }

      const clampedStart = Math.max(0, Math.min(fromSentence, chunks.length - 1));
      player.setVoice(selectedVoiceRef.current);
      player.load(chunks, lang);
      setStatus("playing");
      await player.playFrom(clampedStart);
    },
    []
  );

  const handleSubmitUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) return;

    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;

    playerRef.current?.stop();
    setErrorMessage(null);
    setNoticeMessage(null);
    setStatus("working");
    document.querySelector(".player-section")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    setTitle(trimmed);
    setMode(null);
    setSentences([]);
    setOriginalText("");
    setOriginalLanguage(null);
    setElapsedSec(0);
    setTotalSec(0);

    try {
      // Fetch original-language extraction/summary so switching back to Original always preserves source text
      const res = await fetch("/api/read-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
        signal: controller.signal,
      });

      const data = (await res.json()) as ReadUrlResponse;
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      setTitle(data.title || trimmed);
      setMode(data.mode);
      setOriginalText(data.text);
      setOriginalLanguage(data.language);
      setDetectedLanguage(data.language);

      let textToPlay = data.text;
      let langToPlay: SupportedLanguage = data.language;

      if (targetLanguage !== "original" && targetLanguage !== data.language) {
        setStatus("translating");
        setTranslatingTo(targetLanguage);
        const translated = await translateProvider.translate(
          data.text,
          data.language,
          targetLanguage,
          controller.signal
        );
        textToPlay = translated.translatedText;
        langToPlay = targetLanguage;
        setTranslationEngine(translated.engine);
      } else {
        setTranslationEngine("none");
      }

      setTranslatingTo(null);
      await startReadingText(textToPlay, langToPlay, 0);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setTranslatingTo(null);
      setStatus("error");
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Could not load link — check URL or try extension"
      );
    }
  };

  const handleTargetLanguageChange = async (nextTarget: TargetLanguageOption) => {
    setTargetLanguage(nextTarget);
    if (!originalText) {
      setTranslationEngine("none");
      return;
    }

    const wasPlaying = statusRef.current === "playing" || statusRef.current === "paused";
    const resumeIdx = activeSentenceRef.current;

    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;

    const origLang = originalLanguage ?? detectedLanguage ?? "en";

    if (nextTarget === "original" || nextTarget === origLang) {
      setTranslationEngine("none");
      setTranslatingTo(null);
      const chunks = splitIntoSentences(originalText);
      setSentences(chunks);
      playerRef.current?.load(chunks, origLang);
      if (wasPlaying) {
        setStatus("playing");
        await playerRef.current?.playFrom(Math.min(resumeIdx, Math.max(0, chunks.length - 1)));
      } else {
        setStatus("ready");
      }
      return;
    }

    try {
      playerRef.current?.stop();
      setStatus("translating");
      setTranslatingTo(nextTarget);
      const result = await translateProvider.translate(
        originalText,
        origLang,
        nextTarget,
        controller.signal
      );
      setTranslationEngine(result.engine);
      setTranslatingTo(null);

      const chunks = splitIntoSentences(result.translatedText);
      setSentences(chunks);
      playerRef.current?.load(chunks, nextTarget);
      if (wasPlaying) {
        setStatus("playing");
        await playerRef.current?.playFrom(Math.min(resumeIdx, Math.max(0, chunks.length - 1)));
      } else {
        setStatus("ready");
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setTranslatingTo(null);
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : "Translation failed");
    }
  };

  const handleVoiceSelect = (nextVoiceId: string) => {
    const prevVoice = selectedVoice;
    setRetiredVoiceNotice(null);
    setSelectedVoice(nextVoiceId);
    selectedVoiceRef.current = nextVoiceId;
    writeSavedVoiceId(nextVoiceId);
    playerRef.current?.setVoice(nextVoiceId);

    if (status === "playing") {
      setSwitchingVoice(nextVoiceId);
      if (switchTimerRef.current !== null) {
        window.clearTimeout(switchTimerRef.current);
      }
      switchTimerRef.current = window.setTimeout(() => {
        setSwitchingVoice((curr) => {
          if (curr === nextVoiceId) {
            setSelectedVoice(prevVoice);
            selectedVoiceRef.current = prevVoice;
            writeSavedVoiceId(prevVoice);
            playerRef.current?.setVoice(prevVoice);
            setNoticeMessage("Couldn't switch voice in time. Try again.");
            return null;
          }
          return curr;
        });
      }, 8000);

      void playerRef.current?.playFrom(activeSentenceRef.current);
    }
  };

  const handleTogglePlayPause = async () => {
    const player = playerRef.current;
    if (!player || sentences.length === 0) return;

    if (status === "playing") {
      player.pause();
      setStatus("paused");
    } else if (status === "paused") {
      setStatus("playing");
      await player.resume();
    } else {
      setStatus("playing");
      await player.playFrom(status === "ended" ? 0 : activeSentenceIndex);
    }
  };

  const handleStop = () => {
    playerRef.current?.stop();
    setStatus(sentences.length > 0 ? "ready" : "idle");
    setSwitchingVoice(null);
  };

  const handleSpeedChange = (nextSpeed: PlaybackSpeed) => {
    setSpeed(nextSpeed);
    playerRef.current?.setSpeed(nextSpeed);
  };

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    playerRef.current?.setMuted(next);
  };

  const handleSentenceClick = async (idx: number) => {
    if (sentences.length === 0) return;
    setStatus("playing");
    await playerRef.current?.playFrom(idx);
  };

  const isBusy = status === "working" || status === "translating";
  const activeVoice = getVoiceById(voices, selectedVoice);
  const switchingVoiceLabel = switchingVoice
    ? getVoiceById(voices, switchingVoice).label
    : null;

  return (
    <div className="page-shell">
      <Header />

      <main className="main-content">
        <HeroAndInput
          url={url}
          onUrlChange={setUrl}
          onSubmit={handleSubmitUrl}
          isBusy={isBusy}
        />

        <ControlsSection
          voices={voices}
          mode={mode}
          detectedLanguage={detectedLanguage}
          targetLanguage={targetLanguage}
          onTargetLanguageChange={handleTargetLanguageChange}
          translationEngine={translationEngine}
          selectedVoice={selectedVoice}
          switchingVoice={switchingVoice}
          retiredVoiceNotice={retiredVoiceNotice}
          onVoiceSelect={handleVoiceSelect}
          disabled={isBusy}
        />

        <PlayerCard
          title={title}
          sourceUrl={url}
          mode={mode}
          status={status}
          translatingTo={translatingTo}
          activeVoice={activeVoice}
          switchingVoiceLabel={switchingVoiceLabel}
          errorMessage={errorMessage}
          noticeMessage={noticeMessage}
          elapsedSec={elapsedSec}
          totalSec={totalSec}
          isMuted={isMuted}
          speed={speed}
          hasContent={sentences.length > 0}
          onTogglePlayPause={handleTogglePlayPause}
          onStop={handleStop}
          onRewind15={() => playerRef.current?.seekBySeconds(-15)}
          onForward15={() => playerRef.current?.seekBySeconds(15)}
          onSeekFraction={(fraction) => playerRef.current?.seekToFraction(fraction)}
          onToggleMute={handleToggleMute}
          onSpeedChange={handleSpeedChange}
        />

        <TranscriptViewer
          sentences={sentences}
          activeIndex={activeSentenceIndex}
          mode={mode}
          onSentenceClick={handleSentenceClick}
        />
      </main>

      <ExtensionBand />
      <Footer />
    </div>
  );
};
