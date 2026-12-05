import { getLanguageMeta, SupportedLanguage } from "../config/languages";
import { isBrowserVoice, PlaybackSpeed, VoiceKey } from "../config/voices";
import { estimateSecondsForText, TextSentence } from "./chunks";
import { connectRobotEffect } from "./robotEffect";

export interface PlayerCallbacks {
  onSentenceChange: (index: number) => void;
  onPlaybackStarted?: () => void;
  onProgressChange: (elapsedSec: number, totalSec: number) => void;
  onEnded: () => void;
  onError: (message: string) => void;
  onNotice?: (message: string | null) => void;
}

function base64ToWavUrl(base64: string, mimeType = "audio/wav"): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

export class VoizeAudioPlayer {
  private sentences: TextSentence[] = [];
  private sentenceDurations: number[] = [];
  private cumulativeStartSec: number[] = [];
  private totalEstimatedSec = 0;

  private currentIndex = 0;
  private voiceKey: VoiceKey = "standard";
  private activePlaybackVoice: VoiceKey | null = null;
  private language: SupportedLanguage = "en";
  private speed: PlaybackSpeed = 1;
  private muted = false;
  private isPlaying = false;
  private isPaused = false;
  private runToken = 0;

  private audioEl: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private disconnectRobot: (() => void) | null = null;
  private robotConnected = false;

  private readonly audioUrlCache = new Map<string, Promise<string>>();
  private readonly createdObjectUrls: string[] = [];
  private readonly callbacks: PlayerCallbacks;

  constructor(callbacks: PlayerCallbacks) {
    this.callbacks = callbacks;
  }

  load(sentences: TextSentence[], language: SupportedLanguage): void {
    this.stop();
    this.clearCache();
    this.sentences = sentences;
    this.language = language;
    this.recomputeDurations();
    this.currentIndex = 0;
    this.callbacks.onSentenceChange(0);
    this.callbacks.onProgressChange(0, this.totalEstimatedSec);
  }

  private recomputeDurations(): void {
    this.sentenceDurations = this.sentences.map((s) =>
      estimateSecondsForText(s.text, this.speed)
    );
    this.cumulativeStartSec = [];
    let acc = 0;
    for (const dur of this.sentenceDurations) {
      this.cumulativeStartSec.push(acc);
      acc += dur;
    }
    this.totalEstimatedSec = acc;
  }

  setVoice(voiceKey: VoiceKey): void {
    this.voiceKey = voiceKey;
    this.updateAudioRouting();
  }

  setLanguage(language: SupportedLanguage): void {
    this.language = language;
  }

  setSpeed(speed: PlaybackSpeed): void {
    this.speed = speed;
    this.recomputeDurations();
    if (this.audioEl) {
      this.audioEl.playbackRate = speed;
    }
    if (isBrowserVoice(this.voiceKey) && this.isPlaying && !this.isPaused) {
      void this.playFrom(this.currentIndex);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.audioEl) {
      this.audioEl.muted = muted;
    }
  }

  getState(): {
    currentIndex: number;
    totalSentences: number;
    totalSec: number;
  } {
    return {
      currentIndex: this.currentIndex,
      totalSentences: this.sentences.length,
      totalSec: this.totalEstimatedSec,
    };
  }

  async playFrom(index = this.currentIndex): Promise<void> {
    if (this.sentences.length === 0) return;

    this.cancelActivePlaybackOnly();
    const token = ++this.runToken;
    this.isPlaying = true;
    this.isPaused = false;
    this.activePlaybackVoice = this.voiceKey;
    this.currentIndex = Math.max(0, Math.min(index, this.sentences.length - 1));
    this.callbacks.onSentenceChange(this.currentIndex);
    this.callbacks.onNotice?.(null);

    if (isBrowserVoice(this.voiceKey)) {
      await this.playBrowserLoop(token);
    } else {
      await this.playGeminiLoop(token);
    }
  }

  pause(): void {
    if (!this.isPlaying || this.isPaused) return;
    this.isPaused = true;
    if (this.activePlaybackVoice && isBrowserVoice(this.activePlaybackVoice)) {
      window.speechSynthesis?.pause();
    } else if (this.audioEl) {
      this.audioEl.pause();
    }
  }

