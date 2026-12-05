# Voize Browser Extension

Safari-ready Chrome extension (Manifest V3) that reads any page aloud — in its own language or translated on the fly — using free browser voices, on-device Chrome AI (`Translator`), Gemini 3.5 Flash translation & blocked-page auto-summary, and Gemini 2.5 Flash TTS voices.

## Backend

Default Cloud Run backend URL (zero API keys in the extension bundle):

- `https://voize-361693071066.asia-southeast1.run.app`

To override for local backend development, set `VOIZE_API_URL=http://localhost:8080` in the environment or `.env.local` before building.

## Build & Load Unpacked in Chrome

Prebuilt: download `voize-extension.zip` from the live site, unzip it, and load the unzipped folder (steps 1 to 3 below). To build it yourself:

```bash
npm install
npm run typecheck
npm run build
```

1. Open `chrome://extensions` in Google Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the `dist/` folder inside this directory.
4. Click the **Voize** toolbar icon (or press `Alt+Shift+V` / `Option+Shift+V`) on any article, Telegram Web, WhatsApp Web, Gmail/Outlook, Google Doc, or PDF.

## Safari Web Extension Porting

All Chrome-specific APIs (`storage`, `tabs`, `scripting`, `runtime`, `commands`, `action`, `offscreen`, `tts`) are isolated behind `src/platform/types.ts` and `src/platform/chrome.ts`. See [`docs/SAFARI.md`](docs/SAFARI.md) for the `browser.*`, `speechSynthesis`, and background `<audio>` mapping and `xcrun safari-web-extension-converter` steps.
