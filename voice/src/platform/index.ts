import { chromePlatform } from "./chrome";
import type { PlatformAdapter } from "./types";

/**
 * Active platform adapter. To target Safari Web Extensions, swap this export
 * to a `safariPlatform` implementing `PlatformAdapter` (see docs/SAFARI.md).
 */
export const platform: PlatformAdapter = chromePlatform;
export type { PlatformAdapter, PlatformMessageSender, PlatformPort, PlatformTab, PlatformTtsVoice } from "./types";