  async resume(): Promise<void> {
    if (!this.isPlaying || !this.isPaused) return;
    this.isPaused = false;

    if (this.activePlaybackVoice !== this.voiceKey) {
      await this.playFrom(this.currentIndex);
      return;
    }

    if (isBrowserVoice(this.voiceKey)) {
      if (window.speechSynthesis?.paused) {
        window.speechSynthesis.resume();
      } else {
        await this.playFrom(this.currentIndex);
      }
    } else if (this.audioEl && this.audioEl.src) {
      await this.audioCtx?.resume().catch(() => {});
      await this.audioEl.play().catch(() => {});
      this.callbacks.onPlaybackStarted?.();
    } else {
      await this.playFrom(this.currentIndex);
    }
  }

  stop(): void {
    this.runToken++;
    this.isPlaying = false;
    this.isPaused = false;
    this.activePlaybackVoice = null;
    this.cancelActivePlaybackOnly();
    this.currentIndex = 0;
    this.callbacks.onSentenceChange(0);
    this.callbacks.onProgressChange(0, this.totalEstimatedSec);
  }

  seekBySeconds(deltaSec: number): void {
    if (this.sentences.length === 0) return;
    const currentSec = this.cumulativeStartSec[this.currentIndex] ?? 0;
    const targetSec = Math.max(0, Math.min(this.totalEstimatedSec - 1, currentSec + deltaSec));
    let targetIdx = 0;
    for (let i = 0; i < this.cumulativeStartSec.length; i++) {
      if (this.cumulativeStartSec[i] <= targetSec) {
        targetIdx = i;
      } else {
        break;
      }
    }
    if (this.isPlaying) {
      void this.playFrom(targetIdx);
    } else {
      this.currentIndex = targetIdx;
      this.callbacks.onSentenceChange(targetIdx);
      this.callbacks.onProgressChange(targetSec, this.totalEstimatedSec);
    }
  }

  seekToFraction(fraction: number): void {
    if (this.sentences.length === 0) return;
    const clamped = Math.max(0, Math.min(1, fraction));
    const targetIdx = Math.min(
      this.sentences.length - 1,
      Math.floor(clamped * this.sentences.length)
    );
    if (this.isPlaying) {
      void this.playFrom(targetIdx);
    } else {
      this.currentIndex = targetIdx;
      this.callbacks.onSentenceChange(targetIdx);
      this.callbacks.onProgressChange(
        this.cumulativeStartSec[targetIdx] ?? 0,
        this.totalEstimatedSec
      );
    }
  }

  private cancelActivePlaybackOnly(): void {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (this.audioEl) {
      this.audioEl.onended = null;
      this.audioEl.onerror = null;
      this.audioEl.ontimeupdate = null;
      this.audioEl.pause();
      this.audioEl.removeAttribute("src");
    }
  }

