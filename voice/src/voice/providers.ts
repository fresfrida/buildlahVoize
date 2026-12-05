// The one place that chooses who speaks a voice: its `provider` in src/config/voices.ts.
import type { VoiceEntry } from "../config/voices";
import { browserProvider } from "./browser";
import { googleTtsProvider } from "./googleTts";
import type { VoiceProvider } from "./provider";

const PROVIDERS: Record<VoiceEntry["provider"], VoiceProvider> = {
  browser: browserProvider,
  "google-tts": googleTtsProvider,
};

export function providerFor(voice: VoiceEntry): VoiceProvider {
  return PROVIDERS[voice.provider];
}

/** Every provider, so a stop can silence whichever one is playing. */
export const ALL_PROVIDERS: readonly VoiceProvider[] = Object.values(PROVIDERS);

/** After a worker restart cut off a read: silence whatever any provider left playing. */
export async function silenceAfterRestart(): Promise<void> {
  await Promise.all(ALL_PROVIDERS.map((provider) => provider.stopLeftover()));
}
