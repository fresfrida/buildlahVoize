# Safari Web Extension Porting Guide

Voize isolates every browser-specific API behind `src/platform/types.ts` (`PlatformAdapter`), with Chrome's implementation in `src/platform/chrome.ts` exported via `src/platform/index.ts`.

## Port Mapping

| Capability | Chrome (`src/platform/chrome.ts`) | Safari (`src/platform/safari.ts` future) |
|---|---|---|
| Extension namespace | `chrome.*` | `browser.*` (or `chrome.*` polyfill in Safari 16.4+) |
| Local & session storage | `chrome.storage.local` / `chrome.storage.session` | `browser.storage.local` / `browser.storage.session` (Safari 16.4+; in-memory fallback for older macOS/iOS) |
| Active tab & scripting | `chrome.tabs`, `chrome.scripting.executeScript` | `browser.tabs`, `browser.scripting.executeScript` (MV3 supported in Safari 15.4+) |
| Action badge & tooltip | `chrome.action.setBadgeText` / `setBadgeBackgroundColor` / `setTitle` | `browser.action.*` (iOS ignores badge color, keeps text) |
| Offscreen audio (`googleTts.ts`) | `chrome.offscreen` (`AUDIO_PLAYBACK` document `offscreen.html`) | No `offscreen` API in Safari: use a non-persistent/persistent background page hosting `<audio>` + `AudioContext` directly, or stream playback in the popup/background page |
| Free local TTS (`browser.ts`) | `chrome.tts` (`getVoices`, `speak`, `pause`, `resume`, `stop`) | `window.speechSynthesis` (`getVoices()`, `SpeechSynthesisUtterance`) inside the background page / popup |
| On-device translation | Chrome Built-in `Translator` API (`self.Translator`) | Not present in WebKit: automatically falls through to the Gemini `/api/translate` backend |

## Conversion Steps

1. Add `src/platform/safari.ts` implementing `PlatformAdapter` using `browser.*`, `speechSynthesis`, and direct `<audio>` playback.
2. Export `safariPlatform` in `src/platform/index.ts` and adjust `src/manifest.json` (`"background": { "page": "background/background.html" }` if using background `<audio>`/`speechSynthesis`, removing `"offscreen"` and `"tts"` permissions).
3. Run `xcrun safari-web-extension-converter dist/ --project-location ./safari` to wrap the built bundle into a macOS/iOS Safari Web Extension target.
