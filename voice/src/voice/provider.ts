// The one interface every voice provider implements. The orchestrator only talks to this.
import type { Speed } from "../config/constants";
import type { SupportedLanguage } from "../config/languages";
import type { VoiceEntry } from "../config/voices";

export type SwitchOutcome = "switched" | "failed" | "cancelled";

export interface SpeakEvents {
  /** Audio started (or started again after a resume). */
  onStart(): void;
  /** How far the voice has got, as a character index into the text passed to speak(). */
  onProgress(charIndex: number): void;
  onEnd(): void;
  /** Playback is waiting for the next chunk to be synthesized (a gap). */
  onWaiting(): void;
  /** Speech was cut off by something else (another extension, the system). */
  onInterrupted(): void;
  onError(message: string): void;
}

export interface VoiceProvider {
  /** Whether this provider can speak `lang` here (the computer's voice needs an installed voice for it). */
  hasVoiceFor(lang: SupportedLanguage): Promise<boolean>;
  speak(text: string, lang: SupportedLanguage, voice: VoiceEntry, speed: Speed, events: SpeakEvents): void;
  /** Changes the speed of what is playing or paused. False if it can't (the caller restarts from the sentence). */
  setSpeed(speed: Speed): boolean;
  /**
   * Switches voice and language from the start of the current sentence once the new audio is
   * ready; the old voice keeps playing until then. A newer switch cancels this one. `onSettled`
   * is called once: "switched" when the new voice is heard, "failed" when it was not ready in
   * time (the old voice carries on), "cancelled" when a newer switch, stop or the end of the read
   * replaced it. False if the provider can't (the caller restarts from the sentence).
   */
  switchVoice(voice: VoiceEntry, lang: SupportedLanguage, onSettled: (outcome: SwitchOutcome) => void): boolean;
  /** Synthesizes the next part in this voice ahead of a likely tap (no-op if unsupported). */
  prefetch(voice: VoiceEntry, lang: SupportedLanguage): void;
  pause(): void;
  /**
   * After a service-worker restart: silence audio the previous worker left playing, which stop()
   * can't reach because that worker's state is gone.
   */
  stopLeftover(): Promise<void>;
  /** Resumes the paused utterance. False if it can't (the caller then speaks again from the sentence). */
  resume(): Promise<boolean>;
  stop(): void;
}
