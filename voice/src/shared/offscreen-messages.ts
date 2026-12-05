// Messages between the service worker and the offscreen audio player. Runtime messages are JSON,
// so audio travels as base64.

/** The offscreen audio document. */
export const OFFSCREEN_PATH = "offscreen/offscreen.html";

/** A playback effect applied in the offscreen document; null plays the audio dry. */
export type OffscreenEffect = "robot" | null;

export type OffscreenCommand =
  /** Starts this audio now. `fade`: fade out what is playing, then fade this in (a voice switch). */
  | {
      target: "offscreen";
      type: "play";
      id: number;
      audio: string;
      mimeType?: string;
      startAt: number;
      rate: number;
      effect: OffscreenEffect;
      fade: boolean;
    }
  /** Plays after the current audio ends, with no round trip (the next chunk). */
  | {
      target: "offscreen";
      type: "enqueue";
      id: number;
      audio: string;
      mimeType?: string;
      effect: OffscreenEffect;
    }
  | { target: "offscreen"; type: "clearQueue" }
  | { target: "offscreen"; type: "setRate"; id: number; rate: number }
  | { target: "offscreen"; type: "pause"; id: number }
  | { target: "offscreen"; type: "resume"; id: number }
  | { target: "offscreen"; type: "stop" };

/** Replies to commands. `ok: false` on resume means the document has no audio for that id. */
export interface OffscreenReply {
  ok: boolean;
  currentTime?: number;
}

export type OffscreenEventBody =
  | { event: "playing" }
  | { event: "time"; currentTime: number; duration: number }
  | { event: "ended" }
  | { event: "error"; message: string };

/** Offscreen document → service worker, about the audio with this id. */
export type OffscreenEvent = { target: "service-worker"; source: "offscreen"; id: number } & OffscreenEventBody;