  private ensureAudioElement(): HTMLAudioElement {
    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.preload = "auto";
    }
    this.audioEl.playbackRate = this.speed;
    this.audioEl.muted = this.muted;
    this.updateAudioRouting();
    return this.audioEl;
  }

  private updateAudioRouting(): void {
    if (!this.audioEl) return;
    const needsRobot = this.voiceKey === "robot";

    if (!needsRobot && !this.audioCtx) {
      return;
    }

    if (!this.audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.audioCtx = new Ctx();
      this.mediaSource = this.audioCtx.createMediaElementSource(this.audioEl);
    }

    if (!this.audioCtx || !this.mediaSource) return;

    if (needsRobot && !this.robotConnected) {
      try {
        this.mediaSource.disconnect();
      } catch {
        // Ignore
      }
      this.disconnectRobot = connectRobotEffect(
        this.audioCtx,
        this.mediaSource,
        this.audioCtx.destination
      );
      this.robotConnected = true;
    } else if (!needsRobot && this.robotConnected) {
      this.disconnectRobot?.();
      this.disconnectRobot = null;
      try {
        this.mediaSource.disconnect();
      } catch {
        // Ignore
      }
      this.mediaSource.connect(this.audioCtx.destination);
      this.robotConnected = false;
    }
  }

  private fetchTextAudioUrl(
    cacheKey: string,
    text: string,
    voiceKey: VoiceKey,
    language: SupportedLanguage
  ): Promise<string> {
    const cached = this.audioUrlCache.get(cacheKey);
    if (cached) return cached;

    const promise = (async () => {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          voiceKey,
          language,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `TTS HTTP ${res.status}`);
      }
      const data = (await res.json()) as { audioBase64: string; mimeType?: string };
      const url = base64ToWavUrl(data.audioBase64, data.mimeType || "audio/wav");
      this.createdObjectUrls.push(url);
      return url;
    })().catch((err) => {
      this.audioUrlCache.delete(cacheKey);
      throw err;
    });

    this.audioUrlCache.set(cacheKey, promise);
    return promise;
  }

  private fetchChunkAudioUrl(index: number, voiceKey: VoiceKey, language: SupportedLanguage): Promise<string> {
    const sentence = this.sentences[index];
    if (!sentence) return Promise.reject(new Error("Missing sentence"));
    const key = `${voiceKey}:${language}:${sentence.index}:${sentence.text}`;
    return this.fetchTextAudioUrl(key, sentence.text, voiceKey, language);
  }

  private fetchEndingAudioUrl(voiceKey: VoiceKey, language: SupportedLanguage): Promise<string> {
    const phrase = getLanguageMeta(language).finishedPhrase;
    const key = `${voiceKey}:${language}:__ending__:${phrase}`;
    return this.fetchTextAudioUrl(key, phrase, voiceKey, language);
  }

  private prefetchUpcoming(fromIndex: number, voiceKey: VoiceKey, language: SupportedLanguage): void {
    // Prefetch 2 chunks ahead in parallel (keeps TTS calls under the rate limit)
    for (let offset = 1; offset <= 2; offset++) {
      const nextIdx = fromIndex + offset;
      if (nextIdx < this.sentences.length) {
        void this.fetchChunkAudioUrl(nextIdx, voiceKey, language).catch(() => {});
      } else if (nextIdx === this.sentences.length) {
        void this.fetchEndingAudioUrl(voiceKey, language).catch(() => {});
      }
    }
  }

  private async playAudioUrl(
    audioUrl: string,
    token: number,
    onTime?: (audio: HTMLAudioElement) => void,
    onStarted?: () => void
  ): Promise<boolean> {
    const audio = this.ensureAudioElement();
    await this.audioCtx?.resume().catch(() => {});

    return await new Promise<boolean>((resolve) => {
      audio.src = audioUrl;
      audio.playbackRate = this.speed;
      audio.muted = this.muted;
      audio.ontimeupdate = () => {
        if (token === this.runToken) onTime?.(audio);
      };
      audio.onended = () => resolve(true);
      audio.onerror = () => resolve(false);

      audio
        .play()
        .then(() => {
          if (token === this.runToken) onStarted?.();
        })
        .catch(() => resolve(false));
    });
  }

  private async playGeminiLoop(token: number): Promise<void> {
    let notifiedStart = false;

    while (token === this.runToken && this.currentIndex < this.sentences.length) {
      const idx = this.currentIndex;
      const activeVoice = this.voiceKey;
      const activeLang = this.language;
      this.callbacks.onSentenceChange(idx);

      // Start chunk i AND prefetch chunks i+1, i+2 immediately in parallel
      const currentPromise = this.fetchChunkAudioUrl(idx, activeVoice, activeLang);
      this.prefetchUpcoming(idx, activeVoice, activeLang);

      let audioUrl: string;
      try {
        audioUrl = await currentPromise;
      } catch (err) {
        if (token !== this.runToken) return;
        this.isPlaying = false;
        console.error("[player] Gemini TTS failed:", err);
        this.callbacks.onError("Gemini voice is busy right now. Pick Standard to keep listening.");
        return;
      }

      if (token !== this.runToken) return;

      const finishedNaturally = await this.playAudioUrl(
        audioUrl,
        token,
        (audio) => {
          const baseSec = this.cumulativeStartSec[idx] ?? 0;
          const chunkElapsed = audio.currentTime / this.speed;
          this.callbacks.onProgressChange(
            Math.min(this.totalEstimatedSec, baseSec + chunkElapsed),
            this.totalEstimatedSec
          );
        },
        () => {
          if (!notifiedStart) {
            notifiedStart = true;
            this.callbacks.onPlaybackStarted?.();
          }
        }
      );

      if (token !== this.runToken) return;
      if (!finishedNaturally) {
        this.isPlaying = false;
        this.callbacks.onError("Browser blocked audio playback");
        return;
      }

      this.currentIndex = idx + 1;
    }

    if (token === this.runToken) {
      // Speak localized "Finished." cue in the active voice before firing onEnded()
      try {
        const endingUrl = await this.fetchEndingAudioUrl(this.voiceKey, this.language);
        if (token === this.runToken) {
          await this.playAudioUrl(endingUrl, token);
        }
      } catch {
        // Non-fatal if ending cue fails; still mark playback ended cleanly
      }
    }

    if (token === this.runToken) {
      this.isPlaying = false;
      this.isPaused = false;
      this.callbacks.onProgressChange(this.totalEstimatedSec, this.totalEstimatedSec);
      this.callbacks.onEnded();
    }
  }

  private speakBrowserText(
    text: string,
    langTag: string,
    voice: SpeechSynthesisVoice | undefined,
    token: number,
    onStart?: () => void
  ): Promise<"ok" | "canceled" | "error"> {
    return new Promise((resolve) => {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = langTag;
      if (voice) utter.voice = voice;
      utter.rate = this.speed;
      utter.volume = this.muted ? 0 : 1;
      utter.onstart = () => {
        if (token === this.runToken) onStart?.();
      };
      utter.onend = () => resolve("ok");
      utter.onerror = (ev) => {
        if (ev.error === "interrupted" || ev.error === "canceled") {
          resolve("canceled");
        } else {
          resolve("error");
        }
      };
      window.speechSynthesis.speak(utter);
    });
  }

  private async playBrowserLoop(token: number): Promise<void> {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      this.isPlaying = false;
      this.callbacks.onError(
        "Your browser does not support built-in speech synthesis. Try a Fun or Natural voice."
      );
      return;
    }

    const langMeta = getLanguageMeta(this.language);
    const primaryLang = this.language.split("-")[0].toLowerCase();
    const voices = window.speechSynthesis.getVoices();
    const matchingVoice = voices.find((v) =>
      v.lang.toLowerCase().startsWith(primaryLang)
    );
    if (voices.length > 0 && !matchingVoice) {
      this.callbacks.onNotice?.("This language needs a Gemini voice on this device.");
    }

    let notifiedStart = false;

    while (token === this.runToken && this.currentIndex < this.sentences.length) {
      const idx = this.currentIndex;
      const sentence = this.sentences[idx];
      this.callbacks.onSentenceChange(idx);
      const baseSec = this.cumulativeStartSec[idx] ?? 0;
      this.callbacks.onProgressChange(baseSec, this.totalEstimatedSec);

      const outcome = await this.speakBrowserText(
        sentence.text,
        langMeta.ttsLang,
        matchingVoice,
        token,
        () => {
          if (!notifiedStart) {
            notifiedStart = true;
            this.callbacks.onPlaybackStarted?.();
          }
        }
      );

      if (token !== this.runToken) return;
      if (outcome === "canceled") return;
      if (outcome === "error") {
        this.isPlaying = false;
        this.isPaused = false;
        this.callbacks.onError("Built-in speech synthesis failed. Try a Fun or Natural voice.");
        return;
      }

      this.currentIndex = idx + 1;
    }

    if (token === this.runToken) {
      await this.speakBrowserText(
        langMeta.finishedPhrase,
        langMeta.ttsLang,
        matchingVoice,
        token
      );
    }

    if (token === this.runToken) {
      this.isPlaying = false;
      this.isPaused = false;
      this.callbacks.onProgressChange(this.totalEstimatedSec, this.totalEstimatedSec);
      this.callbacks.onEnded();
    }
  }

  clearCache(): void {
    this.audioUrlCache.clear();
    for (const url of this.createdObjectUrls) {
      URL.revokeObjectURL(url);
    }
    this.createdObjectUrls.length = 0;
  }

  dispose(): void {
    this.stop();
    this.clearCache();
    this.disconnectRobot?.();
    this.audioCtx?.close().catch(() => {});
  }
}
