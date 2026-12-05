// The only code that touches extension storage, routed via the platform adapter.
import { platform } from "../platform";
import { DEFAULT_SETTINGS, type StoredSettings } from "./types";

export async function getSettings(): Promise<StoredSettings> {
  const stored = await platform.storage.localGet(Object.keys(DEFAULT_SETTINGS));
  return { ...DEFAULT_SETTINGS, ...stored } as StoredSettings;
}

export async function updateSettings(partial: Partial<StoredSettings>): Promise<void> {
  await platform.storage.localSet(partial as Record<string, unknown>);
}
